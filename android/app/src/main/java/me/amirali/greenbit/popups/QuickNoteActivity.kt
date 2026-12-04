package me.amirali.greenbit.popups

import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material3.Button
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
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import me.amirali.greenbit.R
import me.amirali.greenbit.mirror.Ops

/** A quick note: plain text, stored as the app's Markdown (core.js quickNote). */
class QuickNoteActivity : PopupActivity() {
    @Composable
    override fun ColumnScope.Content() {
        val context = this@QuickNoteActivity
        var title by remember { mutableStateOf("") }
        var body by remember { mutableStateOf("") }
        val focus = remember { FocusRequester() }
        LaunchedEffect(Unit) { focus.requestFocus() }
        PopupTitle(stringResource(R.string.add_note))
        OutlinedTextField(title, { title = it }, Modifier.fillMaxWidth(), singleLine = true, placeholder = { Text(stringResource(R.string.title)) })
        OutlinedTextField(body, { body = it }, Modifier.fillMaxWidth().heightIn(min = 120.dp).focusRequester(focus), placeholder = { Text(stringResource(R.string.note_hint)) })
        Buttons {
            TextButton(onClick = ::finish) { Text(stringResource(R.string.cancel)) }
            Button(onClick = { saveAndFinish { Ops.addNote(context, title.trim(), body, null) } }, enabled = title.isNotBlank() || body.isNotBlank()) { Text(stringResource(R.string.save)) }
        }
    }
}
