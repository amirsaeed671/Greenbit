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
import androidx.glance.action.ActionParameters
import androidx.glance.action.actionParametersOf
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.LinearProgressIndicator
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.lazy.LazyColumn
import androidx.glance.appwidget.lazy.items
import androidx.glance.appwidget.provideContent
import androidx.glance.appwidget.state.updateAppWidgetState
import androidx.glance.background
import androidx.glance.currentState
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import me.amirali.greenbit.R
import me.amirali.greenbit.mirror.Ops
import me.amirali.greenbit.popups.HabitEntryActivity

/** Habits widget (plan §3.5): each habit's plant, progress toward its tiers, streak and a quick ＋. */
class HabitsWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        provideContent { GlanceTheme(colors = Palette.glance) { Content() } }
    }

    @Composable
    private fun Content() {
        val context = LocalContext.current
        val prefs = currentState<Preferences>()
        val model = prefs.json(WidgetKeys.MODEL)
        val sync = SyncLine.from(prefs.json(WidgetKeys.SYNC))
        val ticked = prefs[WidgetKeys.TICK]
        WidgetFrame {
            Header(
                title = { Text(context.getString(R.string.habits), style = heading, maxLines = 1, modifier = GlanceModifier.clickable(actionStartActivity(openApp(context, "/habits")))) },
                actions = { SyncButton(context, sync) },
                sync = sync,
                context = context,
            )
            val habits = (model?.get("habits") as? JsonArray).orEmpty().map { it.jsonObject }
            when {
                model == null -> Message(context.getString(R.string.loading))
                model.b("empty") -> Message(context.getString(R.string.open_app_first), actionStartActivity(openApp(context)))
                habits.isEmpty() -> Message(context.getString(R.string.no_habits), actionStartActivity(openApp(context, "/habits")))
                else -> LazyColumn(GlanceModifier.fillMaxWidth()) {
                    items(habits, itemId = { (it.s("id") ?: "").hashCode().toLong() }) { HabitRow(context, it, ticked == it.s("id")) }
                }
            }
        }
    }
}

@Composable
fun HabitRow(context: Context, h: JsonObject, ticked: Boolean) {
    val id = h.s("id") ?: return
    val plant = h["plant"] as? JsonObject
    Row(GlanceModifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(plantSymbol(plant?.s("stage") ?: "", plant?.b("wilting") == true), style = TextStyle(fontSize = 22.sp), modifier = GlanceModifier.padding(end = 8.dp))
        Column(GlanceModifier.defaultWeight().clickable(actionStartActivity(openApp(context, "/habits/$id")))) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(h.s("name") ?: "", style = body, maxLines = 1, modifier = GlanceModifier.defaultWeight())
                val streak = h.d("streak").toInt()
                if (streak > 0) Text("🔥$streak", style = muted)
            }
            Spacer(GlanceModifier.height(3.dp))
            LinearProgressIndicator(
                progress = progress(h),
                modifier = GlanceModifier.fillMaxWidth().height(6.dp).cornerRadius(3.dp),
                color = Palette.tier(h.s("tier").takeUnless { it.isNullOrEmpty() } ?: "minimum"),
                backgroundColor = GlanceTheme.colors.surfaceVariant,
            )
            Text(amountLine(h), style = muted, maxLines = 1)
        }
        Spacer(GlanceModifier.width(6.dp))
        IconButton("⋯", context.getString(R.string.log_amount), actionStartActivity(popup(context, HabitEntryActivity::class.java, -1).putExtra(HabitEntryActivity.EXTRA_ID, id)))
        Spacer(GlanceModifier.width(4.dp))
        if (ticked) {
            Box(GlanceModifier.size(36.dp).cornerRadius(18.dp).background(GlanceTheme.colors.primary), contentAlignment = Alignment.Center) {
                Text("✓", style = TextStyle(color = GlanceTheme.colors.onPrimary, fontSize = 18.sp, fontWeight = FontWeight.Bold))
            }
        } else IconButton(
            "＋",
            context.getString(R.string.add_amount, fmt(h.d("quickAmount")), h.s("unit") ?: ""),
            actionRunCallback<AddEntryAction>(actionParametersOf(AddEntryAction.ID to id, AddEntryAction.AMOUNT to h.d("quickAmount"))),
            filled = true,
        )
    }
}

/** How far toward the next tier: the bar fills to stretch. */
fun progress(h: JsonObject): Float {
    val top = maxOf(h.d("stretch"), h.d("target"), h.d("minimum"))
    return if (top <= 0) 0f else (h.d("volume") / top).toFloat().coerceIn(0f, 1f)
}

fun amountLine(h: JsonObject): String {
    val unit = h.s("unit")?.let { " $it" } ?: ""
    return "${fmt(h.d("volume"))} / ${fmt(h.d("target"))}$unit ${h.s("period") ?: ""}".trim()
}

fun fmt(v: Double): String = if (v % 1.0 == 0.0) v.toLong().toString() else "%.1f".format(v)

/** ＋ on a habit: log its usual amount, show ✓ briefly. */
class AddEntryAction : ActionCallback {
    companion object {
        val ID = ActionParameters.Key<String>("id")
        val AMOUNT = ActionParameters.Key<Double>("amount")
    }

    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        val id = parameters[ID] ?: return
        if (!Ops.addEntry(context, id, parameters[AMOUNT] ?: 1.0)) return
        val widget = if (androidx.glance.appwidget.GlanceAppWidgetManager(context).getGlanceIds(HabitWidget::class.java).contains(glanceId)) HabitWidget() else HabitsWidget()
        updateAppWidgetState(context, glanceId) { it[WidgetKeys.TICK] = id }
        widget.update(context, glanceId)
        kotlinx.coroutines.delay(1500)
        updateAppWidgetState(context, glanceId) { it.remove(WidgetKeys.TICK) }
        widget.update(context, glanceId)
    }
}

class HabitsWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = HabitsWidget()
    override fun onUpdate(context: Context, appWidgetManager: android.appwidget.AppWidgetManager, appWidgetIds: IntArray) {
        super.onUpdate(context, appWidgetManager, appWidgetIds)
        me.amirali.greenbit.sync.Changes.refreshSoon(context, 0)
    }
}

