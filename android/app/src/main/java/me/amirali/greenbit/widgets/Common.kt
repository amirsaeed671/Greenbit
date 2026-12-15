package me.amirali.greenbit.widgets

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.glance.GlanceModifier
import androidx.glance.GlanceTheme
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.layout.Spacer
import androidx.glance.layout.height
import androidx.glance.layout.width
import androidx.glance.action.Action
import androidx.glance.action.clickable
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
import me.amirali.greenbit.MainActivity
import me.amirali.greenbit.R

/** Keys in each widget's Glance state (its cache of what to show). */
object WidgetKeys {
    val MODEL = stringPreferencesKey("model")
    val FILTER = stringPreferencesKey("filter")
    val HABIT = stringPreferencesKey("habit")
    val TICK = stringPreferencesKey("tick")
}

fun Preferences.json(key: Preferences.Key<String>): JsonObject? = this[key]?.let { runCatching { Json.parseToJsonElement(it).jsonObject }.getOrNull() }
fun JsonObject.s(k: String): String? = (this[k] as? kotlinx.serialization.json.JsonPrimitive)?.contentOrNull
fun JsonObject.b(k: String): Boolean = (this[k] as? kotlinx.serialization.json.JsonPrimitive)?.booleanOrNull == true
fun JsonObject.d(k: String): Double = (this[k] as? kotlinx.serialization.json.JsonPrimitive)?.contentOrNull?.toDoubleOrNull() ?: 0.0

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

/** The app's logo; tapping it opens Greenbit. */
@Composable
fun AppLogo(context: Context) {
    Image(
        ImageProvider(R.drawable.widget_logo),
        context.getString(R.string.open_app),
        GlanceModifier.size(28.dp).clickable(actionStartActivity(openApp(context))),
    )
}

/** Logo, title and the widget's buttons. Sync runs in the background and isn't shown. */
@Composable
fun Header(title: @Composable () -> Unit, actions: @Composable () -> Unit, context: Context) {
    Row(GlanceModifier.fillMaxWidth().padding(bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        AppLogo(context)
        Spacer(GlanceModifier.width(10.dp))
        Box(GlanceModifier.defaultWeight()) { title() }
        actions()
    }
}

/** A hairline between rows. */
@Composable
fun Divider() {
    Box(GlanceModifier.fillMaxWidth().height(1.dp).background(GlanceTheme.colors.outline)) {}
}

/** Shown by a widget whose part of the app is turned off in Settings → Features; tapping opens that card. */
@Composable
fun ModuleOff(context: Context, name: String) {
    Message(context.getString(R.string.module_off, name), androidx.glance.appwidget.action.actionStartActivity(openApp(context, "/settings#features")))
}

@Composable
fun Message(text: String, onClick: Action? = null) {
    Box(GlanceModifier.fillMaxWidth().padding(vertical = 16.dp).let { if (onClick != null) it.clickable(onClick) else it }, contentAlignment = Alignment.Center) {
        Text(text, style = muted)
    }
}
