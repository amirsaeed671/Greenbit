package me.amirali.greenbit.popups

import android.app.DatePickerDialog
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.TransformedText
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.input.OffsetMapping
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import me.amirali.greenbit.R
import me.amirali.greenbit.Time
import me.amirali.greenbit.core.CoreEngine
import me.amirali.greenbit.mirror.MirrorDb
import me.amirali.greenbit.mirror.Ops
import me.amirali.greenbit.widgets.d
import me.amirali.greenbit.widgets.s
import java.time.LocalDate

/** Quick add (plan §3.6): the app's natural-language parser, live, plus chips for date, project and priority. */
class QuickAddActivity : PopupActivity() {
    companion object { const val EXTRA_DATE = "date" }

    @Composable
    override fun ColumnScope.Content() {
        val context = this@QuickAddActivity
        var text by remember { mutableStateOf("") }
        var date by remember { mutableStateOf(intent.getStringExtra(EXTRA_DATE)) }
        var projectId by remember { mutableStateOf<String?>(null) }
        var priority by remember { mutableStateOf<Int?>(null) }
        var parsed by remember { mutableStateOf<JsonObject?>(null) }
        val state = remember { MirrorDb.get(context).snapshot() }
        val projects = remember { Ops.liveRecords(context, "projects").filter { it.s("archivedAt") == null }.sortedBy { it.d("order") } }
        val focus = remember { FocusRequester() }

        LaunchedEffect(text, date, projectId, priority) {
            delay(120)
            val overrides = JsonObject(buildMap {
                date?.let { put("dueDate", JsonPrimitive(it)) }
                projectId?.let { put("projectId", JsonPrimitive(it)) }
                priority?.let { put("priority", JsonPrimitive(it)) }
            })
            parsed = runCatching { CoreEngine.callObject(context, "quickAdd", text, Time.today(), state, overrides) }.getOrNull()
        }
        LaunchedEffect(Unit) { focus.requestFocus() }

        val save = { if (parsed?.get("task") is JsonObject) saveAndFinish { Ops.addTask(context, parsed!!) } }
        PopupTitle(stringResource(R.string.add_task))
        OutlinedTextField(
            value = text,
            onValueChange = { text = it },
            modifier = Modifier.fillMaxWidth().focusRequester(focus),
            placeholder = { Text(stringResource(R.string.quick_add_hint)) },
            visualTransformation = Highlight(parsed),
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { save() }),
        )
        parsed?.let { p ->
            val bits = listOfNotNull(
                p.s("due")?.takeIf { it.isNotEmpty() },
                p.s("recurrence")?.let { "↻ $it" },
                p.s("projectName")?.let { "# $it" } ?: (p["newProject"] as? JsonObject)?.s("name")?.let { "# $it (new)" },
                p.d("priority").toInt().takeIf { it in 1..3 }?.let { "P$it" },
            )
            if (bits.isNotEmpty()) Text(bits.joinToString("  ·  "), fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if ((p["unsupported"] as? JsonArray).orEmpty().isNotEmpty()) Text(stringResource(R.string.labels_in_app), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            FilterChip(date == Time.today(), { date = if (date == Time.today()) null else Time.today() }, { Text(stringResource(R.string.today)) })
            FilterChip(date == Time.tomorrow(), { date = if (date == Time.tomorrow()) null else Time.tomorrow() }, { Text(stringResource(R.string.tomorrow)) })
            val other = date != null && date != Time.today() && date != Time.tomorrow()
            FilterChip(other, {
                val d = date?.let(LocalDate::parse) ?: LocalDate.now()
                DatePickerDialog(context, { _, y, m, day -> date = LocalDate.of(y, m + 1, day).toString() }, d.year, d.monthValue - 1, d.dayOfMonth).show()
            }, { Text(if (other) date!! else stringResource(R.string.pick_date)) })
            Box {
                var open by remember { mutableStateOf(false) }
                FilterChip(projectId != null, { open = true }, { Text(projects.firstOrNull { it.s("id") == projectId }?.s("name") ?: stringResource(R.string.project)) })
                DropdownMenu(open, { open = false }) {
                    DropdownMenuItem({ Text(stringResource(R.string.inbox)) }, { projectId = null; open = false })
                    projects.forEach { pr -> DropdownMenuItem({ Text(pr.s("name") ?: "") }, { projectId = pr.s("id"); open = false }) }
                }
            }
            Box {
                var open by remember { mutableStateOf(false) }
                FilterChip(priority != null, { open = true }, { Text(priority?.let { "P$it" } ?: stringResource(R.string.priority)) })
                DropdownMenu(open, { open = false }) {
                    (1..4).forEach { n -> DropdownMenuItem({ Text("P$n", color = if (n < 4) priorityColor(n) else Color.Unspecified) }, { priority = n; open = false }) }
                }
            }
        }
        Buttons {
            TextButton(onClick = ::finish) { Text(stringResource(R.string.cancel)) }
            Button(onClick = { save() }, enabled = parsed?.get("task") is JsonObject) { Text(stringResource(R.string.add)) }
        }
    }

    @Composable
    private fun priorityColor(n: Int) = when (n) { 1 -> Color(0xFFD1453B); 2 -> Color(0xFFC66F0A); else -> Color(0xFF2F6FD0) }

}

/** Colours the parts of the text the parser understood (dates, #projects, p1…), like the app. */
private class Highlight(private val parsed: JsonObject?) : VisualTransformation {
    override fun filter(text: AnnotatedString): TransformedText {
        val tokens = (parsed?.get("tokens") as? JsonArray).orEmpty().map { it.jsonObject }
        if (tokens.isEmpty()) return TransformedText(text, OffsetMapping.Identity)
        val out = buildAnnotatedString {
            append(text)
            for (t in tokens) {
                val start = t.d("start").toInt()
                val end = t.d("end").toInt().coerceAtMost(text.length)
                if (start in 0 until end) addStyle(SpanStyle(color = Color(0xFF2A7F52), fontWeight = FontWeight.SemiBold, background = Color(0x222A7F52)), start, end)
            }
        }
        return TransformedText(out, OffsetMapping.Identity)
    }
}
