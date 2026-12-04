package me.amirali.greenbit.mirror

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import me.amirali.greenbit.synccore.Clock
import me.amirali.greenbit.synccore.SYNCED
import java.util.UUID

/** One synced record. `tbl` is a synced table or "settings" (json = { value, hlc }). */
data class Rec(val tbl: String, val id: String, val hlc: String, val json: JsonObject) {
    val deletedAt: String? get() = json["deletedAt"]?.jsonPrimitive?.contentOrNull

    companion object {
        const val SETTINGS = "settings"
        fun of(tbl: String, json: JsonObject): Rec = Rec(tbl, if (tbl == SETTINGS) SETTINGS else json.str("id")!!, json.str("hlc") ?: "", json)
    }
}

internal fun JsonObject.str(k: String): String? = (this[k] as? JsonPrimitive)?.contentOrNull

/**
 * The Android side's copy of the synced data (plan §3.1): a second Greenbit "device" on the phone
 * that widgets, popups and background sync read and write while the app is closed.
 *
 * - One row per record, in the relay's JSON shape. A write only lands if its clock stamp is newer.
 * - `seq` grows with every write, so readers can ask for "changes since X".
 * - Native edits are stamped `<appDeviceId>-w`, so they never tie with the app's own stamps.
 */
class MirrorDb private constructor(context: Context) : SQLiteOpenHelper(context, "mirror.db", null, 1) {

    companion object {
        @Volatile private var instance: MirrorDb? = null
        fun get(context: Context): MirrorDb = instance ?: synchronized(this) { instance ?: MirrorDb(context.applicationContext).also { instance = it } }
        val TABLES = SYNCED + Rec.SETTINGS
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE records (tbl TEXT NOT NULL, id TEXT NOT NULL, hlc TEXT NOT NULL, deleted_at TEXT, json TEXT NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY (tbl, id))")
        db.execSQL("CREATE INDEX records_seq ON records (seq)")
        db.execSQL("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {}

    /* ------------------------------ records ------------------------------ */

    /** Store records whose stamp is newer than what's here. Returns the ones that were written. */
    @Synchronized
    fun put(records: List<Rec>): List<Rec> {
        if (records.isEmpty()) return emptyList()
        val db = writableDatabase
        val written = mutableListOf<Rec>()
        var maxHlc = ""
        db.beginTransaction()
        try {
            var seq = latestSeq(db)
            for (r in records) {
                if (r.tbl !in TABLES) continue
                val cur = db.rawQuery("SELECT hlc FROM records WHERE tbl = ? AND id = ?", arrayOf(r.tbl, r.id)).use { if (it.moveToFirst()) it.getString(0) else null }
                if (cur != null && !Clock.newer(r.hlc, cur)) continue
                db.insertWithOnConflict("records", null, ContentValues().apply {
                    put("tbl", r.tbl); put("id", r.id); put("hlc", r.hlc); put("deleted_at", r.deletedAt); put("json", r.json.toString()); put("seq", ++seq)
                }, SQLiteDatabase.CONFLICT_REPLACE)
                written += r
                if (r.hlc > maxHlc) maxHlc = r.hlc
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
        if (maxHlc.isNotEmpty()) observe(maxHlc)
        return written
    }

    @Synchronized
    fun purge(tbl: String, ids: List<String>) {
        val db = writableDatabase
        db.beginTransaction()
        try {
            for (id in ids) db.delete("records", "tbl = ? AND id = ?", arrayOf(tbl, id))
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    fun get(tbl: String, id: String): JsonObject? =
        readableDatabase.rawQuery("SELECT json FROM records WHERE tbl = ? AND id = ?", arrayOf(tbl, id)).use { if (it.moveToFirst()) Json.parseToJsonElement(it.getString(0)).jsonObject else null }

    fun get(keys: List<Pair<String, String>>): List<Rec> = keys.mapNotNull { (t, id) -> get(t, id)?.let { Rec(t, id, it.str("hlc") ?: "", it) } }

    /** id → hlc per table, tombstones included. */
    fun index(): Map<String, Map<String, String>> {
        val out = TABLES.associateWith { mutableMapOf<String, String>() }
        readableDatabase.rawQuery("SELECT tbl, id, hlc FROM records", null).use { c -> while (c.moveToNext()) out[c.getString(0)]?.put(c.getString(1), c.getString(2)) }
        return out
    }

    fun changesSince(since: Long): Pair<Long, List<Rec>> {
        val db = readableDatabase
        val seq = latestSeq(db)
        val recs = db.rawQuery("SELECT tbl, id, hlc, json FROM records WHERE seq > ? ORDER BY seq", arrayOf(since.toString())).use { c ->
            buildList { while (c.moveToNext()) add(Rec(c.getString(0), c.getString(1), c.getString(2), Json.parseToJsonElement(c.getString(3)).jsonObject)) }
        }
        return seq to recs
    }

    fun latestSeq(): Long = latestSeq(readableDatabase)
    private fun latestSeq(db: SQLiteDatabase): Long = db.rawQuery("SELECT COALESCE(MAX(seq), 0) FROM records", null).use { it.moveToFirst(); it.getLong(0) }

    fun isEmpty(): Boolean = readableDatabase.rawQuery("SELECT 1 FROM records LIMIT 1", null).use { !it.moveToFirst() }

    /** Everything, in the relay's state shape: { v: 1, at, tables: { … }, settings? }. */
    fun snapshot(): JsonObject {
        val tables = SYNCED.associateWith { mutableListOf<JsonObject>() }
        var settings: JsonObject? = null
        readableDatabase.rawQuery("SELECT tbl, json FROM records", null).use { c ->
            while (c.moveToNext()) {
                val o = Json.parseToJsonElement(c.getString(1)).jsonObject
                if (c.getString(0) == Rec.SETTINGS) settings = o else tables[c.getString(0)]?.add(o)
            }
        }
        return buildJsonObject {
            put("v", JsonPrimitive(1))
            put("at", JsonPrimitive(me.amirali.greenbit.Time.nowIso()))
            put("tables", JsonObject(tables.mapValues { JsonArray(it.value) }))
            settings?.let { put("settings", it) }
        }
    }

    fun maxHlc(): String = readableDatabase.rawQuery("SELECT COALESCE(MAX(hlc), '') FROM records", null).use { it.moveToFirst(); it.getString(0) }

    /* ------------------------------ clock ------------------------------ */

    /** The app's device id (handed over by the app); until then a local one. Native stamps use `<id>-w`. */
    fun deviceId(): String = meta("device") ?: ("a" + UUID.randomUUID().toString().replace("-", "").take(9)).also { setMeta("device", it) }

    fun setDeviceId(id: String) {
        if (id.isBlank() || id == meta("device")) return
        setMeta("device", id)
        // Keep the clock's position, under the new device name.
        meta("clock")?.let { setMeta("clock", Clock.decode(it).copy(device = "$id-w").encode()) }
    }

    private fun clock(): Clock = meta("clock")?.let(Clock::decode) ?: Clock(0, 0, "${deviceId()}-w")

    /** Next stamp for a native edit, moved past every stamp seen. */
    @Synchronized
    fun stamp(): String {
        val c = clock().tick(System.currentTimeMillis())
        setMeta("clock", c.encode())
        return c.encode()
    }

    @Synchronized
    fun observe(remote: String) {
        if (remote.isEmpty()) return
        setMeta("clock", clock().receive(remote, System.currentTimeMillis()).encode())
    }

    /* ------------------------------ meta ------------------------------ */

    fun meta(key: String): String? = readableDatabase.rawQuery("SELECT value FROM meta WHERE key = ?", arrayOf(key)).use { if (it.moveToFirst()) it.getString(0) else null }

    fun setMeta(key: String, value: String?) {
        if (value == null) writableDatabase.delete("meta", "key = ?", arrayOf(key))
        else writableDatabase.insertWithOnConflict("meta", null, ContentValues().apply { put("key", key); put("value", value) }, SQLiteDatabase.CONFLICT_REPLACE)
    }

    fun metaKeys(prefix: String): List<String> =
        readableDatabase.rawQuery("SELECT key FROM meta WHERE key LIKE ?", arrayOf("$prefix%")).use { c -> buildList { while (c.moveToNext()) add(c.getString(0)) } }
}
