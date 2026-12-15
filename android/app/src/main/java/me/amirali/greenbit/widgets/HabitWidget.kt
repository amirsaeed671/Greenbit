package me.amirali.greenbit.widgets

import android.content.Context
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.datastore.preferences.core.Preferences
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.GlanceTheme
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalContext
import androidx.glance.LocalGlanceId
import androidx.glance.action.actionParametersOf
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.provideContent
import androidx.glance.currentState
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.Text
import androidx.glance.text.TextAlign
import androidx.glance.text.TextStyle
import kotlinx.serialization.json.JsonObject
import me.amirali.greenbit.R
import me.amirali.greenbit.popups.HabitEntryActivity
import me.amirali.greenbit.popups.WidgetConfigActivity

/** One habit (plan §3.5): a progress ring around its plant, today's amount, streak and ＋. */
class HabitWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        provideContent { GlanceTheme(colors = Palette.glance) { Content() } }
    }

    @Composable
    private fun Content() {
        val context = LocalContext.current
        val appWidgetId = GlanceAppWidgetManager(context).getAppWidgetId(LocalGlanceId.current)
        val prefs = currentState<Preferences>()
        val model = prefs.json(WidgetKeys.MODEL)
        val h = model?.get("habit") as? JsonObject
        val ticked = prefs[WidgetKeys.TICK] != null
        val choose = actionStartActivity(popup(context, WidgetConfigActivity::class.java, appWidgetId))
        WidgetFrame {
            when {
                model?.b("off") == true -> ModuleOff(context, context.getString(R.string.module_habits))
                prefs[WidgetKeys.HABIT] == null -> Message(context.getString(R.string.choose_habit), choose)
                model == null -> Message(context.getString(R.string.loading))
                h == null -> Message(context.getString(R.string.habit_gone), choose)
                else -> Column(GlanceModifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(h.s("name") ?: "", style = heading, maxLines = 1)
                    val id = h.s("id")!!
                    Box(GlanceModifier.size(84.dp).clickable(actionStartActivity(openApp(context, "/habits/$id"))), contentAlignment = Alignment.Center) {
                        Image(ImageProvider(ring(context, h)), contentDescription = amountLine(h), modifier = GlanceModifier.size(84.dp))
                        val plant = h["plant"] as? JsonObject
                        Text(if (ticked) "✓" else plantSymbol(plant?.s("stage") ?: "", plant?.b("wilting") == true), style = TextStyle(fontSize = 30.sp, textAlign = TextAlign.Center, color = GlanceTheme.colors.primary))
                    }
                    Text(amountLine(h), style = muted, maxLines = 1)
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        val streak = h.d("streak").toInt()
                        if (streak > 0) Text("🔥$streak  ", style = muted)
                        IconButton("⋯", context.getString(R.string.log_amount), actionStartActivity(popup(context, HabitEntryActivity::class.java, appWidgetId).putExtra(HabitEntryActivity.EXTRA_ID, id)))
                        Spacer(GlanceModifier.width(6.dp))
                        IconButton("＋", context.getString(R.string.add_amount, fmt(h.d("quickAmount")), h.s("unit") ?: ""), actionRunCallback<AddEntryAction>(actionParametersOf(AddEntryAction.ID to id, AddEntryAction.AMOUNT to h.d("quickAmount"))), filled = true)
                    }
                }
            }
        }
    }

    /** The ring: a track, plus an arc per tier reached so far, like the app's habit card. */
    private fun ring(context: Context, h: JsonObject): Bitmap {
        val px = 168
        val night = (context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        val scheme = if (night) Palette.dark else Palette.light
        val bmp = Bitmap.createBitmap(px, px, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        val stroke = 14f
        val r = RectF(stroke, stroke, px - stroke, px - stroke)
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = stroke; strokeCap = Paint.Cap.ROUND }
        p.color = scheme.surfaceVariant.toArgb()
        c.drawArc(r, 0f, 360f, false, p)
        val sweep = 360f * progress(h)
        if (sweep > 0) {
            p.color = tierColor(h.s("tier").takeUnless { it.isNullOrEmpty() } ?: "minimum", night)
            c.drawArc(r, -90f, sweep, false, p)
        }
        return bmp
    }

    private fun tierColor(t: String, night: Boolean): Int = when (t) {
        "target" -> if (night) 0xFFC75683 else 0xFFD9668E
        "stretch" -> 0xFFE2A41F
        else -> if (night) 0xFF3F9A5A else 0xFF56AD6A
    }.toInt()
}

class HabitWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = HabitWidget()
    override fun onUpdate(context: Context, appWidgetManager: android.appwidget.AppWidgetManager, appWidgetIds: IntArray) {
        super.onUpdate(context, appWidgetManager, appWidgetIds)
        me.amirali.greenbit.sync.Changes.refreshSoon(context, 0)
    }
}
