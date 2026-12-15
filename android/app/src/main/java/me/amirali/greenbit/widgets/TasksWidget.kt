package me.amirali.greenbit.widgets

import android.content.Context
import android.content.Intent
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.datastore.preferences.core.Preferences
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.GlanceTheme
import androidx.glance.LocalContext
import androidx.glance.LocalGlanceId
import androidx.glance.action.ActionParameters
import androidx.glance.action.actionParametersOf
import androidx.glance.action.clickable
import androidx.glance.ColorFilter
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.semantics.contentDescription
import androidx.glance.semantics.semantics
import androidx.glance.unit.ColorProvider
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.lazy.LazyColumn
import androidx.glance.appwidget.lazy.items
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.currentState
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextDecoration
import androidx.glance.text.TextStyle
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import me.amirali.greenbit.R
import me.amirali.greenbit.mirror.Ops
import me.amirali.greenbit.popups.QuickAddActivity
import me.amirali.greenbit.popups.TaskActivity
import me.amirali.greenbit.popups.TaskFilterActivity

/** Tasks widget (plan §3.5): a filter, sections of tasks with checkboxes, ⟳ and ＋. */
class TasksWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        provideContent { GlanceTheme(colors = Palette.glance) { Content() } }
    }

    @Composable
    private fun Content() {
        val context = LocalContext.current
        val glanceId = LocalGlanceId.current
        val prefs = currentState<Preferences>()
        val model = prefs.json(WidgetKeys.MODEL)
        val appWidgetId = GlanceAppWidgetManager(context).getAppWidgetId(glanceId)
        val filter = prefs[WidgetKeys.FILTER]
        WidgetFrame {
            Header(
                title = {
                    Row(
                        GlanceModifier.clickable(actionStartActivity(popup(context, TaskFilterActivity::class.java, appWidgetId).putExtra(TaskFilterActivity.EXTRA_FILTER, filter))),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(model?.s("title") ?: context.getString(R.string.today), style = heading, maxLines = 1)
                        Text(" ▾", style = muted)
                        val count = model?.d("count")?.toInt() ?: 0
                        if (count > 0) Text("  $count", style = muted)
                    }
                },
                actions = {
                    if (model?.b("off") != true) IconButton("＋", context.getString(R.string.add_task), actionStartActivity(popup(context, QuickAddActivity::class.java, appWidgetId).putExtra(QuickAddActivity.EXTRA_DATE, defaultDate(model))), filled = true)
                },
                context = context,
            )
            when {
                model == null -> Message(context.getString(R.string.loading))
                model.b("off") -> ModuleOff(context, context.getString(R.string.module_tasks))
                model.b("empty") -> Message(context.getString(R.string.open_app_first), actionStartActivity(openApp(context)))
                else -> TaskList(context, model)
            }
        }
    }

    @Composable
    private fun TaskList(context: Context, model: JsonObject) {
        val items = buildList {
            for (s in (model["sections"] as? JsonArray).orEmpty()) {
                val sec = s.jsonObject
                val rows = (sec["rows"] as? JsonArray).orEmpty()
                if (rows.isEmpty()) continue
                add(Item(sec.s("title") ?: "", null))
                rows.forEach { add(Item(null, it.jsonObject)) }
            }
        }
        if (items.none { it.row != null }) {
            Message(model.s("emptyText") ?: context.getString(R.string.nothing_here))
            return
        }
        val showHeaders = items.count { it.header != null } > 1
        LazyColumn(GlanceModifier.fillMaxWidth()) {
            items(items.filter { showHeaders || it.row != null }, itemId = { it.key }) { item ->
                if (item.header != null) Text(item.header, style = TextStyle(color = GlanceTheme.colors.onSurfaceVariant, fontSize = 11.sp, fontWeight = FontWeight.Bold), modifier = GlanceModifier.padding(top = 10.dp, bottom = 2.dp))
                else TaskRow(context, item.row!!)
            }
        }
    }

    private data class Item(val header: String?, val row: JsonObject?) {
        val key: Long get() = (header?.let { "h:$it" } ?: "t:${row!!.s("id")}").hashCode().toLong()
    }

    /**
     * One task, laid out like the big task apps' widgets: the check beside the title, a line under
     * it with the due date, labels and (on the right) the project, and a hairline below the row.
     */
    @Composable
    private fun TaskRow(context: Context, row: JsonObject) {
        val id = row.s("id") ?: return
        val done = row.b("completed")
        val priority = row.d("priority").toInt()
        val open = actionStartActivity(Intent(context, TaskActivity::class.java).putExtra(TaskActivity.EXTRA_ID, id).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK))
        Column(GlanceModifier.fillMaxWidth()) {
            // Top-aligned: the check sits beside the title's first line, so it stays put when the title wraps.
            Row(GlanceModifier.fillMaxWidth().padding(top = 11.dp, bottom = 10.dp), verticalAlignment = Alignment.Top) {
                val toggle = if (done && !row.b("canReopen")) null else actionRunCallback<ToggleTaskAction>(actionParametersOf(ToggleTaskAction.ID to id, ToggleTaskAction.DONE to !done))
                Box(
                    GlanceModifier.padding(start = 2.dp, end = 12.dp).let { if (toggle != null) it.clickable(toggle) else it }
                        .semantics { contentDescription = context.getString(if (done) R.string.reopen else R.string.complete) },
                ) { TaskCheck(done, priority) }
                Column(GlanceModifier.defaultWeight().clickable(open)) {
                    Text(
                        row.s("title") ?: "",
                        style = TextStyle(color = if (done) GlanceTheme.colors.onSurfaceVariant else GlanceTheme.colors.onSurface, fontSize = 15.sp, textDecoration = if (done) TextDecoration.LineThrough else TextDecoration.None),
                        maxLines = 2,
                        // 15sp text is ~20dp tall: 1dp down centres its first line on the 22dp check.
                        modifier = GlanceModifier.padding(top = 1.dp),
                    )
                    MetaLine(row)
                }
            }
            Divider()
        }
    }

    /** Due date, description icon and labels on the left; the project on the right. Nothing when there's none. */
    @Composable
    private fun MetaLine(row: JsonObject) {
        val due = row.s("due")?.takeIf { it.isNotEmpty() }?.let { if (row.b("recurring")) "$it ↻" else it }
        val labels = (row["labels"] as? JsonArray).orEmpty().mapNotNull { (it as? kotlinx.serialization.json.JsonPrimitive)?.content }
        val project = row.s("projectName")
        val described = row.b("hasDescription")
        if (due == null && labels.isEmpty() && project == null && !described) return
        val small = TextStyle(color = GlanceTheme.colors.onSurfaceVariant, fontSize = 12.sp)
        Row(GlanceModifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Row(GlanceModifier.defaultWeight(), verticalAlignment = Alignment.CenterVertically) {
                if (due != null) {
                    Text(due, style = TextStyle(color = when (row.s("dueTone")) { "overdue" -> Palette.overdue; "today" -> Palette.today; else -> GlanceTheme.colors.onSurfaceVariant }, fontSize = 12.sp), maxLines = 1)
                    Spacer(GlanceModifier.width(8.dp))
                }
                if (described) {
                    Image(ImageProvider(R.drawable.widget_description), null, GlanceModifier.size(14.dp), colorFilter = ColorFilter.tint(GlanceTheme.colors.onSurfaceVariant))
                    Spacer(GlanceModifier.width(8.dp))
                }
                if (labels.isNotEmpty()) Text(labels.joinToString("  ") { "@$it" }, style = small, maxLines = 1)
            }
            if (project != null) {
                Spacer(GlanceModifier.width(8.dp))
                Text(project, style = small, maxLines = 1)
                val color = Palette.hex(row.s("projectColor"))
                Text("  #", style = TextStyle(color = color?.let { ColorProvider(it) } ?: GlanceTheme.colors.onSurfaceVariant, fontSize = 13.sp, fontWeight = FontWeight.Bold), maxLines = 1)
            }
        }
    }

    /** The app's round checkbox: priority-coloured ring (with a light wash for p1–p3), filled with a tick when done. */
    @Composable
    private fun TaskCheck(done: Boolean, priority: Int) {
        val color = Palette.priority(priority)
        Box(GlanceModifier.size(22.dp), contentAlignment = Alignment.Center) {
            if (done) {
                Image(ImageProvider(R.drawable.task_check_fill), null, GlanceModifier.size(22.dp), colorFilter = ColorFilter.tint(color))
                Image(ImageProvider(R.drawable.task_check_mark), null, GlanceModifier.size(22.dp), colorFilter = ColorFilter.tint(ColorProvider(androidx.compose.ui.graphics.Color.White)))
            } else {
                val wash = when (priority) { 1 -> R.drawable.task_check_wash_p1; 2 -> R.drawable.task_check_wash_p2; 3 -> R.drawable.task_check_wash_p3; else -> null }
                if (wash != null) Image(ImageProvider(wash), null, GlanceModifier.size(22.dp))
                Image(ImageProvider(R.drawable.task_check_ring), null, GlanceModifier.size(22.dp), colorFilter = ColorFilter.tint(color))
            }
        }
    }

    private fun defaultDate(model: JsonObject?): String? =
        (model?.get("sections") as? JsonArray)?.firstNotNullOfOrNull { it.jsonObject.s("date") }
}

/** Popups started from a widget run in their own task, so the app's back stack is untouched. */
fun popup(context: Context, cls: Class<*>, appWidgetId: Int): Intent =
    Intent(context, cls).putExtra(android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION)

class ToggleTaskAction : ActionCallback {
    companion object {
        val ID = ActionParameters.Key<String>("id")
        val DONE = ActionParameters.Key<Boolean>("done")
    }

    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        val id = parameters[ID] ?: return
        if (parameters[DONE] == true) Ops.completeTask(context, id) else Ops.reopenTask(context, id)
    }
}

class TasksWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = TasksWidget()
    override fun onUpdate(context: Context, appWidgetManager: android.appwidget.AppWidgetManager, appWidgetIds: IntArray) {
        super.onUpdate(context, appWidgetManager, appWidgetIds)
        me.amirali.greenbit.sync.Changes.refreshSoon(context, 0)
    }
}
