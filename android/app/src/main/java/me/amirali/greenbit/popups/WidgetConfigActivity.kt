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
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch
import me.amirali.greenbit.R
import me.amirali.greenbit.mirror.Ops
import me.amirali.greenbit.widgets.Widgets
import me.amirali.greenbit.widgets.d
import me.amirali.greenbit.widgets.s

/** Choose the habit a single-habit widget shows (required when it's placed; tap to change later). */
class WidgetConfigActivity : PopupActivity() {
    override fun onCreate(savedInstanceState: android.os.Bundle?) {
        setResult(Activity.RESULT_CANCELED, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId))
        super.onCreate(savedInstanceState)
    }

    @Composable
    override fun ColumnScope.Content() {
        val context = this@WidgetConfigActivity
        val habits = remember { Ops.liveRecords(context, "habits").filter { it.s("archivedAt") == null }.sortedBy { it.d("order") } }
        PopupTitle(stringResource(R.string.choose_habit))
        if (habits.isEmpty()) Text(stringResource(R.string.no_habits), color = MaterialTheme.colorScheme.onSurfaceVariant)
        LazyColumn(Modifier.heightIn(max = 420.dp)) {
            items(habits) { h ->
                Text(h.s("name") ?: "", Modifier.fillMaxWidth().clickable { choose(h.s("id")!!) }.padding(vertical = 12.dp, horizontal = 4.dp), color = MaterialTheme.colorScheme.onBackground)
            }
        }
        TextButton(onClick = ::finish) { Text(stringResource(R.string.cancel)) }
    }

    private fun choose(habitId: String) {
        lifecycleScope.launch {
            val id = GlanceAppWidgetManager(this@WidgetConfigActivity).getGlanceIdBy(appWidgetId)
            Widgets.setHabit(this@WidgetConfigActivity, id, habitId)
            setResult(Activity.RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, appWidgetId))
            finish()
        }
    }
}
