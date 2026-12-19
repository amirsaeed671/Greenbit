package me.amirali.greenbit.popups

import android.app.DatePickerDialog
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.AssistChip
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import me.amirali.greenbit.R
import me.amirali.greenbit.Time
import me.amirali.greenbit.mirror.MirrorDb
import me.amirali.greenbit.mirror.Ops
import me.amirali.greenbit.widgets.s
import java.time.LocalDate

/** A task from the widget (plan §3.6): rename, complete, reschedule or delete. */
class TaskActivity : PopupActivity() {
    companion object { const val EXTRA_ID = "id" }

    @Composable
    override fun ColumnScope.Content() {
        val context = this@TaskActivity
        val id = intent.getStringExtra(EXTRA_ID)
        val task = remember { id?.let { MirrorDb.get(context).get("tasks", it) }?.takeIf { it.s("deletedAt") == null } }
        if (id == null || task == null) {
            PopupTitle(stringResource(R.string.task_gone))
            Buttons { TextButton(onClick = ::finish) { Text(stringResource(R.string.close)) } }
            return
        }
        var title by remember { mutableStateOf(task.s("title") ?: "") }
        val done = task.s("completedAt") != null
        fun save(extra: Map<String, kotlinx.serialization.json.JsonElement?> = emptyMap()) = saveAndFinish {
            val change = buildMap { if (title.isNotBlank() && title != task.s("title")) put("title", JsonPrimitive(title.trim())); putAll(extra) }
            if (change.isNotEmpty()) Ops.updateTask(context, id, change)
        }
        fun due(d: String?) = save(mapOf("dueDate" to (d?.let(::JsonPrimitive) ?: JsonNull), "dueTime" to if (d == null) JsonNull else (task["dueTime"] ?: JsonNull)))

        PopupTitle(stringResource(R.string.task))
        OutlinedTextField(title, { title = it }, Modifier.fillMaxWidth(), maxLines = 4)
        val meta = listOfNotNull(task.s("dueDate")?.let { d -> task.s("dueTime")?.let { "$d $it" } ?: d }, task.s("recurrence")?.let { "↻" }).joinToString("  ")
        if (meta.isNotEmpty()) Text(meta, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            AssistChip({ due(Time.today()) }, { Text(stringResource(R.string.today)) })
            AssistChip({ due(Time.tomorrow()) }, { Text(stringResource(R.string.tomorrow)) })
            AssistChip({
                val d = task.s("dueDate")?.let(LocalDate::parse) ?: LocalDate.now()
                DatePickerDialog(context, { _, y, m, day -> due(LocalDate.of(y, m + 1, day).toString()) }, d.year, d.monthValue - 1, d.dayOfMonth).show()
            }, { Text(stringResource(R.string.pick_date)) })
            if (task.s("dueDate") != null) AssistChip({ due(null) }, { Text(stringResource(R.string.no_date)) })
        }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { saveAndFinish { Ops.deleteTask(context, id) } }) {
                Icon(painterResource(R.drawable.ic_delete), stringResource(R.string.delete), tint = MaterialTheme.colorScheme.error)
            }
            Spacer(Modifier.weight(1f))
            FilledTonalIconButton(onClick = { save() }, Modifier.size(48.dp)) {
                Icon(painterResource(R.drawable.ic_save), stringResource(R.string.save))
            }
            Spacer(Modifier.width(12.dp))
            FilledIconButton(onClick = { saveAndFinish { if (title != task.s("title")) Ops.updateTask(context, id, mapOf("title" to JsonPrimitive(title.trim()))); if (done) Ops.reopenTask(context, id) else Ops.completeTask(context, id) } }, Modifier.size(56.dp)) {
                Icon(painterResource(if (done) R.drawable.ic_undo else R.drawable.ic_done_all), stringResource(if (done) R.string.reopen else R.string.complete), Modifier.size(28.dp))
            }
        }
    }

}
