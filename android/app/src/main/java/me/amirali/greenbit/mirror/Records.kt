package me.amirali.greenbit.mirror

import android.content.Context
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import me.amirali.greenbit.Time
import me.amirali.greenbit.sync.Changes
import java.util.UUID

/** Native edits (widgets, popups, notification actions): stamped, stored, then everything is told. */
object Records {
    fun newId(): String = UUID.randomUUID().toString()

    /** Save a whole record with a fresh stamp (like repo.save). */
    fun save(context: Context, tbl: String, record: JsonObject): JsonObject {
        val db = MirrorDb.get(context)
        val r = JsonObject(record + mapOf("hlc" to JsonPrimitive(db.stamp()), "updatedAt" to JsonPrimitive(Time.nowIso())))
        db.put(listOf(Rec.of(tbl, r)))
        return r
    }

    /** Change some fields of a live record (like repo.patch). A key mapped to null is removed. Returns false if it's gone. */
    fun patch(context: Context, tbl: String, id: String, change: Map<String, kotlinx.serialization.json.JsonElement?>): Boolean {
        val cur = MirrorDb.get(context).get(tbl, id) ?: return false
        if (cur.str("deletedAt") != null) return false
        val next = cur.toMutableMap()
        for ((k, v) in change) if (v == null) next.remove(k) else next[k] = v
        save(context, tbl, JsonObject(next))
        return true
    }

    /** Tombstone (like repo.remove). */
    fun remove(context: Context, tbl: String, id: String): Boolean {
        val cur = MirrorDb.get(context).get(tbl, id) ?: return false
        if (cur.str("deletedAt") != null) return false
        val db = MirrorDb.get(context)
        db.put(listOf(Rec.of(tbl, JsonObject(cur + mapOf("deletedAt" to JsonPrimitive(Time.nowIso()), "hlc" to JsonPrimitive(db.stamp()))))))
        return true
    }

    /** After one or more native edits: refresh widgets and reminders, tell the open app, sync soon. */
    fun committed(context: Context) = Changes.afterNativeEdit(context)
}
