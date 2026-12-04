package me.amirali.greenbit.widgets

import android.content.Context
import androidx.datastore.preferences.core.Preferences
import androidx.glance.GlanceId
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.state.updateAppWidgetState
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import me.amirali.greenbit.Time
import me.amirali.greenbit.core.CoreEngine
import me.amirali.greenbit.mirror.MirrorDb
import me.amirali.greenbit.reminders.SystemReceiver
import me.amirali.greenbit.sync.NativeSync
import me.amirali.greenbit.sync.SeedStore

/**
 * Builds each widget's model with core.js and caches it in the widget's own state, so rendering
 * only reads the cache (plan §3.5). Rebuilt after every mirror change and at midnight.
 */
object Widgets {
    val TODAY = JsonObject(mapOf("kind" to JsonPrimitive("today")))

    private suspend fun ids(context: Context, cls: Class<out GlanceAppWidget>): List<GlanceId> = GlanceAppWidgetManager(context).getGlanceIds(cls)

    fun syncLine(context: Context): JsonObject {
        val db = MirrorDb.get(context)
        return JsonObject(buildMap {
            put("on", JsonPrimitive(SeedStore.has(context)))
            put("running", JsonPrimitive(db.meta(NativeSync.RUNNING)?.toLongOrNull()?.let { System.currentTimeMillis() - it < 120_000 } == true))
            db.meta(NativeSync.LAST)?.toLongOrNull()?.let { put("last", JsonPrimitive(it)) }
            db.meta(NativeSync.ERROR)?.let { put("error", JsonPrimitive(it)) }
        })
    }

    suspend fun rebuild(context: Context, state: JsonObject) {
        val db = MirrorDb.get(context)
        val today = Time.today()
        val now = Time.nowTime()
        val empty = db.isEmpty()
        val sync = syncLine(context).toString()
        suspend fun store(cls: Class<out GlanceAppWidget>, widget: GlanceAppWidget, model: suspend (Preferences) -> JsonObject) {
            for (id in ids(context, cls)) {
                updateAppWidgetState(context, id) { p ->
                    val m = model(p)
                    p[WidgetKeys.MODEL] = JsonObject(m + ("empty" to JsonPrimitive(empty))).toString()
                    p[WidgetKeys.SYNC] = sync
                }
                widget.update(context, id)
            }
        }
        store(TasksWidget::class.java, TasksWidget()) { p ->
            val filter = p.json(WidgetKeys.FILTER) ?: TODAY
            CoreEngine.callObject(context, "tasksModel", state, filter, today, now)
        }
        val habitIds = ids(context, HabitsWidget::class.java) + ids(context, HabitWidget::class.java)
        if (habitIds.isNotEmpty()) {
            val habits = CoreEngine.call(context, "habitsModel", state, today).jsonArray
            val all = JsonObject(mapOf("habits" to habits))
            store(HabitsWidget::class.java, HabitsWidget()) { all }
            store(HabitWidget::class.java, HabitWidget()) { p ->
                val id = p[WidgetKeys.HABIT]
                JsonObject(mapOf("habit" to (habits.firstOrNull { it.jsonObject.s("id") == id } ?: kotlinx.serialization.json.JsonNull), "chosen" to JsonPrimitive(id != null)))
            }
        }
        if (ids(context, NotesWidget::class.java).isNotEmpty()) {
            val notes = JsonObject(mapOf("notes" to CoreEngine.call(context, "notesModel", state, 30)))
            store(NotesWidget::class.java, NotesWidget()) { notes }
        }
        if (ids(context, InsightsWidget::class.java).isNotEmpty()) {
            val insights = CoreEngine.callObject(context, "insightsModel", state, today, 30, 28)
            store(InsightsWidget::class.java, InsightsWidget()) { insights }
        }
        SystemReceiver.scheduleMidnight(context)
    }

    /** Just the sync line (spinner on/off), without rebuilding models. */
    suspend fun redraw(context: Context) {
        val sync = syncLine(context).toString()
        for ((cls, w) in listOf(TasksWidget::class.java to TasksWidget(), HabitsWidget::class.java to HabitsWidget(), HabitWidget::class.java to HabitWidget(), NotesWidget::class.java to NotesWidget(), InsightsWidget::class.java to InsightsWidget())) {
            for (id in ids(context, cls)) {
                updateAppWidgetState(context, id) { it[WidgetKeys.SYNC] = sync }
                w.update(context, id)
            }
        }
    }

    suspend fun setTaskFilter(context: Context, id: GlanceId, filter: JsonObject) {
        updateAppWidgetState(context, id) { it[WidgetKeys.FILTER] = filter.toString() }
        rebuildOne(context)
    }

    suspend fun setHabit(context: Context, id: GlanceId, habitId: String) {
        updateAppWidgetState(context, id) { it[WidgetKeys.HABIT] = habitId }
        rebuildOne(context)
    }

    private suspend fun rebuildOne(context: Context) = me.amirali.greenbit.sync.Changes.refreshNow(context)

    @Suppress("unused") private fun JsonArray.ids() = map { it.jsonObject.s("id") }
    @Suppress("unused") private val json = Json
}
