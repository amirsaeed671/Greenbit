package me.amirali.greenbit.synccore

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

/** The shared vectors from fixtures/sync-vectors (written by scripts/sync-vectors.ts from the web code). */
class VectorsTest {
    private val dir = File(System.getProperty("greenbit.vectors") ?: "../../fixtures/sync-vectors")
    private fun load(name: String) = Json.parseToJsonElement(File(dir, name).readText()).jsonObject
    private fun hexBytes(s: String) = s.chunked(2).map { it.toInt(16).toByte() }.toByteArray()

    @Test fun keys() {
        val cases = load("keys.json").getValue("cases").jsonArray
        assertTrue(cases.size >= 4)
        for (c in cases.map { it.jsonObject }) {
            val k = SyncCrypto.deriveKeys(B64u.decode(c.str("seed")))
            assertEquals(c.str("relayKey"), k.relayKey)
            assertEquals(c.str("encKey"), k.encKey.hex())
            assertEquals(c.str("fingerprint"), k.fingerprint)
        }
    }

    @Test fun decryptBlobsSealedByTheWebApp() {
        for (c in load("decrypt.json").getValue("cases").jsonArray.map { it.jsonObject }) {
            val k = SyncCrypto.deriveKeys(B64u.decode(c.str("seed")))
            // Compare parsed JSON: Kotlin and JS print numbers like 1e21 differently, the values are equal.
            assertEquals(Json.parseToJsonElement(c.str("json")), Json.parseToJsonElement(SyncCrypto.open(k.encKey, c.str("sealed"))))
            assertEquals(c.str("json"), SyncCrypto.open(k.encKey, c.str("sealed")))
        }
    }

    @Test fun tamperingAndWrongKeysFail() {
        val c = load("decrypt.json").getValue("cases").jsonArray[1].jsonObject
        val k = SyncCrypto.deriveKeys(B64u.decode(c.str("seed")))
        val s = c.str("sealed")
        val flipped = s.substring(0, 40) + (if (s[40] == 'A') 'B' else 'A') + s.substring(41)
        assertFailsWith<Exception> { SyncCrypto.open(k.encKey, flipped) }
        assertFailsWith<Exception> { SyncCrypto.open(SyncCrypto.deriveKeys(ByteArray(32) { 9 }).encKey, s) }
    }

    @Test fun hlc() {
        val v = load("hlc.json")
        for (run in v.getValue("runs").jsonArray.map { it.jsonObject }) {
            val device = run.str("device")
            var c = (run["start"] as? JsonPrimitive)?.takeIf { it.isString }?.let { Clock.decode(it.content) } ?: Clock(0, 0, device)
            for (o in run.getValue("ops").jsonArray.map { it.jsonObject }) {
                val now = o.getValue("now").jsonPrimitive.long
                c = if (o.str("op") == "tick") c.tick(now) else c.receive(o.str("remote"), now)
                assertEquals(o.str("expect"), c.encode())
            }
        }
        for (d in v.getValue("decode").jsonArray.map { it.jsonObject }) {
            assertEquals(Clock(d.getValue("ms").jsonPrimitive.long, d.getValue("counter").jsonPrimitive.long, d.str("device")), Clock.decode(d.str("stamp")))
        }
    }

    /**
     * Kotlin → web: blobs sealed here must open in the web app (src/sync/vectors.test.ts reads this file).
     * UPDATE_VECTORS=1 rewrites it; otherwise the committed file must still open here too.
     */
    @Test fun sealedByKotlin() {
        val file = File(dir, "kotlin-sealed.json")
        val payloads = listOf(
            buildJsonObject { put("v", JsonPrimitive(1)); put("tables", buildJsonObject { put("tasks", buildJsonArray { add(buildJsonObject { put("id", JsonPrimitive("w1")); put("title", JsonPrimitive("From the widget ✓ 🌱")); put("hlc", JsonPrimitive("0miuxv7k0:0001:abc-w")) }) }) }) },
            buildJsonObject { put("big", JsonPrimitive("y".repeat(10000))) },
        )
        if (System.getenv("UPDATE_VECTORS") == "1") {
            val cases = payloads.mapIndexed { i, p ->
                val seed = ByteArray(32) { (it * 3 + i).toByte() }
                val k = SyncCrypto.deriveKeys(seed)
                buildJsonObject {
                    put("seed", JsonPrimitive(B64u.encode(seed)))
                    put("sealed", JsonPrimitive(SyncCrypto.seal(k.encKey, p.toString(), ByteArray(12) { (it + i).toByte() })))
                    put("json", JsonPrimitive(p.toString()))
                }
            }
            val out = buildJsonObject {
                put("about", JsonPrimitive("Blobs sealed by the Kotlin sync client (android/sync-core). The web code must open each to exactly `json`. Regenerate: UPDATE_VECTORS=1 ./gradlew -p sync-core test"))
                put("cases", JsonArray(cases))
            }
            file.writeText(Json { prettyPrint = true }.encodeToString(JsonObject.serializer(), out) + "\n")
        }
        val cases = Json.parseToJsonElement(file.readText()).jsonObject.getValue("cases").jsonArray
        assertEquals(payloads.size, cases.size)
        for (c in cases.map { it.jsonObject }) assertEquals(c.str("json"), SyncCrypto.open(SyncCrypto.deriveKeys(B64u.decode(c.str("seed"))).encKey, c.str("sealed")))
    }

    @Test fun freshSealsUseRandomIvs() {
        val k = SyncCrypto.deriveKeys(ByteArray(32))
        val a = SyncCrypto.seal(k.encKey, "{}")
        val b = SyncCrypto.seal(k.encKey, "{}")
        assertTrue(a != b)
        assertEquals("{}", SyncCrypto.open(k.encKey, a))
    }

    private fun JsonObject.str(k: String) = getValue(k).jsonPrimitive.content
}
