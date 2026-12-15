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

/**
 * Builds each widget's model with core.js and caches it in the widget's own state, so rendering
 * only reads the cache (plan §3.5). Rebuilt after every mirror change and at midnight.
 */
object Widgets {
    val TODAY = JsonObject(mapOf("kind" to JsonPrimitive("today")))

    private suspend fun ids(context: Context, cls: Class<out GlanceAppWidget>): List<GlanceId> = GlanceAppWidgetManager(context).getGlanceIds(cls)

    suspend fun rebuild(context: Context, state: JsonObject) {
        val db = MirrorDb.get(context)
        val today = Time.today()
        val now = Time.nowTime()
        val empty = db.isEmpty()
        val on = CoreEngine.callObject(context, "modules", state)
        val OFF = JsonObject(mapOf("off" to JsonPrimitive(true)))
        /** Caches each widget's model; a widget whose part of the app is turned off gets just `off`. */
        suspend fun store(cls: Class<out GlanceAppWidget>, widget: GlanceAppWidget, module: String, model: suspend (Preferences) -> JsonObject) {
            val enabled = on.b(module)
            for (id in ids(context, cls)) {
                updateAppWidgetState(context, id) { p ->
                    val m = if (enabled) model(p) else OFF
                    p[WidgetKeys.MODEL] = JsonObject(m + ("empty" to JsonPrimitive(empty))).toString()
                }
                widget.update(context, id)
            }
        }
        store(TasksWidget::class.java, TasksWidget(), "tasks") { p ->
            val filter = p.json(WidgetKeys.FILTER) ?: TODAY
            CoreEngine.callObject(context, "tasksModel", state, filter, today, now)
        }
        val habitIds = ids(context, HabitsWidget::class.java) + ids(context, HabitWidget::class.java)
        if (habitIds.isNotEmpty()) {
            val habits = if (on.b("habits")) CoreEngine.call(context, "habitsModel", state, today).jsonArray else JsonArray(emptyList())
            val all = JsonObject(mapOf("habits" to habits))
            store(HabitsWidget::class.java, HabitsWidget(), "habits") { all }
            store(HabitWidget::class.java, HabitWidget(), "habits") { p ->
                val id = p[WidgetKeys.HABIT]
                JsonObject(mapOf("habit" to (habits.firstOrNull { it.jsonObject.s("id") == id } ?: kotlinx.serialization.json.JsonNull), "chosen" to JsonPrimitive(id != null)))
            }
        }
        if (ids(context, NotesWidget::class.java).isNotEmpty()) {
            val notes = if (on.b("notes")) JsonObject(mapOf("notes" to CoreEngine.call(context, "notesModel", state, 30))) else OFF
            store(NotesWidget::class.java, NotesWidget(), "notes") { notes }
        }
        if (ids(context, InsightsWidget::class.java).isNotEmpty()) {
            val insights = if (on.b("habits")) CoreEngine.callObject(context, "insightsModel", state, today, 30, 28) else OFF
            store(InsightsWidget::class.java, InsightsWidget(), "habits") { insights }
        }
        if (ids(context, GoalsWidget::class.java).isNotEmpty()) {
            val goals = if (on.b("tasks")) CoreEngine.callObject(context, "goalsModel", state, today) else OFF
            store(GoalsWidget::class.java, GoalsWidget(), "tasks") { goals }
        }
        SystemReceiver.scheduleMidnight(context)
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
