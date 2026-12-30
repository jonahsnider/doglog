package studio.doglog

import android.content.SharedPreferences
import android.icu.text.Collator
import android.icu.text.RuleBasedCollator
import android.net.Uri
import android.text.format.Formatter
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.*
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import org.json.JSONArray
import org.json.JSONObject

@Composable
fun TeamLogs(s: Session) {
    val picker =
        rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
            if (uris.isNotEmpty()) s.upload { uris.map { s.logs.import(it) } }
        }
    val folder = s.teamFolder
    var search by rememberSaveable(folder) { mutableStateOf("") }
    val query = search.trim()
    val list = key(folder) { rememberLazyListState() }
    var event by rememberSaveable { mutableStateOf<String?>(null) }
    var kind by rememberSaveable { mutableStateOf<String?>(null) }
    var expanded by rememberSaveable { mutableStateOf(mapOf<String, Boolean>()) }
    var loading by remember { mutableStateOf(false) }
    val older = s.cloud.optBoolean("hasOlder")
    LaunchedEffect(query, folder) {
        if (query.isNotEmpty()) list.scrollToItem(0)
        if (query.isNotEmpty() && older) {
            delay(350)
            loading = true
            try {
                s.attempt { s.library.call("older", query) }
            } finally {
                loading = false
            }
        }
    }

    Column(Modifier.fillMaxSize().padding(horizontal = 12.dp)) {
        Row(
            Modifier.fillMaxWidth().selectableGroup(),
            horizontalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            listOf("Runs", "Files").forEachIndexed { index, label ->
                val active = (folder == null) == (index == 0)
                ToggleButton(
                    checked = active,
                    onCheckedChange = { s.teamFolder = if (index == 0) null else "" },
                    modifier =
                        Modifier.weight(1f).semantics {
                            role = Role.RadioButton
                            selected = active
                        },
                    shapes =
                        if (index == 0) ButtonGroupDefaults.connectedLeadingButtonShapes()
                        else ButtonGroupDefaults.connectedTrailingButtonShapes(),
                ) {
                    Text(label)
                }
            }
        }
        if (s.canUpload) {
            val upload = s.cloud.optJSONObject("upload")
            if (s.uploading) {
                val label =
                    if (upload?.optString("type") == "uploading")
                        "Uploading ${upload.optString("name")}"
                    else "Uploading logs"
                Text(label, Modifier.padding(12.dp))
            } else {
                TextButton({ picker.launch(arrayOf("*/*")) }, ButtonDefaults.shapes()) {
                    Icon(Icons.Default.Upload, null)
                    Spacer(Modifier.width(8.dp))
                    Text("Upload logs")
                }
            }
        }
        ListSearch(
            search,
            { search = it },
            if (folder == null) "Search by match, event, date, or file" else "Search files",
        )
        if (folder == null)
            Row(
                Modifier.padding(top = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                val events =
                    s.cloud
                        .rows("days")
                        .flatMap { it.rows("runs") }
                        .mapNotNull { it.opt("event") as? String }
                        .distinct()
                        .sorted()
                RunFilter("Event", "All events", events.map { it to it }, event) { event = it }
                val kinds =
                    s.cloud.rows("runKinds").map { it.getString("value") to it.getString("label") }
                RunFilter("Kind", "All kinds", kinds, kind) { kind = it }
            }
        if (loading) LinearWavyProgressIndicator(Modifier.fillMaxWidth())
        if (!folder.isNullOrEmpty()) Section(folder)
        LazyColumn(state = list, contentPadding = PaddingValues(vertical = 12.dp)) {
            if (folder == null)
                runs(s, query, event, kind, expanded) { day, open ->
                    expanded = expanded + (day to open)
                }
            else files(s, folder, query)
            if (older && query.isEmpty() && folder.isNullOrEmpty()) {
                item {
                    TextButton(
                        { s.mutate { s.library.call("older", "") } },
                        ButtonDefaults.shapes(),
                    ) {
                        Text("Load older runs")
                    }
                }
            }
        }
    }
}

@Composable
private fun RunFilter(
    label: String,
    all: String,
    choices: List<Pair<String, String>>,
    value: String?,
    change: (String?) -> Unit,
) {
    var expanded by remember { mutableStateOf(false) }
    Box {
        FilterChip(
            selected = value != null,
            onClick = { expanded = true },
            label = { Text(choices.find { it.first == value }?.second ?: value ?: label) },
            trailingIcon = { Icon(Icons.Default.ArrowDropDown, null) },
        )
        ActionMenu(expanded, { expanded = false }) {
            val items = listOf(null to all) + choices
            items.forEachIndexed { index, (choice, text) ->
                DropdownMenuItem(
                    modifier = Modifier.semantics { selected = choice == value },
                    shape = MenuDefaults.itemShape(index, items.size).shape,
                    text = { Text(text) },
                    trailingContent =
                        if (choice == value) ({ Icon(Icons.Default.Check, null) }) else null,
                    onClick = {
                        expanded = false
                        change(choice)
                    },
                )
            }
        }
    }
}

private fun LazyListScope.runs(
    s: Session,
    query: String,
    event: String?,
    kind: String?,
    expanded: Map<String, Boolean>,
    expand: (String, Boolean) -> Unit,
) {
    val filtered = event != null || kind != null
    val days =
        s.cloud.rows("days").mapNotNull { day ->
            val date = day.getString("date")
            val runs =
                day.rows("runs").filter { run ->
                    (event == null || run.opt("event") == event) &&
                        (kind == null || run.getString("kind") == kind) &&
                        (date.contains(query, true) ||
                            (!run.isNull("matchCode") && !run.isNull("event") &&
                                "${run.getString("matchCode")} ${run.getString("event")}".contains(query, true)) ||
                            listOf("match", "event", "time", "date").any {
                                !run.isNull(it) && run.getString(it).contains(query, true)
                            } ||
                            run.rows("logs").any { it.getString("name").contains(query, true) })
                }
            if (runs.isEmpty()) null else date to runs
        }
    val latest = (days.firstOrNull { it.first != "No date" } ?: days.firstOrNull())?.first
    for ((date, runs) in days) {
        val searching = query.isNotEmpty() || filtered
        val shown = searching || expanded[date] ?: (date == latest)
        item(key = "day:$date") {
            DaySection(date, runs, shown, if (searching) null else ({ expand(date, !shown) }))
        }
        if (shown)
            itemsIndexed(runs, key = { _, run -> run.getString("id") }) { index, run ->
                TeamRun(s, run, index to runs.size)
            }
    }
    if (days.isEmpty())
        item {
            Text(
                if (query.isEmpty() && !filtered) "No runs yet" else "No matching runs",
                Modifier.padding(12.dp),
            )
        }
}

@Composable
private fun DaySection(
    date: String,
    runs: List<JSONObject>,
    expanded: Boolean,
    toggle: (() -> Unit)?,
) {
    val events = runs.mapNotNull { it.opt("event") as? String }.distinct().sorted()
    Row(
        Modifier.fillMaxWidth()
            .clip(MaterialTheme.shapes.small)
            .then(
                if (toggle == null) Modifier
                else
                    Modifier.clickable(
                            onClickLabel = if (expanded) "Collapse" else "Expand",
                            role = Role.Button,
                            onClick = toggle,
                        )
                        .semantics { stateDescription = if (expanded) "Expanded" else "Collapsed" }
            )
            .heightIn(min = 48.dp)
            .padding(horizontal = 8.dp, vertical = 6.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                date,
                style = MaterialTheme.typography.titleSmall,
                color = MaterialTheme.colorScheme.primary,
            )
            if (events.isNotEmpty())
                Text(
                    events.joinToString(),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
        }
        Text(
            if (runs.size == 1) "1 run" else "${runs.size} runs",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (toggle != null)
            Icon(
                if (expanded) Icons.Default.KeyboardArrowUp else Icons.Default.KeyboardArrowDown,
                null,
            )
    }
}

/** A run's match code, filled by how much the match matters, or an icon for runs outside matches. */
@Composable
private fun RunBadge(run: JSONObject) {
    val colors = MaterialTheme.colorScheme
    val (container, content) =
        when (run.getString("kind")) {
            "elimination" -> colors.primary to colors.onPrimary
            "qualification" -> colors.primaryContainer to colors.onPrimaryContainer
            else -> colors.surfaceContainerHighest to colors.onSurfaceVariant
        }
    val style = MaterialTheme.typography.labelLarge
    val width = with(LocalDensity.current) { style.fontSize.toDp() * 3.6f }
    Surface(shape = MaterialTheme.shapes.small, color = container, contentColor = content) {
        Box(
            Modifier.widthIn(min = width).heightIn(min = 32.dp).padding(horizontal = 6.dp),
            contentAlignment = Alignment.Center,
        ) {
            val code = run.opt("matchCode") as? String
            if (code == null) Icon(Icons.Default.Description, null, Modifier.size(18.dp))
            else Text(code, style = style)
        }
    }
}

/** A run's badge, start time, event and details. */
@Composable
private fun RunItem(
    run: JSONObject,
    segment: Pair<Int, Int>,
    date: String? = null,
    menu: MutableState<Boolean>? = null,
    end: @Composable (() -> Unit)? = null,
    action: () -> Unit,
) {
    val time = run.opt("time") as? String
    val event = run.opt("event") as? String
    val name = run.rows("logs").first().getString("name")
    // Undated matches have their event to go by
    val title = time ?: if (run.isNull("matchCode")) name else event ?: name
    val length = (run.opt("length") as? String).orEmpty()
    Item(
        title,
        run.getString("files"),
        detailLines = Int.MAX_VALUE,
        secondaryTitle = event.orEmpty().takeIf { it != title }.orEmpty(),
        titleEnd = date ?: length,
        detailEnd = if (date == null) "" else length,
        leading = { RunBadge(run) },
        menu = menu,
        end = end,
        segment = segment,
        action = action,
    )
}

/** A run opens its robot logs. Its menu offers the rest. */
@Composable
private fun TeamRun(s: Session, run: JSONObject, segment: Pair<Int, Int>) {
    val logs = run.rows("logs")
    val ids = run.getJSONArray("defaultLogs")
    val defaults = (0 until ids.length()).map { ids.getString(it) }.toSet()
    val robotLogs = logs.filter { it.getString("id") in defaults }
    val match = run.opt("matchCode") as? String
    val time = run.opt("time") as? String
    val title = match ?: time ?: logs.first().getString("name")
    val menu = remember { mutableStateOf(false) }
    var choosing by remember(menu.value) { mutableStateOf<Pair<String, (JSONObject) -> Unit>?>(null) }
    RunItem(
        run,
        segment,
        menu = menu,
        end = {
            Box {
                IconButton({ menu.value = true }, IconButtonDefaults.shapes()) {
                    Icon(Icons.Default.MoreVert, "Actions for $title")
                }
                key(choosing) {
                    ActionMenu(menu.value, { menu.value = false }) {
                        val choice = choosing
                        if (choice != null) {
                            DropdownMenuItem(
                                shape = MenuDefaults.leadingItemShape,
                                leadingIcon = {
                                    Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back")
                                },
                                text = { Text(choice.first) },
                                onClick = { choosing = null },
                            )
                            LogChoices(s, logs, 1, menu, choice.second)
                        } else {
                            val open: (JSONObject) -> Unit = { s.openRun(listOf(it)) }
                            val download: (JSONObject) -> Unit = { log ->
                                s.download { s.logs.receive(s.library, log) }
                            }
                            val pages =
                                if (logs.size > 1)
                                    mapOf("Open one log" to open, "Download" to download)
                                else emptyMap()
                            val actions = buildMap {
                                if (robotLogs.size < logs.size)
                                    put("Open all logs") { s.openRun(logs) }
                                for ((label, action) in pages)
                                    put(label) { choosing = label to action }
                                if (logs.size == 1) put("Download") { download(logs.single()) }
                                put("Copy link") { s.copy(run.getString("link")) }
                            }
                            actions.entries.forEachIndexed { index, (label, action) ->
                                DropdownMenuItem(
                                    shape = MenuDefaults.itemShape(index, actions.size).shape,
                                    text = { Text(label) },
                                    trailingContent =
                                        if (label in pages) {
                                            {
                                                Icon(
                                                    Icons.AutoMirrored.Filled.KeyboardArrowRight,
                                                    null,
                                                )
                                            }
                                        } else null,
                                    onClick = {
                                        if (label !in pages) menu.value = false
                                        action()
                                    },
                                )
                            }
                        }
                    }
                }
            }
        },
    ) {
        s.openRun(robotLogs)
    }
}

/** Menu items for a run's logs, with their sizes, after the menu's first `offset` items. */
@Composable
private fun LogChoices(
    s: Session,
    logs: List<JSONObject>,
    offset: Int,
    menu: MutableState<Boolean>,
    action: (JSONObject) -> Unit,
) {
    logs.forEachIndexed { index, log ->
        DropdownMenuItem(
            shape = MenuDefaults.itemShape(index + offset, logs.size + offset).shape,
            text = {
                Column {
                    Text(log.getString("name"))
                    Text(
                        Formatter.formatFileSize(s.activity, log.getLong("size")),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            },
            onClick = {
                menu.value = false
                action(log)
            },
        )
    }
}

/** Each opened run's logs that aren't open, with the source they're shown below. */
@Composable
fun moreRunLogs(s: Session): List<JSONObject> {
    var more by remember { mutableStateOf(emptyList<JSONObject>()) }
    val order = s.snapshot.rows("sources").map { it.getString("id") }
    LaunchedEffect(s.cloud, order, s.sources.toMap()) {
        more =
            try {
                val open =
                    order.mapNotNull { id ->
                        val file = s.sources[id] ?: return@mapNotNull null
                        json("id" to id, "fileName" to file.name, "fileId" to file.teamLog)
                    }
                if (open.isEmpty() || !s.cloud.optBoolean("storageReady")) emptyList()
                else (s.library.call("moreLogs", JSONArray(open)) as JSONArray).objects()
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                emptyList()
            }
    }
    return more
}

/** A run's logs that aren't open, below its last open log. */
@Composable
fun MoreRunLogs(s: Session, more: JSONObject) {
    val menu = remember { mutableStateOf(false) }
    val logs = more.rows("logs")
    Box {
        Item(
            more.getString("title"),
            more.getString("detail"),
            leading = { Icon(Icons.AutoMirrored.Filled.NoteAdd, null) },
        ) {
            menu.value = true
        }
        ActionMenu(menu.value, { menu.value = false }) {
            val all = if (logs.size > 1) 1 else 0
            if (all > 0)
                DropdownMenuItem(
                    shape = MenuDefaults.leadingItemShape,
                    text = { Text("Open all") },
                    onClick = {
                        menu.value = false
                        s.openRun(logs)
                    },
                )
            LogChoices(s, logs, all, menu) { s.openRun(listOf(it)) }
        }
    }
}

internal fun <T> teamFilesIn(files: List<T>, folder: String, query: String, pathOf: (T) -> String): Pair<Set<String>, List<T>> {
    val prefix = if (folder.isEmpty()) "" else "$folder/"
    val folders = mutableSetOf<String>()
    val logs =
        files.filter { file ->
            val path = pathOf(file)
            if (!path.startsWith(prefix)) return@filter false
            val relative = path.removePrefix(prefix)
            if (query.isNotEmpty()) return@filter relative.contains(query, true)
            if ('/' !in relative) return@filter true
            folders.add(relative.substringBefore('/'))
            false
        }
    return folders to logs
}

internal val numericOrder: Comparator<Any> by lazy {
    (Collator.getInstance() as RuleBasedCollator).apply { numericCollation = true }.freeze()
}
private val fileOrder by lazy { numericOrder.reversed() }

private fun LazyListScope.files(s: Session, folder: String, query: String) {
    val (folders, logs) = teamFilesIn(s.teamFiles(), folder, query) { it.getString("path") }
    items(folders.sortedWith(fileOrder)) { name ->
        val path = if (folder.isEmpty()) name else "$folder/$name"
        val menu = remember { mutableStateOf(false) }
        Item(
            name,
            leading = { Icon(Icons.Default.Folder, "Folder") },
            menu = menu,
            end = { Menu("", mapOf("Copy link" to { s.copy(teamLink(path)) }), menu = menu) },
        ) {
            s.teamFolder = path
            if (s.cloud.optBoolean("hasOlder"))
                s.launch { s.library.call("linked", teamPath(path)) }
        }
    }
    items(
        logs.sortedWith(compareBy(fileOrder) { it.getString("path") }),
        key = { it.getString("id") },
    ) {
        LogFile(s, it, query.isNotEmpty())
    }
    if (logs.isEmpty() && folders.isEmpty())
        item {
            Text(
                if (query.isEmpty()) "No logs in this folder" else "No matching files",
                Modifier.padding(12.dp),
            )
        }
}

/** A file or folder's path on Studio's site. */
private fun teamPath(path: String) = "/logs/" + Uri.encode(path, "/")

private fun teamLink(path: String) = "https://doglog.studio" + teamPath(path)

@Composable
private fun LogFile(s: Session, log: JSONObject, showPath: Boolean = false) {
    val menu = remember { mutableStateOf(false) }
    Item(
        log.getString(if (showPath) "path" else "name"),
        Formatter.formatFileSize(s.activity, log.getLong("size")),
        menu = menu,
        end = {
            Menu(
                "",
                mapOf(
                    "Download" to { s.download { s.logs.receive(s.library, log) } },
                    "Copy link" to { s.copy(teamLink(log.getString("path"))) },
                ),
                menu = menu,
            )
        },
    ) {
        s.openRun(listOf(log))
    }
}

@Composable
fun RecentLogs(s: Session) {
    var downloads by remember { mutableStateOf(s.logs.references("downloads")) }
    LaunchedEffect(s.foreground) { if (s.foreground) s.logs.pruneDownloads() }
    DisposableEffect(s) {
        val listener =
            SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
                if (key == "downloads") downloads = s.logs.references("downloads")
            }
        s.logs.prefs.registerOnSharedPreferenceChangeListener(listener)
        onDispose { s.logs.prefs.unregisterOnSharedPreferenceChangeListener(listener) }
    }
    var previous by remember { mutableStateOf(emptyList<LogSource>()) }
    LaunchedEffect(s) { previous = s.logs.previousImports() }
    val local = downloads + previous
    val onLogsPage = s.tab == Tab.Logs
    var runs by remember(s.cloud.optString("team")) { mutableStateOf<List<JSONObject>?>(null) }
    var showAll by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(local, s.cloud.optString("today"), s.cloud.optJSONArray("days")?.toString()) {
        runs =
            try {
                val input =
                    JSONArray(
                        local.map {
                            json("name" to it.name, "path" to it.uri.toString(), "size" to it.size)
                        }
                    )
                (s.library.call("recentRuns", input) as JSONArray).objects()
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                emptyList()
            }
    }
    if (!onLogsPage && s.live == null) {
        Item(
            "Connect to robot",
            s.connectionTarget,
            leading = { Icon(Icons.Default.Sensors, null) },
        ) {
            s.connecting = true
        }
    }
    if (s.recent.isNotEmpty()) {
        Section("Recently opened")
        for (file in s.recent.take(5)) {
            Item(file.name, leading = { Icon(Icons.Default.Description, null) }) { s.open { file } }
        }
    }
    val all = runs.orEmpty()
    if (runs == null || all.isNotEmpty()) {
        if (!showAll) Section("Recent runs")
        if (runs == null)
            repeat(3) {
                Box(
                    Modifier.padding(12.dp)
                        .fillMaxWidth(0.7f)
                        .height(32.dp)
                        .background(
                            MaterialTheme.colorScheme.surfaceContainerHighest,
                            MaterialTheme.shapes.small,
                        )
                )
            }
        val sections =
            if (showAll) all.groupBy { it.getString("section") } else mapOf("" to all.take(5))
        for ((section, shown) in sections) {
            if (showAll) Section(section)
            shown.forEachIndexed { index, run ->
                RunItem(
                    run,
                    index to shown.size,
                    date = if (showAll) null else run.getString("shortDate"),
                ) {
                    s.openRun(run.rows("logs"), local)
                }
            }
        }
        if (all.size > 5 && !showAll) {
            TextButton(
                {
                    if (onLogsPage) showAll = true
                    else {
                        s.teamLogs = false
                        s.selectTab(Tab.Logs, wide = false)
                    }
                },
                ButtonDefaults.shapes(),
            ) {
                Text("See all")
            }
        }
    }
    if (onLogsPage && previous.isNotEmpty()) {
        Section("On this device")
        var deleting by remember { mutableStateOf<LogSource?>(null) }
        for (file in previous) key(file.uri) {
            val menu = remember { mutableStateOf(false) }
            val open = s.sources.values.any { it.uri == file.uri }
            Item(
                file.name,
                menu = menu,
                end = {
                    Menu(
                        "",
                        buildMap {
                            put("Share") { s.logs.share(checkNotNull(file.uri)) }
                            if (!open) put("Delete") { deleting = file }
                        },
                        menu = menu,
                    )
                },
            ) {
                s.open { file }
            }
        }
        deleting?.let { file ->
            Confirm("Delete ${file.name} from this device?", "Delete", { deleting = null }) {
                s.mutate {
                    check(s.sources.values.none { it.uri == file.uri }) {
                        "Close this log before deleting it."
                    }
                    s.logs.deletePrivate(file)
                    s.recent = s.logs.references("recent")
                    previous = previous - file
                }
            }
        }
    }
}
