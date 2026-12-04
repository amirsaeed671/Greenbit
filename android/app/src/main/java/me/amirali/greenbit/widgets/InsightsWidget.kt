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
import androidx.core.graphics.createBitmap
import androidx.datastore.preferences.core.Preferences
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.GlanceTheme
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalContext
import androidx.glance.action.Action
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.currentState
import androidx.glance.layout.Column
import androidx.glance.layout.ContentScale
import androidx.glance.layout.Row
import androidx.glance.layout.RowScope
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import me.amirali.greenbit.R
import kotlin.math.roundToInt

/** Insights (the app's Insights page in brief): completion rate and its trend, best streak, tasks done, last 4 weeks. */
class InsightsWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        provideContent { GlanceTheme(colors = Palette.glance) { Content() } }
    }

    @Composable
    private fun Content() {
        val context = LocalContext.current
        val prefs = currentState<Preferences>()
        val model = prefs.json(WidgetKeys.MODEL)
        val sync = SyncLine.from(prefs.json(WidgetKeys.SYNC))
        val open = actionStartActivity(openApp(context, "/habits/insights"))
        WidgetFrame {
            Header(
                title = { Text(context.getString(R.string.insights), style = heading, maxLines = 1, modifier = GlanceModifier.clickable(open)) },
                actions = { SyncButton(context, sync) },
                sync = sync,
                context = context,
            )
            when {
                model == null -> Message(context.getString(R.string.loading))
                model.b("empty") -> Message(context.getString(R.string.open_app_first), actionStartActivity(openApp(context)))
                else -> Body(context, model, open)
            }
        }
    }

    @Composable
    private fun Body(context: Context, m: JsonObject, open: Action) {
        val habits = m.d("habits").toInt()
        Column(GlanceModifier.fillMaxWidth().clickable(open)) {
            Row(GlanceModifier.fillMaxWidth()) {
                if (habits > 0) {
                    val rate = (m["rate"] as? JsonPrimitive)?.takeUnless { it is JsonNull }?.content?.toDoubleOrNull()
                    val change = (m["rateChange"] as? JsonPrimitive)?.takeUnless { it is JsonNull }?.content?.toDoubleOrNull()?.toInt()
                    val points: Int = change ?: 0
                    Tile(
                        context.getString(R.string.completion),
                        rate?.let { "${(it * 100).roundToInt()}%" } ?: "—",
                        when {
                            change == null || rate == null -> context.getString(R.string.periods_met, m.d("met").toInt(), m.d("decided").toInt())
                            change > 0 -> context.getString(R.string.points_up, points)
                            change < 0 -> context.getString(R.string.points_down, -points)
                            else -> context.getString(R.string.points_same)
                        },
                        when { change == null -> null; change > 0 -> Palette.today; change < 0 -> Palette.overdue; else -> null },
                    )
                    Spacer(GlanceModifier.width(6.dp))
                    val best = m["best"] as? JsonObject
                    Tile(
                        context.getString(R.string.best_streak),
                        best?.let { "🔥 " + streakText(context, it.d("streak").toInt(), it.s("frequency")) } ?: "—",
                        best?.s("name") ?: context.getString(R.string.no_streak),
                    )
                    Spacer(GlanceModifier.width(6.dp))
                }
                Tile(context.getString(R.string.tasks_done), "✓ ${m.d("tasksDone").toInt()}", context.getString(R.string.last_7_days))
            }
            if (habits > 0) {
                Spacer(GlanceModifier.height(10.dp))
                val heat = (m["heat"] as? JsonArray).orEmpty().map { (it.jsonObject["level"] as? JsonPrimitive)?.content?.toIntOrNull() }
                Image(
                    ImageProvider(heatStrip(context, heat)),
                    contentDescription = context.getString(R.string.heat_description, heat.count { (it ?: 0) > 0 }, heat.size),
                    modifier = GlanceModifier.fillMaxWidth().height(14.dp),
                    contentScale = ContentScale.FillBounds,
                )
                Row(GlanceModifier.fillMaxWidth().padding(top = 3.dp)) {
                    Text(context.getString(R.string.four_weeks_ago), style = TextStyle(color = GlanceTheme.colors.onSurfaceVariant, fontSize = 10.sp), modifier = GlanceModifier.defaultWeight())
                    Text(context.getString(R.string.today), style = TextStyle(color = GlanceTheme.colors.onSurfaceVariant, fontSize = 10.sp))
                }
                Text(
                    context.getString(R.string.insights_footer, m.d("activeDays").toInt(), m.d("totalDays").toInt(), fmt(m.d("sunlight"))),
                    style = muted, maxLines = 1, modifier = GlanceModifier.padding(top = 4.dp),
                )
            } else {
                Spacer(GlanceModifier.height(8.dp))
                Text(context.getString(R.string.insights_no_habits), style = muted, maxLines = 2)
            }
        }
    }

    @Composable
    private fun RowScope.Tile(label: String, value: String, sub: String, subColor: ColorProvider? = null) {
        Column(GlanceModifier.defaultWeight().cornerRadius(12.dp).background(GlanceTheme.colors.surface).padding(horizontal = 8.dp, vertical = 6.dp)) {
            Text(label, style = TextStyle(color = GlanceTheme.colors.onSurfaceVariant, fontSize = 11.sp), maxLines = 1)
            Text(value, style = TextStyle(color = GlanceTheme.colors.onSurface, fontSize = 18.sp, fontWeight = FontWeight.Bold), maxLines = 1)
            Text(sub, style = TextStyle(color = subColor ?: GlanceTheme.colors.onSurfaceVariant, fontSize = 11.sp), maxLines = 1)
        }
    }

    private fun streakText(context: Context, n: Int, frequency: String?): String = context.resources.getQuantityString(
        when (frequency) { "weekly" -> R.plurals.weeks; "monthly" -> R.plurals.months; else -> R.plurals.days }, n, n,
    )

    /** One cell per day, oldest left: the app's heatmap ramp (share of habits tended). */
    private fun heatStrip(context: Context, levels: List<Int?>): Bitmap {
        val night = (context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        val scheme = if (night) Palette.dark else Palette.light
        val cell = 24f
        val gap = 6f
        val n = levels.size.coerceAtLeast(1)
        val bmp = createBitmap((n * cell + (n - 1) * gap).toInt(), cell.toInt())
        val c = Canvas(bmp)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        val green = if (night) 0x5CC283 else 0x2A7F52
        levels.forEachIndexed { i, level ->
            p.color = when (level) {
                null -> 0x00000000
                0 -> scheme.surfaceVariant.toArgb()
                else -> (listOf(0x55, 0x88, 0xBB, 0xFF)[(level - 1).coerceIn(0, 3)] shl 24) or green
            }
            val x = i * (cell + gap)
            c.drawRoundRect(RectF(x, 0f, x + cell, cell), 6f, 6f, p)
        }
        return bmp
    }
}

class InsightsWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = InsightsWidget()
    override fun onUpdate(context: Context, appWidgetManager: android.appwidget.AppWidgetManager, appWidgetIds: IntArray) {
        super.onUpdate(context, appWidgetManager, appWidgetIds)
        me.amirali.greenbit.sync.Changes.refreshSoon(context, 0)
    }
}
