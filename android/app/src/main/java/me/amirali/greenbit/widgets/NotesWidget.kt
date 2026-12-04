package me.amirali.greenbit.widgets

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.dp
import androidx.datastore.preferences.core.Preferences
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.GlanceTheme
import androidx.glance.LocalContext
import androidx.glance.LocalGlanceId
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.lazy.LazyColumn
import androidx.glance.appwidget.lazy.items
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.currentState
import androidx.glance.layout.Column
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.width
import androidx.glance.text.Text
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.jsonObject
import me.amirali.greenbit.R
import me.amirali.greenbit.popups.QuickNoteActivity

/** Notes widget (plan §3.5): pinned first, then recent; tap opens the note in the app. */
class NotesWidget : GlanceAppWidget() {
    override suspend fun provideGlance(context: Context, id: GlanceId) {
        provideContent { GlanceTheme(colors = Palette.glance) { Content() } }
    }

    @Composable
    private fun Content() {
        val context = LocalContext.current
        val appWidgetId = GlanceAppWidgetManager(context).getAppWidgetId(LocalGlanceId.current)
        val prefs = currentState<Preferences>()
        val model = prefs.json(WidgetKeys.MODEL)
        val sync = SyncLine.from(prefs.json(WidgetKeys.SYNC))
        WidgetFrame {
            Header(
                title = { Text(context.getString(R.string.notes), style = heading, maxLines = 1, modifier = GlanceModifier.clickable(actionStartActivity(openApp(context, "/notes")))) },
                actions = {
                    SyncButton(context, sync)
                    Spacer(GlanceModifier.width(6.dp))
                    IconButton("＋", context.getString(R.string.add_note), actionStartActivity(popup(context, QuickNoteActivity::class.java, appWidgetId)), filled = true)
                },
                sync = sync,
                context = context,
            )
            val notes = (model?.get("notes") as? JsonArray).orEmpty().map { it.jsonObject }
            when {
                model == null -> Message(context.getString(R.string.loading))
                model.b("empty") -> Message(context.getString(R.string.open_app_first), actionStartActivity(openApp(context)))
                notes.isEmpty() -> Message(context.getString(R.string.no_notes))
                else -> LazyColumn(GlanceModifier.fillMaxWidth()) {
                    items(notes, itemId = { (it.s("id") ?: "").hashCode().toLong() }) { n ->
                        Column(GlanceModifier.fillMaxWidth().padding(bottom = 6.dp)) {
                            Column(
                                GlanceModifier.fillMaxWidth().cornerRadius(12.dp).background(GlanceTheme.colors.surface).padding(horizontal = 10.dp, vertical = 8.dp)
                                    .clickable(actionStartActivity(openApp(context, "/notes/${n.s("id")}"))),
                            ) {
                                Text((if (n.b("pinned")) "📌 " else "") + (n.s("title")?.ifEmpty { null } ?: context.getString(R.string.untitled)), style = heading, maxLines = 1)
                                n.s("preview")?.takeIf { it.isNotBlank() }?.let {
                                    Spacer(GlanceModifier.height(2.dp))
                                    Text(it, style = muted, maxLines = 2)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

class NotesWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = NotesWidget()
    override fun onUpdate(context: Context, appWidgetManager: android.appwidget.AppWidgetManager, appWidgetIds: IntArray) {
        super.onUpdate(context, appWidgetManager, appWidgetIds)
        me.amirali.greenbit.sync.Changes.refreshSoon(context, 0)
    }
}
