package studio.doglog

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.*
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import org.json.*

/** In the order the palette lists them */
internal enum class CommandKind {
    Dashboard,
    Page,
    Widget,
    Command,
    Log,
}

internal class Command(
    title: String,
    val icon: ImageVector,
    val kind: CommandKind = CommandKind.Command,
    val keywords: List<String> = emptyList(),
    /** The current choice, or what the command acts on */
    val detail: String? = null,
    val checked: Boolean = false,
    /** Choosing it lists these instead of running it */
    val items: List<Command> = emptyList(),
    val run: () -> Unit = {},
) {
    val label = title.removeSuffix("…")
}

private val separators = Regex("[^\\p{L}\\p{N}]+")

private fun words(text: String) = text.split(separators).filter { it.isNotEmpty() }

private fun rank(label: String, keywords: List<String>, query: String): Int? {
    if (label == query) return 0
    if (label.startsWith(query)) return 1
    if (" $query" in label) return 2
    if (query in label) return 3
    val wanted = words(query)
    val known = words((listOf(label) + keywords).joinToString(" ").lowercase())
    return if (wanted.isNotEmpty() && wanted.all { word -> known.any { it.startsWith(word) } }) 4
    else null
}

private fun abbreviates(label: String, query: String): Boolean {
    val wanted = query.filterNot { it.isWhitespace() }
    var found = 0
    for (character in label) if (found < wanted.length && wanted[found] == character) found++
    return found == wanted.length
}

/**
 * The best matches first. Abbreviations only match when nothing else does. iOS has the same order,
 * see `test-fixtures/command-search.json`.
 */
internal fun <T> searchCommands(
    items: List<T>,
    query: String,
    text: (T) -> Pair<String, List<String>>,
): List<T> {
    val wanted = query.trim().lowercase()
    if (wanted.isEmpty()) return items
    val ranked = items.mapNotNull { item ->
        val (label, keywords) = text(item)
        rank(label.lowercase(), keywords, wanted)?.let { it to item }
    }
    return if (ranked.isEmpty()) items.filter { abbreviates(text(it).first.lowercase(), wanted) }
    else ranked.sortedBy { it.first }.map { it.second }
}

/** Where the matched characters are. A label found only by its keywords has none. */
internal fun commandHighlights(label: String, query: String): Set<Int> {
    val text = label.map { it.lowercaseChar() }.joinToString("")
    val wanted = query.trim().map { it.lowercaseChar() }.joinToString("")
    if (wanted.isEmpty()) return emptySet()
    fun place(part: String) =
        text.indices.firstOrNull {
            text.startsWith(part, it) && (it == 0 || !text[it - 1].isLetterOrDigit())
        }
    val start = place(wanted) ?: text.indexOf(wanted)
    if (start >= 0) return (start until start + wanted.length).toSet()
    val offsets = mutableSetOf<Int>()
    for (word in words(wanted)) place(word)?.let { offsets += it until it + word.length }
    if (offsets.isNotEmpty()) return offsets
    val letters = wanted.filter { it.isLetterOrDigit() }
    text.forEachIndexed { index, character ->
        if (letters.getOrNull(offsets.size) == character) offsets += index
    }
    return if (offsets.size == letters.length) offsets else emptySet()
}

/** Along the pane's longer side, or its shorter side when that row or column is full */
internal fun bestSplit(dashboard: JSONObject, pane: JSONObject, size: IntSize): String {
    val rect =
        dashboard.rows("rects").find { it.getString("paneId") == pane.getString("id") }
    val width = size.width * (rect?.fraction("width") ?: 1f)
    val height = size.height * (rect?.fraction("height") ?: 1f)
    return if ((height > width && pane.optBoolean("down")) || !pane.optBoolean("right")) "column"
    else "row"
}

private class Match(val command: Command, val label: String)

/** Include nested choices, so searching finds them without opening their item. */
private fun nested(commands: List<Command>, parent: String? = null): List<Match> =
    commands.flatMap { command ->
        val label = if (parent == null) command.label else "$parent › ${command.label}"
        listOf(Match(command, label)) + nested(command.items, label)
    }

/** The options and actions of a widget on screen, from the same list as the web's command palette */
private fun Session.widgetCommands(pane: String, commands: List<JSONObject>): List<Command> =
    commands.map { command ->
        Command(
            command.getString("label"),
            Icons.Default.Tune,
            CommandKind.Widget,
            detail = command.optString("detail").ifEmpty { null },
            checked = command.getBoolean("checked"),
            items =
                if (command.has("items")) widgetCommands(pane, command.rows("items"))
                else emptyList(),
        ) {
            launch { viewer.call("runWidgetCommand", pane, command.getString("id")) }
        }
    }

private val sourceKeywords =
    mapOf(
        OPEN_LOG to listOf("wpilog", "file"),
        CONNECT to listOf("live", "networktables"),
        "Open from URL…" to listOf("log"),
    )

private val sourceIcons =
    mapOf(
        OPEN_LOG to Icons.Default.FolderOpen,
        CONNECT to Icons.Default.SettingsInputAntenna,
        "Open from URL…" to Icons.Default.Link,
    )

@Composable
fun CommandPalette(s: Session, wide: Boolean, dashboard: JSONObject?, browse: (() -> Unit)?) {
    val sources = sourceActions(s)
    var formula by remember { mutableStateOf<JSONObject?>(null) }
    formula?.let { row -> FormulaEditor(s, row, JSONObject()) { formula = null } }
    var closing by remember { mutableStateOf<JSONObject?>(null) }
    closing?.let { row -> ConfirmClose(s, row) { closing = null } }
    var grouping by remember { mutableStateOf<JSONObject?>(null) }
    grouping?.let { row -> NewFolderWithDashboard(s, row) { grouping = null } }
    if (!s.commands) return
    val locked = dashboard?.optBoolean("locked") == true
    val panes = dashboard?.rows("panes").orEmpty()
    val pane =
        panes.find { it.getString("id") == dashboard?.optString("focus") } ?: panes.firstOrNull()
    var widget by remember { mutableStateOf(emptyList<Command>()) }
    LaunchedEffect(pane?.optString("id")) {
        val id = pane?.getString("id")
        widget =
            if (id == null) emptyList()
            else {
                var commands = emptyList<Command>()
                s.attempt {
                    commands =
                        s.widgetCommands(
                            id,
                            (s.viewer.call("widgetCommands", id) as JSONArray).objects(),
                        )
                }
                commands
            }
    }
    val recent = s.recent.map { file ->
        Command(file.name, Icons.Default.Description, CommandKind.Log) { s.open { file } }
    }
    val commands = buildList {
        fun add(title: String, icon: ImageVector, vararg keywords: String, run: () -> Unit) =
            add(Command(title, icon, keywords = keywords.toList(), run = run))
        if (!s.busy) {
            for ((title, run) in sources) add(
                Command(
                    title,
                    sourceIcons[title] ?: Icons.Default.Public,
                    keywords = sourceKeywords[title] ?: listOf("relay", "remotely", "live"),
                    run = run,
                )
            )
            if (recent.isNotEmpty())
                add(Command("Open recent", Icons.Default.History, items = recent))
            if (s.live != null && s.live?.optString("status") != "connecting") {
                add("Save compressed WPILOG", Icons.Default.SaveAlt, "export") {
                    s.download { s.logs.receive(s.viewer) }
                }
                add("Save uncompressed WPILOG", Icons.Default.SaveAlt, "export") {
                    s.download { s.logs.receive(s.viewer, compressed = false) }
                }
            }
        }
        for (tab in Tab.entries) add(
            Command(
                tab.name,
                tab.icon,
                CommandKind.Page,
                if (tab == Tab.Settings) listOf("preferences") else emptyList(),
            ) {
                s.selectTab(tab, wide)
            }
        )
        add(
            Command(
                "Theme",
                Icons.Default.Contrast,
                keywords = listOf("appearance", "color scheme"),
                detail = themes[s.theme],
                items =
                    themes.map { (id, label) ->
                        Command(label, Icons.Default.Contrast, checked = id == s.theme) {
                            s.setOption("theme", id)
                        }
                    },
            )
        )
        if (s.cloud.has("dashboards")) {
            add("New dashboard", Icons.Default.Add) { s.change("create") { s.home(it) } }
            if (s.cloud.optBoolean("reopen"))
                add("Reopen closed dashboard", Icons.Default.RestorePage) {
                    s.change("reopen") { if (it != null) s.home(it) }
                }
        }
        if (dashboard != null) {
            if (browse != null)
                add(
                    "Browse entries",
                    Icons.Default.Search,
                    "search entries",
                    "edit entries",
                    "entry browser",
                    run = browse,
                )
            if (!locked) {
                add(
                    "New computed entry",
                    Icons.Default.Functions,
                    "formula",
                    "calculated",
                    "derived",
                ) {
                    formula = dashboard
                }
                if (pane != null) {
                    val type = pane.optString("type")
                    add(
                        Command(
                            if (pane.has("widget")) "Change widget" else "Add widget",
                            Icons.Default.Widgets,
                            CommandKind.Widget,
                            detail = if (pane.has("widget")) pane.paneName(s) else null,
                            items =
                                s.cloud.rows("widgets").map { choice ->
                                    val checked = choice.getString("id") == type
                                    Command(
                                        choice.getString("name"),
                                        Icons.Default.Widgets,
                                        CommandKind.Widget,
                                        checked = checked,
                                    ) {
                                        if (!checked) s.changeWidget(dashboard, pane, choice)
                                    }
                                },
                        )
                    )
                    if (pane.has("widget") || dashboard.has("layout"))
                        add("Close pane", Icons.Default.Close) {
                            s.change("remove", dashboard, pane = pane.getString("id"))
                        }
                }
            }
            add("Close dashboard", Icons.Default.CancelPresentation) {
                if (dashboard.confirmsClose) closing = dashboard else s.change("close", dashboard)
            }
            add("New folder with dashboard", Icons.Default.CreateNewFolder, "group") {
                grouping = dashboard
            }
            if (dashboard.optString("scope").startsWith("cloud:"))
                add("Copy dashboard link", Icons.Default.Link, "share", "url") {
                    s.copy("https://doglog.studio/shared/" + dashboard.getString("id"))
                }
            if (locked)
                add("Unlock dashboard", Icons.Default.LockOpen, "edit") {
                    s.change("lock", dashboard, "false")
                }
            else
                add("Lock dashboard", Icons.Default.Lock, "freeze", "read-only") {
                    s.change("lock", dashboard, "true")
                }
            add("Duplicate dashboard", Icons.Default.ContentCopy) {
                s.change("duplicate", dashboard) { s.home(it) }
            }
            if (!locked) {
                if (dashboard.optBoolean("undo"))
                    add("Undo", Icons.AutoMirrored.Filled.Undo) { s.change("undo", dashboard) }
                if (dashboard.optBoolean("redo"))
                    add("Redo", Icons.AutoMirrored.Filled.Redo) { s.change("redo", dashboard) }
                if (wide && !dashboard.optBoolean("balanced", true))
                    add(
                        "Balance splits",
                        Icons.Default.ViewColumn,
                        "equalize",
                        "evenly",
                        "reset",
                        "resize",
                        "sizes",
                    ) {
                        s.change("balance", dashboard)
                    }
                if (wide)
                    panes.forEachIndexed { index, panel ->
                        val target =
                            if (dashboard.has("layout"))
                                " (pane ${index + 1}, ${panel.paneName(s)})"
                            else ""
                        val id = panel.getString("id")
                        val right = panel.optBoolean("right")
                        val down = panel.optBoolean("down")
                        fun split(direction: String, before: Boolean = false) {
                            s.change(
                                "split",
                                dashboard,
                                pane = id,
                                direction = direction,
                                before = before,
                            )
                        }
                        if (right)
                            add("Split right$target", Icons.Default.VerticalSplit) { split("row") }
                        if (down)
                            add("Split down$target", Icons.Default.HorizontalSplit) {
                                split("column")
                            }
                        if (panel !== pane) return@forEachIndexed
                        if (right)
                            add("Split left$target", Icons.Default.VerticalSplit) {
                                split("row", before = true)
                            }
                        if (down)
                            add("Split up$target", Icons.Default.HorizontalSplit) {
                                split("column", before = true)
                            }
                        if (right || down)
                            add(
                                "Split best fit$target",
                                Icons.Default.AutoAwesomeMosaic,
                                "auto",
                                "automatic",
                            ) {
                                split(bestSplit(dashboard, panel, s.dashboardSize))
                            }
                    }
            }
        }
        for (row in s.dashboards) if (!row.optBoolean("folder"))
            add(
                Command(
                    row.getString("title"),
                    Icons.Default.Dashboard,
                    CommandKind.Dashboard,
                    listOf("dashboard"),
                ) {
                    s.home(row.getString("id"))
                }
            )
        addAll(widget)
    }
    PaletteDialog(commands, recent) { s.commands = false }
}

@Composable
private fun PaletteDialog(commands: List<Command>, recent: List<Command>, dismiss: () -> Unit) {
    var query by remember { mutableStateOf("") }
    val pages = remember { mutableStateListOf<Command>() }
    val focus = remember { FocusRequester() }
    val page = pages.lastOrNull()
    val searching = query.isNotBlank()
    // Search finds recent logs under Open recent.
    val listed =
        page?.items ?: (if (searching) commands else commands + recent).sortedBy { it.kind }
    val matches =
        if (searching) searchCommands(nested(listed), query) { it.label to it.command.keywords }
        else listed.map { Match(it, it.label) }
    fun choose(command: Command) {
        if (command.items.isEmpty()) {
            dismiss()
            command.run()
        } else {
            query = ""
            pages.add(command)
        }
    }
    fun back() {
        if (page == null) dismiss()
        else {
            query = ""
            pages.removeAt(pages.lastIndex)
        }
    }
    AlertDialog(
        onDismissRequest = ::back,
        title = { Text(page?.label ?: "Command palette") },
        text = {
            Column {
                ListSearch(
                    query,
                    { query = it },
                    page?.let { "${it.label}…" } ?: "Search commands, dashboards, and logs",
                    Modifier.focusRequester(focus),
                ) {
                    val current = if (searching) null else matches.find { it.command.checked }
                    (current ?: matches.firstOrNull())?.let { choose(it.command) }
                }
                LaunchedEffect(Unit) { focus.requestFocus() }
                val state = rememberLazyListState()
                LaunchedEffect(query, page) { state.scrollToItem(0) }
                LazyColumn(state = state) {
                    if (matches.isEmpty())
                        item { Text("No matching commands", Modifier.padding(16.dp)) }
                    items(matches) { match ->
                        val command = match.command
                        Item(
                            match.label,
                            command.detail.orEmpty(),
                            detailLines = 1,
                            leading = { Icon(command.icon, null) },
                            highlights = commandHighlights(match.label, query),
                            checked = if (command.checked) true else null,
                            end = {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    if (command.checked) Icon(Icons.Default.Check, null)
                                    if (page == null) Text(command.kind.name)
                                    if (command.items.isNotEmpty())
                                        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null)
                                }
                            },
                        ) {
                            choose(command)
                        }
                    }
                }
            }
        },
        confirmButton = {
            TextButton(::back, ButtonDefaults.shapes()) {
                Text(if (page == null) "Cancel" else "Back")
            }
        },
    )
}
