package me.amirali.greenbit.synccore

import com.sun.net.httpserver.HttpServer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.net.InetSocketAddress
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/** In-memory relay with the rules of server/relay.ts: conditional writes, 304, 204, 412, force, 413. */
class FakeRelay : Http {
    var blob: Pair<String, String>? = null // etag to data
    private var n = 0
    val log = mutableListOf<String>()
    /** Writes to reject with 412 before accepting (simulates another device writing first). */
    var conflicts = 0
    var down = false
    var maxBytes = 4 * 1024 * 1024

    override fun exchange(method: String, url: String, headers: Map<String, String>, body: String?): HttpResponse {
        if (down) throw java.io.IOException("connection refused")
        require(Regex("^Bearer [0-9a-f]{64}$").matches(headers["authorization"] ?: "")) { "bad auth" }
        val cur = blob
        return when (method) {
            "GET" -> {
                val inm = headers["if-none-match"]
                log += "GET" + (inm?.let { " if-none-match" } ?: "")
                when {
                    cur == null -> HttpResponse(204, emptyMap(), "")
                    inm == cur.first -> HttpResponse(304, mapOf("etag" to cur.first), "")
                    else -> HttpResponse(200, mapOf("etag" to cur.first), buildJsonObject { put("etag", JsonPrimitive(cur.first)); put("data", JsonPrimitive(cur.second)) }.toString())
                }
            }
            "PUT" -> {
                val o = Json.parseToJsonElement(body!!).jsonObject
                val force = o["force"]?.jsonPrimitive?.content == "true"
                val ifMatch = o["ifMatch"]?.jsonPrimitive?.contentOrNull
                log += "PUT " + if (force) "force" else "if-match ${ifMatch ?: "none"}"
                val data = o.getValue("data").jsonPrimitive.content
                if (data.length > maxBytes) return HttpResponse(413, emptyMap(), "{}")
                if (!force && (conflicts > 0 || (if (ifMatch == null) cur != null else cur?.first != ifMatch))) {
                    if (conflicts > 0) conflicts--
                    return HttpResponse(412, emptyMap(), "{}")
                }
                val etag = "\"e${++n}\""
                blob = etag to data
                HttpResponse(200, mapOf("etag" to etag), buildJsonObject { put("etag", JsonPrimitive(etag)) }.toString())
            }
            else -> HttpResponse(405, emptyMap(), "{}")
        }
    }

    fun decrypt(keys: ChainKeys): JsonObject = Json.parseToJsonElement(SyncCrypto.open(keys.encKey, blob!!.second)).jsonObject
}

/** A tiny mirror: records per table, newest stamp wins. */
class MemoryStore : LocalStore {
    val tables = SYNCED.associateWith { mutableMapOf<String, JsonObject>() }
    var settings: JsonObject? = null
    var cursor = SyncCursor()
    val observed = mutableListOf<String>()
    fun put(table: String, id: String, hlc: String, title: String = id) {
        tables.getValue(table)[id] = buildJsonObject { put("id", JsonPrimitive(id)); put("hlc", JsonPrimitive(hlc)); put("title", JsonPrimitive(title)) }
    }
    override fun snapshot() = buildJsonObject {
        put("v", JsonPrimitive(1))
        put("at", JsonPrimitive("1970-01-01T00:00:00.000Z"))
        put("tables", JsonObject(tables.mapValues { JsonArray(it.value.values.toList()) }))
        settings?.let { put("settings", it) }
    }
    override fun maxHlc() = (tables.values.flatMap { it.values }.map { it.hlc() } + listOfNotNull(settings?.hlc())).maxOrNull() ?: ""
    override fun apply(toLocal: Map<String, List<JsonObject>>, purge: Map<String, List<String>>, settings: JsonObject?) {
        toLocal.forEach { (t, rs) -> rs.forEach { tables.getValue(t)[it.id()] = it } }
        purge.forEach { (t, ids) -> ids.forEach { tables.getValue(t).remove(it) } }
        if (settings != null) this.settings = settings
    }
    override fun observe(hlc: String) { observed += hlc }
    override fun loadState() = cursor
    override fun saveState(state: SyncCursor) { cursor = state }
}

private fun JsonObject.hlc() = this["hlc"]?.jsonPrimitive?.contentOrNull ?: ""
private fun JsonObject.id() = getValue("id").jsonPrimitive.content

/**
 * Stand-in for core.js's mergeStates (per-record newest stamp wins), enough to drive the loop.
 * The real merge is core.js on the device; it is checked against the web code by the merge vectors.
 */
val testMerger = Merger { local, remote, _ ->
    val toLocal = mutableMapOf<String, MutableList<JsonObject>>()
    var remoteChanged = remote == null
    var max = ""
    val out = SYNCED.associateWith { t ->
        val l = (local["tables"]!!.jsonObject[t] as? JsonArray).orEmpty().associateBy { it.jsonObject.id() }
        val r = ((remote?.get("tables") as? JsonObject)?.get(t) as? JsonArray).orEmpty().associateBy { it.jsonObject.id() }
        (l.keys + r.keys).map { id ->
            val a = l[id]?.jsonObject
            val b = r[id]?.jsonObject
            val win = if (a == null) b!! else if (b == null) a else if (Clock.newer(b.hlc(), a.hlc())) b else a
            if (win.hlc() > max) max = win.hlc()
            if (win === b && (a == null || Clock.newer(b.hlc(), a.hlc()))) toLocal.getOrPut(t) { mutableListOf() } += b
            if (win === a && (b == null || Clock.newer(a.hlc(), b.hlc()))) remoteChanged = true
            win
        }
    }
    buildJsonObject {
        put("state", buildJsonObject { put("v", JsonPrimitive(1)); put("at", JsonPrimitive("x")); put("tables", JsonObject(out.mapValues { JsonArray(it.value) })) })
        put("toLocal", JsonObject(toLocal.mapValues { JsonArray(it.value) }))
        put("purge", JsonObject(emptyMap()))
        put("remoteChanged", JsonPrimitive(remoteChanged))
        put("maxHlc", JsonPrimitive(max))
    }
}

class SyncClientTest {
    private val keys = SyncCrypto.deriveKeys(ByteArray(32) { it.toByte() })
    private var now = 1_765_000_000_000L
    private val sleeps = mutableListOf<Long>()

    private fun client(relay: FakeRelay, store: MemoryStore, device: String = "phone1", name: String = "Pixel 7") =
        SyncClient(keys, RelayClient("https://relay.test/api/sync", keys.relayKey, relay), store, testMerger, SyncIdentity(device, name), clock = { now }, sleep = { sleeps += it })

    @Test fun firstSyncUploadsThenNothingPendingAsksOnlyIfChanged() {
        val relay = FakeRelay()
        val store = MemoryStore().apply { put("tasks", "a", "0000000a:0000:phone1-w") }
        assertEquals(SyncOutcome.Synced(applied = 0, uploaded = true), client(relay, store).syncOnce())
        assertEquals(listOf("GET", "PUT if-match none"), relay.log)
        val up = relay.decrypt(keys)
        assertEquals("a", up["tables"]!!.jsonObject["tasks"]!!.jsonArray[0].jsonObject.id())
        // Listed once, under the app's device id and name.
        assertEquals("Pixel 7", up["devices"]!!.jsonObject["phone1"]!!.jsonObject["name"]!!.jsonPrimitive.content)
        assertEquals(relay.blob!!.first, store.cursor.etag)
        assertEquals("0000000a:0000:phone1-w", store.cursor.syncedHlc)

        relay.log.clear()
        assertEquals(SyncOutcome.Unchanged, client(relay, store).syncOnce())
        assertEquals(listOf("GET if-none-match"), relay.log)
    }

    @Test fun appliesOtherDevicesChangesWithoutRestamping() {
        val relay = FakeRelay()
        val web = MemoryStore().apply { put("tasks", "w", "0000000b:0000:web", "from web"); put("notes", "n", "0000000c:0002:web") }
        client(relay, web, device = "web", name = "Firefox").syncOnce()
        val phone = MemoryStore().apply { put("tasks", "p", "0000000a:0000:phone1-w") }
        val r = client(relay, phone).syncOnce()
        assertEquals(SyncOutcome.Synced(applied = 2, uploaded = true), r)
        assertEquals("0000000b:0000:web", phone.tables["tasks"]!!["w"]!!.hlc())
        assertTrue("0000000c:0002:web" in phone.observed, "clock moves past remote stamps")
        val devices = relay.decrypt(keys)["devices"]!!.jsonObject
        assertEquals(setOf("web", "phone1"), devices.keys)
    }

    @Test fun conflictsRetryWithBackoffAndTheThirdAttemptForces() {
        val relay = FakeRelay()
        val store = MemoryStore().apply { put("tasks", "a", "0000000a:0000:phone1-w") }
        relay.conflicts = 2
        assertIs<SyncOutcome.Synced>(client(relay, store).syncOnce())
        assertEquals(listOf("GET", "PUT if-match none", "GET", "PUT if-match none", "GET", "PUT force"), relay.log)
        assertEquals(2, sleeps.size)
        assertTrue(sleeps[0] in 150..450 && sleeps[1] in 300..900, "backoff grows: $sleeps")
    }

    @Test fun givesUpAfterSixRejectedWritesAsRetryable() {
        val relay = object : Http {
            val inner = FakeRelay()
            override fun exchange(method: String, url: String, headers: Map<String, String>, body: String?) =
                if (method == "PUT") HttpResponse(412, emptyMap(), "{}") else inner.exchange(method, url, headers, body)
        }
        val store = MemoryStore().apply { put("tasks", "a", "0000000a:0000:x") }
        val c = SyncClient(keys, RelayClient("u", keys.relayKey, relay), store, testMerger, SyncIdentity("d", "n"), clock = { now }, sleep = {})
        val e = assertFailsWith<SyncFailure> { c.syncOnce() }
        assertTrue(e.retry)
        assertEquals(SyncCursor(), store.cursor, "nothing marked as synced")
    }

    @Test fun wrongCodeTooLargeAndOfflineAreReportedDifferently() {
        val relay = FakeRelay()
        client(relay, MemoryStore().apply { put("tasks", "a", "0000000a:0000:x") }).syncOnce()
        val other = SyncCrypto.deriveKeys(ByteArray(32) { 7 })
        val wrong = SyncClient(other, RelayClient("u", keys.relayKey, relay), MemoryStore(), testMerger, SyncIdentity("d", "n"), clock = { now }, sleep = {})
        assertFalse(assertFailsWith<SyncFailure> { wrong.syncOnce() }.retry)

        relay.maxBytes = 10
        val big = MemoryStore().apply { put("tasks", "b", "0000000z:0000:x") }
        val tooLarge = assertFailsWith<SyncFailure> { client(relay, big).syncOnce() }
        assertFalse(tooLarge.retry)
        assertTrue("too large" in tooLarge.message!!)

        relay.down = true
        assertTrue(assertFailsWith<SyncFailure> { client(relay, big).syncOnce() }.retry)
    }

    @Test fun refusesDataFromANewerFormatVersion() {
        val relay = FakeRelay()
        relay.blob = "\"e9\"" to SyncCrypto.seal(keys.encKey, """{"v":2,"tables":{}}""")
        val e = assertFailsWith<SyncFailure> { client(relay, MemoryStore()).syncOnce() }
        assertFalse(e.retry)
        assertEquals(listOf("GET"), relay.log, "never writes over data it doesn't understand")
    }

    @Test fun refreshesItsDeviceEntryOncePerDay() {
        val relay = FakeRelay()
        val store = MemoryStore().apply { put("tasks", "a", "0000000a:0000:x") }
        client(relay, store).syncOnce()
        relay.log.clear()
        store.cursor = store.cursor.copy(etag = null) // force a full pull with nothing pending
        assertEquals(SyncOutcome.Synced(0, uploaded = false), client(relay, store).syncOnce())
        now += 86_400_001
        store.cursor = store.cursor.copy(etag = null)
        assertEquals(SyncOutcome.Synced(0, uploaded = true), client(relay, store).syncOnce())
    }

    @Test fun talksToARealHttpServer() {
        val fake = FakeRelay()
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/api/sync") { ex ->
            val headers = ex.requestHeaders.entries.associate { it.key.lowercase() to it.value.first() }
            val body = ex.requestBody.readBytes().toString(Charsets.UTF_8).ifEmpty { null }
            val r = fake.exchange(ex.requestMethod, "", headers, body)
            r.headers.forEach { (k, v) -> ex.responseHeaders.add(k, v) }
            val bytes = r.body.toByteArray()
            ex.sendResponseHeaders(r.status, if (r.status == 204 || r.status == 304) -1 else bytes.size.toLong())
            if (bytes.isNotEmpty()) ex.responseBody.use { it.write(bytes) } else ex.close()
        }
        server.start()
        try {
            val url = "http://127.0.0.1:${server.address.port}/api/sync"
            val store = MemoryStore().apply { put("tasks", "a", "0000000a:0000:x") }
            val c = SyncClient(keys, RelayClient(url, keys.relayKey), store, testMerger, SyncIdentity("d", "n"), sleep = {})
            assertIs<SyncOutcome.Synced>(c.syncOnce())
            assertNotNull(fake.blob)
            assertEquals(SyncOutcome.Unchanged, c.syncOnce())
            assertEquals(listOf("GET", "PUT if-match none", "GET if-none-match"), fake.log)
        } finally {
            server.stop(0)
        }
    }
}
