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
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.ContentScale
import androidx.glance.layout.Row
import androidx.glance.layout.RowScope
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextAlign
import androidx.glance.text.TextStyle
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import me.amirali.greenbit.R

/** Task goals (the app's Goals page in brief): today's ring, this week's bar, and both streaks. */
class GoalsWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        provideContent { GlanceTheme(colors = Palette.glance) { Content() } }
    }

    @Composable
    private fun Content() {
        val context = LocalContext.current
        val model = currentState<Preferences>().json(WidgetKeys.MODEL)
        val open = actionStartActivity(openApp(context, "/goals"))
        WidgetFrame {
            Header(
                title = { Text(context.getString(R.string.goals), style = heading, maxLines = 1, modifier = GlanceModifier.clickable(open)) },
                actions = {},
                context = context,
            )
            when {
                model == null -> Message(context.getString(R.string.loading))
                model.b("off") -> ModuleOff(context, context.getString(R.string.module_tasks))
                model.b("empty") -> Message(context.getString(R.string.open_app_first), actionStartActivity(openApp(context)))
                (model["goals"] as? JsonObject)?.b("enabled") == false -> Message(context.getString(R.string.goals_off), open)
                else -> Body(context, model, open)
            }
        }
    }

    @Composable
    private fun Body(context: Context, m: JsonObject, open: Action) {
        val today = m["today"]?.jsonObject ?: return
        val week = m["week"]?.jsonObject ?: return
        val done = today.d("done").toInt()
        val goal = today.d("goal").toInt().coerceAtLeast(1)
        val wDone = week.d("done").toInt()
        val wGoal = week.d("goal").toInt().coerceAtLeast(1)
        Column(GlanceModifier.fillMaxWidth().clickable(open)) {
            Row(GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Box(GlanceModifier.size(72.dp), contentAlignment = Alignment.Center) {
                    Image(
                        ImageProvider(ring(context, done.toFloat() / goal, today.b("met"))),
                        contentDescription = context.getString(R.string.goal_ring_description, done, goal),
                        modifier = GlanceModifier.size(72.dp),
                    )
                    Text("$done/$goal", style = TextStyle(color = GlanceTheme.colors.onSurface, fontSize = 16.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center))
                }
                Spacer(GlanceModifier.width(12.dp))
                Column(GlanceModifier.defaultWeight()) {
                    val status = when {
                        m.b("vacation") -> context.getString(R.string.goal_vacation)
                        today.b("met") -> context.getString(R.string.goal_met_today)
                        today.b("rest") -> context.getString(R.string.goal_day_off)
                        else -> context.getString(R.string.goal_to_go, goal - done)
                    }
                    Text(context.getString(R.string.goal_today), style = muted, maxLines = 1)
                    Text(status, style = TextStyle(color = if (today.b("met")) Palette.today else GlanceTheme.colors.onSurface, fontSize = 14.sp, fontWeight = FontWeight.Bold), maxLines = 2)
                    Spacer(GlanceModifier.height(6.dp))
                    Text(context.getString(R.string.goal_this_week, wDone, wGoal), style = muted, maxLines = 1)
                    Spacer(GlanceModifier.height(3.dp))
                    Image(
                        ImageProvider(bar(context, wDone.toFloat() / wGoal, week.b("met"))),
                        contentDescription = null,
                        modifier = GlanceModifier.fillMaxWidth().height(8.dp),
                        contentScale = ContentScale.FillBounds,
                    )
                }
            }
            Spacer(GlanceModifier.height(10.dp))
            Row(GlanceModifier.fillMaxWidth()) {
                Tile(context.getString(R.string.daily_streak), "🔥 " + context.resources.getQuantityString(R.plurals.days, m.d("dailyStreak").toInt(), m.d("dailyStreak").toInt()))
                Spacer(GlanceModifier.width(6.dp))
                Tile(context.getString(R.string.weekly_streak), "🏆 " + context.resources.getQuantityString(R.plurals.weeks, m.d("weeklyStreak").toInt(), m.d("weeklyStreak").toInt()))
            }
            val days = (m["days"] as? JsonArray).orEmpty().map { it.jsonObject }
            if (days.isNotEmpty()) {
                Spacer(GlanceModifier.height(8.dp))
                Image(
                    ImageProvider(dayBars(context, days.map { it.d("count").toInt() }, days.map { it.b("met") }, days.map { it.b("rest") }, goal)),
                    contentDescription = context.getString(R.string.goal_days_description, days.count { it.b("met") }),
                    modifier = GlanceModifier.fillMaxWidth().height(28.dp),
                    contentScale = ContentScale.FillBounds,
                )
            }
        }
    }

    @Composable
    private fun RowScope.Tile(label: String, value: String) {
        Column(GlanceModifier.defaultWeight().cornerRadius(12.dp).background(GlanceTheme.colors.surface).padding(horizontal = 8.dp, vertical = 6.dp)) {
            Text(label, style = TextStyle(color = GlanceTheme.colors.onSurfaceVariant, fontSize = 11.sp), maxLines = 1)
            Text(value, style = TextStyle(color = GlanceTheme.colors.onSurface, fontSize = 16.sp, fontWeight = FontWeight.Bold), maxLines = 1)
        }
    }

    private fun night(context: Context) = (context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    private fun track(context: Context) = (if (night(context)) Palette.dark else Palette.light).surfaceVariant.toArgb()
    private fun fill(context: Context, met: Boolean): Int = when {
        met -> 0xFFE2A41F.toInt()
        night(context) -> 0xFF5CC283.toInt()
        else -> 0xFF2A7F52.toInt()
    }

    private fun ring(context: Context, progress: Float, met: Boolean): Bitmap {
        val px = 168
        val bmp = createBitmap(px, px)
        val c = Canvas(bmp)
        val stroke = 16f
        val r = RectF(stroke, stroke, px - stroke, px - stroke)
        val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = stroke; strokeCap = Paint.Cap.ROUND }
        p.color = track(context)
        c.drawArc(r, 0f, 360f, false, p)
        val sweep = 360f * progress.coerceIn(0f, 1f)
        if (sweep > 0) {
            p.color = fill(context, met)
            c.drawArc(r, -90f, sweep, false, p)
        }
        return bmp
    }

    private fun bar(context: Context, progress: Float, met: Boolean): Bitmap {
        val w = 400f
        val h = 16f
        val bmp = createBitmap(w.toInt(), h.toInt())
        val c = Canvas(bmp)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        p.color = track(context)
        c.drawRoundRect(RectF(0f, 0f, w, h), h / 2, h / 2, p)
        val f = progress.coerceIn(0f, 1f)
        if (f > 0) {
            p.color = fill(context, met)
            c.drawRoundRect(RectF(0f, 0f, (w * f).coerceAtLeast(h), h), h / 2, h / 2, p)
        }
        return bmp
    }

    /** The last 7 days, oldest left: a bar per day against the daily goal; rest days are faint. */
    private fun dayBars(context: Context, counts: List<Int>, met: List<Boolean>, rest: List<Boolean>, goal: Int): Bitmap {
        val cell = 40f
        val gap = 12f
        val h = 56f
        val n = counts.size
        val bmp = createBitmap((n * cell + (n - 1) * gap).toInt(), h.toInt())
        val c = Canvas(bmp)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        counts.forEachIndexed { i, count ->
            val x = i * (cell + gap)
            p.color = track(context)
            if (rest[i]) p.alpha = 0x66
            c.drawRoundRect(RectF(x, 0f, x + cell, h), 6f, 6f, p)
            val f = (count.toFloat() / goal).coerceIn(0f, 1f)
            if (f > 0) {
                p.color = fill(context, met[i])
                c.drawRoundRect(RectF(x, h - h * f, x + cell, h), 6f, 6f, p)
            }
        }
        return bmp
    }
}

class GoalsWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = GoalsWidget()
    override fun onUpdate(context: Context, appWidgetManager: android.appwidget.AppWidgetManager, appWidgetIds: IntArray) {
        super.onUpdate(context, appWidgetManager, appWidgetIds)
        me.amirali.greenbit.sync.Changes.refreshSoon(context, 0)
    }
}
