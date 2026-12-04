package me.amirali.greenbit.sync

import android.content.Context
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject
import me.amirali.greenbit.core.CoreEngine
import me.amirali.greenbit.mirror.MirrorDb
import me.amirali.greenbit.mirror.Rec
import me.amirali.greenbit.synccore.B64u
import me.amirali.greenbit.synccore.LocalStore
import me.amirali.greenbit.synccore.Merger
import me.amirali.greenbit.synccore.RelayClient
import me.amirali.greenbit.synccore.SyncClient
import me.amirali.greenbit.synccore.SyncCrypto
import me.amirali.greenbit.synccore.SyncCursor
import me.amirali.greenbit.synccore.SyncIdentity
import me.amirali.greenbit.synccore.SyncOutcome

/** The mirror as the Kotlin sync loop sees it. */
class MirrorLocalStore(private val db: MirrorDb) : LocalStore {
    override fun snapshot(): JsonObject = db.snapshot()
    override fun maxHlc(): String = db.maxHlc()
    override fun apply(toLocal: Map<String, List<JsonObject>>, purge: Map<String, List<String>>, settings: JsonObject?) {
        db.put(toLocal.flatMap { (t, rs) -> rs.map { Rec.of(t, it) } } + listOfNotNull(settings?.let { Rec.of(Rec.SETTINGS, it) }))
        purge.forEach { (t, ids) -> db.purge(t, ids) }
    }
    override fun observe(hlc: String) = db.observe(hlc)
    override fun loadState() = SyncCursor(db.meta(ETAG), db.meta(SYNCED_HLC))
    override fun saveState(state: SyncCursor) {
        db.setMeta(ETAG, state.etag)
        db.setMeta(SYNCED_HLC, state.syncedHlc)
    }

    companion object {
        const val ETAG = "sync:etag"
        const val SYNCED_HLC = "sync:syncedHlc"
        fun resetCursor(db: MirrorDb) {
            db.setMeta(ETAG, null)
            db.setMeta(SYNCED_HLC, null)
        }
    }
}

object NativeSync {
    const val RUNNING = "sync:running"
    const val LAST = "sync:lastSyncedAt"
    const val ERROR = "sync:error"

    /** One sync run with the relay, on the calling (background) thread. */
    fun run(context: Context, config: NativeSyncConfig): SyncOutcome {
        val db = MirrorDb.get(context)
        db.setDeviceId(config.deviceId)
        val keys = SyncCrypto.deriveKeys(B64u.decode(config.seed))
        // mergeStates from src/sync/merge.ts, run in core.js: the same code the web app merges with.
        val merger = Merger { local, remote, now -> runBlocking { CoreEngine.callObject(context, "merge", local, remote, now) } }
        val client = SyncClient(keys, RelayClient(config.relayUrl, keys.relayKey), MirrorLocalStore(db), merger, SyncIdentity(config.deviceId, config.deviceName))
        return client.syncOnce()
    }
}
