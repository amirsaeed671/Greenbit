package me.amirali.greenbit.mirror

import android.content.Context
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import me.amirali.greenbit.Time
import me.amirali.greenbit.core.CoreEngine

/** Edits made outside the app, using core.js for the rules so they match the app exactly. */
object Ops {
    private fun db(c: Context) = MirrorDb.get(c)

    /** Check a task off; a recurring one moves to its next due date (completionPatch). */
    suspend fun completeTask(context: Context, id: String): Boolean {
        val task = db(context).get("tasks", id)?.takeIf { it.str("deletedAt") == null } ?: return false
        val done = CoreEngine.callObject(context, "completeTask", task, Time.today(), Time.nowIso())
        Records.save(context, "tasks", done)
        Records.committed(context)
        return true
    }

    /** Same rule as taskRepo.reopen. */
    suspend fun reopenTask(context: Context, id: String): Boolean {
        val task = db(context).get("tasks", id)?.takeIf { it.str("deletedAt") == null } ?: return false
        Records.save(context, "tasks", CoreEngine.callObject(context, "reopenTask", task))
        Records.committed(context)
        return true
    }

    fun deleteTask(context: Context, id: String) {
        if (Records.remove(context, "tasks", id)) Records.committed(context)
    }

    fun updateTask(context: Context, id: String, change: Map<String, kotlinx.serialization.json.JsonElement?>) {
        if (Records.patch(context, "tasks", id, change)) Records.committed(context)
    }

    /** Snooze 10 min: adds an absolute reminder, as the web app's notification action does. */
    fun snoozeTask(context: Context, id: String) {
        val task = db(context).get("tasks", id) ?: return
        val reminders = (task["reminders"] as? JsonArray).orEmpty()
        val r = JsonObject(mapOf("id" to JsonPrimitive(Records.newId()), "type" to JsonPrimitive("absolute"), "at" to JsonPrimitive(Time.localAt(System.currentTimeMillis() + 10 * 60_000))))
        updateTask(context, id, mapOf("reminders" to JsonArray(reminders + r)))
    }

    /**
     * Save a task from the quick-add popup. `parsed` is core.js quickAdd's result; a new #project
     * is created first (same colour pick as the app).
     */
    fun addTask(context: Context, parsed: JsonObject): JsonObject? {
        val task = (parsed["task"] as? JsonObject) ?: return null
        var t = task
        (parsed["newProject"] as? JsonObject)?.let { np ->
            val name = np.str("name")!!
            val existing = liveRecords(context, "projects").firstOrNull { it.str("name").equals(name, ignoreCase = true) }
            val projectId = existing?.str("id") ?: Records.save(context, "projects", JsonObject(mapOf(
                "id" to JsonPrimitive(Records.newId()),
                "name" to JsonPrimitive(name),
                "color" to np.getValue("color"),
                "order" to JsonPrimitive(liveRecords(context, "projects").size),
            ))).str("id")
            t = JsonObject(t + ("projectId" to JsonPrimitive(projectId)))
        }
        val saved = Records.save(context, "tasks", JsonObject(t + mapOf("id" to JsonPrimitive(Records.newId()), "order" to JsonPrimitive(System.currentTimeMillis()))))
        Records.committed(context)
        return saved
    }

    /** One habit entry for today (the habits widget's ＋ and the entry popup). */
    fun addEntry(context: Context, habitId: String, volume: Double, note: String? = null): Boolean {
        if (volume <= 0) return false
        val habit = db(context).get("habits", habitId)?.takeIf { it.str("deletedAt") == null } ?: return false
        val today = Time.today()
        // Same as repo.addEntry: an entry before the habit's start moves the start back.
        if (today < (habit.str("createdAt") ?: today)) Records.patch(context, "habits", habitId, mapOf("createdAt" to JsonPrimitive(today)))
        val v: Number = if (volume % 1.0 == 0.0) volume.toLong() else volume
        Records.save(context, "entries", JsonObject(buildMap {
            put("id", JsonPrimitive(Records.newId()))
            put("habitId", JsonPrimitive(habitId))
            put("date", JsonPrimitive(today))
            put("volume", JsonPrimitive(v))
            if (!note.isNullOrBlank()) put("note", JsonPrimitive(note.trim()))
        }))
        Records.committed(context)
        return true
    }

    suspend fun addNote(context: Context, title: String, body: String, projectId: String?): JsonObject {
        val note = CoreEngine.callObject(context, "quickNote", title, body, Time.nowIso(), projectId)
        val saved = Records.save(context, "notes", JsonObject(note + ("id" to JsonPrimitive(Records.newId()))))
        Records.committed(context)
        return saved
    }

    fun liveRecords(context: Context, tbl: String): List<JsonObject> =
        (db(context).snapshot()["tables"]!!.jsonObject[tbl]?.jsonArray).orEmpty().map { it.jsonObject }.filter { it.str("deletedAt") == null }
}
