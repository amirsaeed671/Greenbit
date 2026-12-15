package me.amirali.greenbit.widgets

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.text.format.DateUtils
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.GlanceTheme
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.layout.Spacer
import androidx.glance.layout.height
import androidx.glance.layout.width
import androidx.glance.action.Action
import androidx.glance.action.ActionParameters
import androidx.glance.action.clickable
import androidx.glance.appwidget.CircularProgressIndicator
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.appWidgetBackground
import androidx.glance.appwidget.cornerRadius
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.semantics.contentDescription
import androidx.glance.semantics.semantics
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import me.amirali.greenbit.MainActivity
import me.amirali.greenbit.R
import me.amirali.greenbit.sync.SyncScheduler

/** Keys in each widget's Glance state (its cache of what to show). */
object WidgetKeys {
    val MODEL = stringPreferencesKey("model")
    val SYNC = stringPreferencesKey("sync")
    val FILTER = stringPreferencesKey("filter")
    val HABIT = stringPreferencesKey("habit")
    val TICK = stringPreferencesKey("tick")
}

fun Preferences.json(key: Preferences.Key<String>): JsonObject? = this[key]?.let { runCatching { Json.parseToJsonElement(it).jsonObject }.getOrNull() }
fun JsonObject.s(k: String): String? = (this[k] as? kotlinx.serialization.json.JsonPrimitive)?.contentOrNull
fun JsonObject.b(k: String): Boolean = (this[k] as? kotlinx.serialization.json.JsonPrimitive)?.booleanOrNull == true
fun JsonObject.d(k: String): Double = (this[k] as? kotlinx.serialization.json.JsonPrimitive)?.contentOrNull?.toDoubleOrNull() ?: 0.0

/** Sync state shown on every widget: "Synced 2 min ago", a spinner while syncing, or "Sync is off". */
data class SyncLine(val on: Boolean, val running: Boolean, val last: Long?, val error: String?) {
    fun text(context: Context): String = when {
        !on -> context.getString(R.string.sync_off)
        running -> context.getString(R.string.syncing)
        error != null -> context.getString(R.string.sync_problem_detail, error.trimEnd('.'))
        last != null -> context.getString(R.string.synced_ago, DateUtils.getRelativeTimeSpanString(last, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS).toString().lowercase())
        else -> context.getString(R.string.not_synced_yet)
    }

    companion object {
        /** A sync shows as running for at most this long, even if it never reported back (process killed). */
        const val RUNNING_MAX_MS = 120_000L

        fun from(o: JsonObject?): SyncLine {
            val since = (o?.get("since") as? kotlinx.serialization.json.JsonPrimitive)?.longOrNull
            // Checked when the widget is drawn, not when the line was stored, so a stuck spinner clears itself.
            val running = since != null && System.currentTimeMillis() - since in 0 until RUNNING_MAX_MS
            return SyncLine(o?.b("on") == true, running, (o?.get("last") as? kotlinx.serialization.json.JsonPrimitive)?.longOrNull, o?.s("error"))
        }
    }
}

/** ⟳: sync with the relay now (or, with sync off, just refresh from the mirror). */
class SyncNowAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) = SyncScheduler.now(context)
}

fun openApp(context: Context, path: String = "/"): Intent =
    if (path == "/") Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    else Intent(Intent.ACTION_VIEW, Uri.parse("greenbit:/$path"), context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)

val muted @Composable get() = TextStyle(color = GlanceTheme.colors.onSurfaceVariant, fontSize = 12.sp)
val body @Composable get() = TextStyle(color = GlanceTheme.colors.onSurface, fontSize = 14.sp)
val heading @Composable get() = TextStyle(color = GlanceTheme.colors.onSurface, fontSize = 15.sp, fontWeight = FontWeight.Bold)

/** The widget's card. */
@Composable
fun WidgetFrame(content: @Composable () -> Unit) {
    Column(
        GlanceModifier.fillMaxSize().appWidgetBackground().cornerRadius(20.dp).background(GlanceTheme.colors.background).padding(horizontal = 12.dp, vertical = 10.dp),
    ) { content() }
}

/** A round icon button drawn with text, so it follows the theme without drawables. */
@Composable
fun IconButton(symbol: String, description: String, onClick: Action, filled: Boolean = false) {
    Box(
        GlanceModifier.size(36.dp).cornerRadius(18.dp).background(if (filled) GlanceTheme.colors.primary else GlanceTheme.colors.surfaceVariant).clickable(onClick).semantics { contentDescription = description },
        contentAlignment = Alignment.Center,
    ) {
        Text(symbol, style = TextStyle(color = if (filled) GlanceTheme.colors.onPrimary else GlanceTheme.colors.onSurface, fontSize = 18.sp, fontWeight = FontWeight.Bold))
    }
}

@Composable
fun SyncButton(context: Context, sync: SyncLine) {
    if (sync.running) Box(GlanceModifier.size(36.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator(GlanceModifier.size(20.dp), color = GlanceTheme.colors.primary) }
    else IconButton("⟳", context.getString(R.string.sync_now), actionRunCallback<SyncNowAction>())
}

/** The app's logo; tapping it opens Greenbit. */
@Composable
fun AppLogo(context: Context) {
    Image(
        ImageProvider(R.drawable.widget_logo),
        context.getString(R.string.open_app),
        GlanceModifier.size(28.dp).clickable(actionStartActivity(openApp(context))),
    )
}

/** Logo, title (with the sync line under it) and the widget's buttons. */
@Composable
fun Header(title: @Composable () -> Unit, actions: @Composable () -> Unit, sync: SyncLine, context: Context) {
    Row(GlanceModifier.fillMaxWidth().padding(bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        AppLogo(context)
        Spacer(GlanceModifier.width(10.dp))
        Column(GlanceModifier.defaultWeight()) {
            title()
            Text(sync.text(context), style = muted, maxLines = 1)
        }
        actions()
    }
}

/** A hairline between rows. */
@Composable
fun Divider() {
    Box(GlanceModifier.fillMaxWidth().height(1.dp).background(GlanceTheme.colors.outline)) {}
}

@Composable
fun Message(text: String, onClick: Action? = null) {
    Box(GlanceModifier.fillMaxWidth().padding(vertical = 16.dp).let { if (onClick != null) it.clickable(onClick) else it }, contentAlignment = Alignment.Center) {
        Text(text, style = muted)
    }
}
