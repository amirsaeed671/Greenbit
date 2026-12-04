package me.amirali.greenbit.popups

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.Intent
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.glance.appwidget.GlanceAppWidgetManager
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import me.amirali.greenbit.R
import me.amirali.greenbit.mirror.Ops
import me.amirali.greenbit.widgets.Widgets
import me.amirali.greenbit.widgets.d
import me.amirali.greenbit.widgets.s

/**
 * Which tasks a Tasks widget shows. Opened from the widget's title, and as the widget's
 * (optional) configuration screen when it's placed.
 */
class TaskFilterActivity : PopupActivity() {
    companion object { const val EXTRA_FILTER = "filter" }

    override fun onCreate(savedInstanceState: android.os.Bundle?) {
        // As a configuration screen: placing the widget without choosing keeps "Today".
        setResult(Activity.RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId))
        super.onCreate(savedInstanceState)
    }

    @Composable
    override fun ColumnScope.Content() {
        val context = this@TaskFilterActivity
        val current = remember { intent.getStringExtra(EXTRA_FILTER)?.let { runCatching { Json.parseToJsonElement(it).jsonObject }.getOrNull() } ?: Widgets.TODAY }
        val options = remember {
            fun kind(k: String) = JsonObject(mapOf("kind" to JsonPrimitive(k)))
            listOf(
                getString(R.string.today) to kind("today"),
                getString(R.string.upcoming) to kind("upcoming"),
                getString(R.string.overdue) to kind("overdue"),
                getString(R.string.inbox) to kind("inbox"),
            ) + Ops.liveRecords(context, "projects").filter { it.s("archivedAt") == null }.sortedBy { it.d("order") }.map {
                "# ${it.s("name")}" to JsonObject(mapOf("kind" to JsonPrimitive("project"), "id" to JsonPrimitive(it.s("id"))))
            } + (getString(R.string.completed) to kind("completed"))
        }
        PopupTitle(stringResource(R.string.show_in_widget))
        LazyColumn(Modifier.heightIn(max = 420.dp)) {
            items(options) { (label, filter) ->
                val selected = filter == current
                Text(
                    label,
                    Modifier.fillMaxWidth().clickable {
                        saveAndFinish {
                            val id = GlanceAppWidgetManager(context).getGlanceIdBy(appWidgetId)
                            Widgets.setTaskFilter(context, id, filter)
                        }
                    }.padding(vertical = 12.dp, horizontal = 4.dp),
                    color = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onBackground,
                    fontWeight = if (selected) FontWeight.Bold else FontWeight.Normal,
                )
            }
        }
    }
}
