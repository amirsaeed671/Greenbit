package me.amirali.greenbit.synccore

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.time.Instant
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToLong

/** The tables whose records sync (src/core/synced.ts). */
val SYNCED = listOf("habits", "entries", "projects", "labels", "tasks", "notes", "goals")

/**
 * The device's copy of the data, as the sync loop needs it. On Android this is the mirror (SQLite).
 * The state is the relay's JSON shape: { v: 1, at, tables: { tasks: [...], ... }, settings? }.
 */
interface LocalStore {
    fun snapshot(): JsonObject
    /** Highest clock stamp stored locally (anything above the last synced stamp is pending). */
    fun maxHlc(): String
    /** Store what other devices changed (records kept as they are, never re-stamped) and drop purged tombstones. */
    fun apply(toLocal: Map<String, List<JsonObject>>, purge: Map<String, List<String>>, settings: JsonObject?)
    /** Move the local clock past a remote stamp. */
    fun observe(hlc: String)
    fun loadState(): SyncCursor
    fun saveState(state: SyncCursor)
}

data class SyncCursor(val etag: String? = null, val syncedHlc: String? = null)

/** mergeStates from src/sync/merge.ts. On Android: core.js in the JS engine, so it is the very same code. */
fun interface Merger {
    /** Returns MergeResult JSON: { state, toLocal, settingsToLocal?, purge, remoteChanged, maxHlc }. */
    fun merge(local: JsonObject, remote: JsonObject?, now: Long): JsonObject
}

class SyncIdentity(val deviceId: String, val deviceName: String)

sealed interface SyncOutcome {
    data object Unchanged : SyncOutcome
    data class Synced(val applied: Int, val uploaded: Boolean) : SyncOutcome
}

/** retry = worth trying again later (network, relay hiccup); otherwise the user must act (wrong code, too large). */
class SyncFailure(message: String, val retry: Boolean) : Exception(message)

/** Same randomised, growing wait as conflictBackoff in src/sync/engine.ts. */
fun conflictBackoff(attempt: Int, rand: Double = Math.random()): Long = (min(4000.0, 300 * 2.0.pow(attempt)) * (0.5 + rand)).roundToLong()

/**
 * One sync run, step for step the same as syncOnce in src/sync/engine.ts:
 * pull (conditional when nothing is pending), decrypt, merge per record, apply, push if the relay
 * is behind, retry on conflicts, and after two rejected writes write the merge unconditionally.
 */
class SyncClient(
    private val keys: ChainKeys,
    private val relay: RelayClient,
    private val store: LocalStore,
    private val merger: Merger,
    private val identity: SyncIdentity,
    private val clock: () -> Long = System::currentTimeMillis,
    private val sleep: (Long) -> Unit = { Thread.sleep(it) },
) {
    companion object {
        const val MAX_ATTEMPTS = 6
        private const val DAY_MS = 86_400_000L
    }

    fun syncOnce(force: Boolean = false): SyncOutcome {
        val saved = store.loadState()
        var rejected = 0
        for (attempt in 0 until MAX_ATTEMPTS) {
            if (attempt > 0) sleep(conflictBackoff(attempt - 1))
            val forceThis = force || rejected >= 2
            val pending = forceThis || store.maxHlc() > (saved.syncedHlc ?: "")
            var remote: JsonObject? = null
            var etag: String? = null
            val pulled = try {
                relay.pull(if (pending) null else saved.etag)
            } catch (e: RelayException) {
                throw SyncFailure(e.message ?: "Sync failed", true)
            }
            when (pulled) {
                Pull.NotModified -> return SyncOutcome.Unchanged
                Pull.Empty -> {}
                is Pull.Data -> {
                    etag = pulled.etag
                    remote = try {
                        Json.parseToJsonElement(SyncCrypto.open(keys.encKey, pulled.data)).jsonObject
                    } catch (e: Exception) {
                        throw SyncFailure("Could not decrypt the synced data. Is this the right sync code?", false)
                    }
                    val v = remote["v"]?.jsonPrimitive?.contentOrNull
                    if (v != "1") throw SyncFailure("The synced data is from a newer version of Greenbit. Update the app.", false)
                    remoteMaxHlc(remote).takeIf { it.isNotEmpty() }?.let(store::observe)
                }
            }

            val m = merger.merge(store.snapshot(), remote, clock())
            val toLocal = m.objMap("toLocal") { it.jsonArray.map { r -> r.jsonObject } }
            val purge = m.objMap("purge") { it.jsonArray.map { id -> id.jsonPrimitive.content } }
            val settings = (m["settingsToLocal"] as? JsonObject)
            if (toLocal.isNotEmpty() || purge.isNotEmpty() || settings != null) store.apply(toLocal, purge, settings)
            val maxHlc = m["maxHlc"]?.jsonPrimitive?.contentOrNull ?: ""
            if (maxHlc.isNotEmpty()) store.observe(maxHlc)

            // This physical device is listed once, under the app's id and name.
            val devices = (remote?.get("devices") as? JsonObject)?.toMutableMap() ?: mutableMapOf()
            val mine = devices[identity.deviceId] as? JsonObject
            val lastSeen = mine?.get("lastSeen")?.jsonPrimitive?.contentOrNull?.let { runCatching { Instant.parse(it).toEpochMilli() }.getOrNull() }
            val stale = mine == null || mine["name"]?.jsonPrimitive?.contentOrNull != identity.deviceName || lastSeen == null || clock() - lastSeen > DAY_MS
            if (stale) devices[identity.deviceId] = buildJsonObject {
                put("name", JsonPrimitive(identity.deviceName))
                put("lastSeen", JsonPrimitive(Instant.ofEpochMilli(clock()).toString()))
            }

            val applied = toLocal.values.sumOf { it.size }
            var uploaded = false
            val remoteChanged = m["remoteChanged"]?.jsonPrimitive?.content == "true"
            if (remoteChanged || stale || pulled == Pull.Empty || forceThis) {
                val state = m.getValue("state").jsonObject
                val body = JsonObject(state + ("devices" to JsonObject(devices)))
                val sealed = SyncCrypto.seal(keys.encKey, body.toString())
                val pushed = try {
                    relay.push(sealed, if (pulled == Pull.Empty) null else etag, forceThis)
                } catch (e: RelayException) {
                    throw SyncFailure(e.message ?: "Sync failed", true)
                }
                when (pushed) {
                    Push.Conflict -> {
                        rejected++
                        continue
                    }
                    Push.TooLarge -> throw SyncFailure("Your data is too large to sync (over 4 MB compressed).", false)
                    is Push.Saved -> {
                        etag = pushed.etag
                        uploaded = true
                    }
                }
            }
            store.saveState(SyncCursor(etag, if (maxHlc > (saved.syncedHlc ?: "")) maxHlc else saved.syncedHlc))
            return SyncOutcome.Synced(applied, uploaded)
        }
        throw SyncFailure("Couldn’t save to the sync relay.", true)
    }

    private fun remoteMaxHlc(remote: JsonObject): String {
        var max = ""
        val tables = remote["tables"] as? JsonObject
        for (t in SYNCED) for (r in (tables?.get(t) as? kotlinx.serialization.json.JsonArray).orEmpty()) {
            val h = (r as? JsonObject)?.get("hlc")?.jsonPrimitive?.contentOrNull ?: continue
            if (h > max) max = h
        }
        val s = (remote["settings"] as? JsonObject)?.get("hlc")?.jsonPrimitive?.contentOrNull
        if (s != null && s > max) max = s
        return max
    }

    private fun <T> JsonObject.objMap(key: String, f: (JsonElement) -> T): Map<String, T> =
        ((this[key] as? JsonObject) ?: JsonObject(emptyMap())).filterValues { it !is JsonNull }.mapValues { f(it.value) }
}
