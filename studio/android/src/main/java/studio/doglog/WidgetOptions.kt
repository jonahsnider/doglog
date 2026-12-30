package studio.doglog

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import java.math.BigDecimal
import kotlin.math.roundToInt
import org.json.JSONObject

/** A value as text, without the `.0` of a whole number */
internal fun optionText(value: Any?): String =
    when (value) {
        null,
        JSONObject.NULL -> ""
        is Boolean -> if (value) "On" else "Off"
        is Number -> BigDecimal(value.toString()).stripTrailingZeros().toPlainString()
        else -> value.toString()
    }

/** What a control shows when it can't be changed */
internal fun optionSummary(control: JSONObject): String {
    val value = optionText(control.opt("value"))
    val choice = control.rows("choices").find { it.getString("id") == value }
    return choice?.getString("label")
        ?: (value + control.optJSONObject("slider")?.getString("unit").orEmpty())
}

/** Opens a pane's widget options, if it has any. */
@Composable
fun WidgetOptionsButton(s: Session, pane: JSONObject, enabled: Boolean = true) {
    val type = pane.optString("type")
    if (
        pane.optBoolean("options") ||
            s.cloud.rows("widgets").any {
                it.getString("id") == type && it.optBoolean("options")
            }
    )
        IconButton(
            { s.viewer.send("openWidgetOptions", pane.getString("id")) },
            IconButtonDefaults.shapes(),
            enabled = enabled,
        ) {
            Icon(Icons.Default.Settings, "Widget options")
        }
}

/**
 * The controls for a widget's options. `native-option-types.ts` describes them and decides what
 * they do.
 */
@Composable
fun WidgetOptionsSheet(s: Session, options: JSONObject) {
    val pane = options.getString("pane")
    fun close() {
        s.widgetOptions = null
        s.viewer.send("closeWidgetOptions", pane)
    }
    /** Returns what's wrong with the value, if anything. A preview isn't saved. */
    suspend fun set(id: String, value: Any, preview: Boolean = false): String? =
        try {
            s.viewer.call("setWidgetOption", pane, id, value, preview) as? String
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            e.message
        }
    EntrySheet(::close) {
        Column(
            Modifier.fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(start = 12.dp, end = 12.dp, bottom = 16.dp)
        ) {
            Text(
                "Widget options",
                Modifier.padding(horizontal = 16.dp, vertical = 8.dp).semantics { heading() },
                style = MaterialTheme.typography.titleLarge,
            )
            if (options.has("note"))
                LockedNote(options.getString("note")) {
                    s.dashboardList
                        .find { it.getString("id") == s.selected }
                        ?.let { s.change("lock", it, "false") }
                }
            for (section in options.rows("sections")) {
                if (section.has("title"))
                    Box(Modifier.padding(start = 8.dp)) { Section(section.getString("title")) }
                for (control in section.rows("controls")) {
                    val id = control.getString("id")
                    key(id) {
                        OptionRow(s, control) { value, preview ->
                            val problem = set(id, value, preview)
                            // The control continues in the widget.
                            if (control.optBoolean("closes")) close()
                            problem
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun LockedNote(note: String, unlock: () -> Unit) {
    Card(Modifier.fillMaxWidth().padding(vertical = 8.dp), MaterialTheme.shapes.large) {
        Row(
            Modifier.padding(start = 16.dp, end = 8.dp, top = 8.dp, bottom = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(16.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Default.Lock, null)
            Text(note, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
            TextButton(unlock, ButtonDefaults.shapes()) { Text("Unlock") }
        }
    }
}

private val transparentRow
    @Composable get() = ListItemDefaults.colors(containerColor = Color.Transparent)

@Composable
private fun OptionRow(
    s: Session,
    control: JSONObject,
    set: suspend (value: Any, preview: Boolean) -> String?,
) {
    val label = control.getString("label")
    val saved = control.opt("value")
    // What the user picked, until the widget has it
    var picked by remember { mutableStateOf<Any?>(null) }
    var problem by remember { mutableStateOf<String?>(null) }
    var sliding by remember { mutableStateOf(false) }
    var saving by remember { mutableIntStateOf(0) }
    val value = picked ?: saved
    fun pick(next: Any, preview: Boolean = false) {
        picked = next
        s.launch {
            saving++
            problem = set(next, preview)
            saving--
            // Earlier picks finish while later ones are on their way.
            if (problem != null || (saving == 0 && !sliding)) picked = null
        }
    }
    val schema = control.optJSONObject("schema")
    val type = schema?.getString("type")
    when {
        control.optBoolean("readOnly") ->
            ListItem(
                headlineContent = { Text(label) },
                trailingContent = { Text(optionSummary(control)) },
                colors = transparentRow,
            )
        control.getString("kind") == "choice" -> {
            val choices = control.rows("choices")
            if (control.optBoolean("segmented"))
                ConnectedChoices(label, optionText(value), choices) { pick(it) }
            else
                PreferencePicker(
                    label,
                    optionText(value),
                    choices.associate { it.getString("id") to it.getString("label") },
                    cloud =
                        choices.filter { it.optBoolean("cloud") }.map { it.getString("id") }.toSet(),
                ) {
                    pick(it)
                }
        }
        control.getString("kind") == "button" -> {
            val colors =
                if (control.optBoolean("destructive"))
                    ButtonDefaults.textButtonColors(
                        contentColor = MaterialTheme.colorScheme.error
                    )
                else ButtonDefaults.textButtonColors()
            TextButton(
                { s.launch { problem = set(true, false) } },
                ButtonDefaults.shapes(),
                enabled = !control.optBoolean("disabled"),
                colors = colors,
            ) {
                Text(label)
            }
        }
        control.getString("kind") == "buttons" ->
            FlowRow(
                Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                control.rows("buttons").forEachIndexed { index, button ->
                    FilledTonalButton(
                        { s.launch { problem = set(index, false) } },
                        ButtonDefaults.shapes(),
                        Modifier.semantics {
                            contentDescription = button.getString("description")
                        },
                        contentPadding = PaddingValues(horizontal = 12.dp),
                    ) {
                        Text(button.getString("label"), Modifier.clearAndSetSemantics {})
                    }
                }
            }
        type == "boolean" -> Toggle(label, value == true) { pick(it) }
        type == "string" ->
            OptionField(
                s,
                label,
                optionText(saved),
                if (control.optString("keyboard") == "url") KeyboardType.Uri
                else KeyboardType.Ascii,
                problem,
                { problem = null },
                Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
            ) { text ->
                set(text, false).also { problem = it }
            }
        control.has("slider") -> {
            val unit = control.getJSONObject("slider").getString("unit")
            val number = (value as Number).toFloat()
            val range = schema!!.getDouble("minimum").toFloat()..schema.getDouble("maximum").toFloat()
            Column(Modifier.padding(horizontal = 16.dp, vertical = 8.dp)) {
                Row(Modifier.fillMaxWidth().clearAndSetSemantics {}) {
                    Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
                    Text(optionText(value) + unit, color = MaterialTheme.colorScheme.primary)
                }
                Slider(
                    value = number,
                    onValueChange = {
                        val next = it.roundToInt()
                        sliding = true
                        if (next != number.roundToInt()) pick(next, preview = true)
                    },
                    onValueChangeFinished = {
                        sliding = false
                        picked?.let { pick(it) }
                    },
                    valueRange = range,
                    modifier =
                        Modifier.semantics {
                            contentDescription = label
                            stateDescription = optionText(value) + unit
                        },
                )
            }
        }
        else -> {
            val number = optionText(value).toBigDecimal()
            val minimum = schema?.optDouble("minimum") ?: Double.NaN
            val maximum = schema?.optDouble("maximum") ?: Double.NaN
            fun step(by: Int) = pick(number.add(BigDecimal(by)).toDouble())
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                IconButton(
                    { step(-1) },
                    IconButtonDefaults.shapes(),
                    enabled = minimum.isNaN() || number.toDouble() > minimum,
                ) {
                    Icon(Icons.Default.Remove, "Decrease ${label.lowercase()}")
                }
                OptionField(
                    s,
                    label,
                    optionText(value),
                    KeyboardType.Number,
                    problem,
                    { problem = null },
                    Modifier.weight(1f),
                ) { text ->
                    val next = text.toDoubleOrNull()?.takeIf { it.isFinite() }
                    (if (next == null) "Enter a number." else set(next, false)).also {
                        problem = it
                    }
                }
                IconButton(
                    { step(1) },
                    IconButtonDefaults.shapes(),
                    enabled = maximum.isNaN() || number.toDouble() < maximum,
                ) {
                    Icon(Icons.Default.Add, "Increase ${label.lowercase()}")
                }
            }
        }
    }
    if (problem != null && type != "string" && type != "integer" && type != "number")
        Text(
            problem!!,
            Modifier.padding(horizontal = 16.dp),
            color = MaterialTheme.colorScheme.error,
            style = MaterialTheme.typography.bodySmall,
        )
}

@Composable
private fun ConnectedChoices(
    label: String,
    current: String,
    choices: List<JSONObject>,
    select: (String) -> Unit,
) {
    Row(
        Modifier.fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 4.dp)
            .selectableGroup()
            .semantics { contentDescription = label },
        horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween),
    ) {
        choices.forEachIndexed { index, choice ->
            val id = choice.getString("id")
            ToggleButton(
                checked = id == current,
                onCheckedChange = { select(id) },
                modifier =
                    Modifier.weight(1f).semantics {
                        role = Role.RadioButton
                        selected = id == current
                    },
                shapes =
                    when (index) {
                        0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
                        choices.lastIndex -> ButtonGroupDefaults.connectedTrailingButtonShapes()
                        else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
                    },
            ) {
                Text(choice.getString("label"), maxLines = 1)
            }
        }
    }
}

/** Uses the text once the user is done typing it. */
@Composable
private fun OptionField(
    s: Session,
    label: String,
    saved: String,
    keyboard: KeyboardType,
    problem: String?,
    edited: () -> Unit,
    modifier: Modifier,
    save: suspend (String) -> String?,
) {
    var text by remember(saved) { mutableStateOf(saved) }
    var focused by remember { mutableStateOf(false) }
    val focusManager = LocalFocusManager.current
    val currentSave by rememberUpdatedState(save)
    val currentSaved by rememberUpdatedState(saved)
    fun submit() {
        if (text.isBlank()) text = currentSaved
        else if (text != currentSaved) {
            val submitted = text
            s.launch { currentSave(submitted) }
        }
    }
    // Closing the sheet can remove the field before it loses focus.
    DisposableEffect(Unit) { onDispose { if (focused) submit() } }
    OutlinedTextField(
        text,
        {
            text = it
            edited()
        },
        modifier.onFocusChanged {
            if (focused && !it.isFocused) submit()
            focused = it.isFocused
        },
        label = { Text(label) },
        supportingText = problem?.let { { Text(it) } },
        isError = problem != null,
        singleLine = true,
        keyboardOptions =
            KeyboardOptions(
                autoCorrectEnabled = false,
                keyboardType = keyboard,
                imeAction = ImeAction.Done,
            ),
        keyboardActions = KeyboardActions { focusManager.clearFocus() },
    )
}
