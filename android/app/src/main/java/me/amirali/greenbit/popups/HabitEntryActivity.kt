package me.amirali.greenbit.popups

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import me.amirali.greenbit.R
import me.amirali.greenbit.Time
import me.amirali.greenbit.core.CoreEngine
import me.amirali.greenbit.mirror.MirrorDb
import me.amirali.greenbit.mirror.Ops
import me.amirali.greenbit.widgets.amountLine
import me.amirali.greenbit.widgets.d
import me.amirali.greenbit.widgets.fmt
import me.amirali.greenbit.widgets.s

/** Log an amount for a habit, with an optional note (the widget's ⋯). */
class HabitEntryActivity : PopupActivity() {
    companion object { const val EXTRA_ID = "habitId" }

    @Composable
    override fun ColumnScope.Content() {
        val context = this@HabitEntryActivity
        val id = intent.getStringExtra(EXTRA_ID) ?: return finish()
        var row by remember { mutableStateOf<kotlinx.serialization.json.JsonObject?>(null) }
        var amount by remember { mutableStateOf("") }
        var note by remember { mutableStateOf("") }
        val focus = remember { FocusRequester() }
        LaunchedEffect(id) {
            val habits = runCatching { CoreEngine.call(context, "habitsModel", MirrorDb.get(context).snapshot(), Time.today()).jsonArray }.getOrNull()
            row = habits?.map { it.jsonObject }?.firstOrNull { it.s("id") == id }
            row?.let { amount = fmt(it.d("quickAmount")) }
            focus.requestFocus()
        }
        val h = row
        PopupTitle(h?.s("name") ?: stringResource(R.string.log_amount))
        if (h != null) Text(amountLine(h), fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        val value = amount.replace(',', '.').toDoubleOrNull()
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(amount, { amount = it }, Modifier.weight(1f).focusRequester(focus), singleLine = true, label = { Text(stringResource(R.string.amount)) },
                suffix = { h?.s("unit")?.let { Text(it) } }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal))
        }
        OutlinedTextField(note, { note = it }, Modifier.fillMaxWidth(), label = { Text(stringResource(R.string.note_optional)) }, maxLines = 3)
        Buttons {
            TextButton(onClick = ::finish) { Text(stringResource(R.string.cancel)) }
            Button(onClick = { saveAndFinish { Ops.addEntry(context, id, value!!, note) } }, enabled = value != null && value > 0) { Text(stringResource(R.string.log)) }
        }
    }
}
