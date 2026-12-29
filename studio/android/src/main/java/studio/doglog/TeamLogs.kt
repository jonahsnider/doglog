package studio.doglog

import android.content.SharedPreferences
import android.icu.text.Collator
import android.icu.text.RuleBasedCollator
import android.net.Uri
import android.text.format.Formatter
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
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
        if (loading) LinearWavyProgressIndicator(Modifier.fillMaxWidth())
        if (!folder.isNullOrEmpty()) Section(folder)
        LazyColumn(state = list, contentPadding = PaddingValues(vertical = 12.dp)) {
            if (folder == null) runs(s, query) else files(s, folder, query)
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

private fun LazyListScope.runs(s: Session, query: String) {
    var found = false
    for (day in s.cloud.rows("days")) {
        val date = day.getString("date")
        val runs =
            day.rows("runs").filter { run ->
                date.contains(query, true) ||
                    (!run.isNull("matchCode") && !run.isNull("event") &&
                        "${run.getString("matchCode")} ${run.getString("event")}".contains(query, true)) ||
                    listOf("match", "event", "time", "date").any {
                        !run.isNull(it) && run.getString(it).contains(query, true)
                    } ||
                    run.rows("logs").any { it.getString("name").contains(query, true) }
            }
        if (runs.isEmpty()) continue
        found = true
        item { Section(date) }
        items(runs, key = { it.getString("id") }) { run ->
            val logs = run.rows("logs")
            val match = run.optString("matchCode").takeUnless { run.isNull("matchCode") }
            val time = run.optString("time").takeUnless { run.isNull("time") }
            val title = match ?: time ?: logs.first().getString("name")
            val event = match?.let { (run.opt("event") as? String).orEmpty() }
            val detail =
                listOfNotNull(
                        time.takeIf { match != null },
                        run.optString("length").takeUnless { run.isNull("length") },
                        run.getString("files"),
                    )
                    .filter { it.isNotEmpty() }
                    .joinToString("\u2003")
            if (logs.size == 1) {
                Item(
                    title,
                    detail,
                    detailLines = Int.MAX_VALUE,
                    end = { DownloadLog(s, logs.single()) },
                    secondaryTitle = event,
                ) {
                    s.openRun(logs)
                }
            } else {
                var expanded by rememberSaveable { mutableStateOf(false) }
                Item(
                    title,
                    detail,
                    detailLines = Int.MAX_VALUE,
                    secondaryTitle = event,
                    end = {
                        Icon(
                            if (expanded) Icons.Default.KeyboardArrowUp
                            else Icons.Default.KeyboardArrowDown,
                            if (expanded) "Collapse run" else "Expand run",
                        )
                    },
                ) {
                    expanded = !expanded
                }
                if (expanded) {
                    Column(Modifier.padding(start = 16.dp)) {
                        Item("Open all logs") { s.openRun(logs) }
                        for (log in logs) LogFile(s, log)
                    }
                }
            }
        }
    }
    if (!found)
        item {
            Text(
                if (query.isEmpty()) "No runs yet" else "No matching runs",
                Modifier.padding(12.dp),
            )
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

private val fileOrder by lazy {
    (Collator.getInstance() as RuleBasedCollator)
        .apply { numericCollation = true }
        .freeze()
        .reversed()
}

private fun LazyListScope.files(s: Session, folder: String, query: String) {
    val (folders, logs) = teamFilesIn(s.teamFiles(), folder, query) { it.getString("path") }
    items(folders.sortedWith(fileOrder)) { name ->
        Item(name, end = { Icon(Icons.Default.Folder, "Folder") }) {
            val path = if (folder.isEmpty()) name else "$folder/$name"
            s.teamFolder = path
            if (s.cloud.optBoolean("hasOlder"))
                s.launch { s.library.call("linked", "/logs/" + Uri.encode(path, "/")) }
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

@Composable
private fun LogFile(s: Session, log: JSONObject, showPath: Boolean = false) {
    Item(
        log.getString(if (showPath) "path" else "name"),
        Formatter.formatFileSize(s.activity, log.getLong("size")),
        end = { DownloadLog(s, log) },
    ) {
        s.open { s.logs.receive(s.library, log) }
    }
}

@Composable
private fun DownloadLog(s: Session, log: JSONObject) {
    IconButton({ s.download { s.logs.receive(s.library, log) } }) {
        Icon(Icons.Default.Download, "Download ${log.getString("name")}")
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
        var previousSection: String? = null
        for (run in if (showAll) all else all.take(5)) {
            val section = run.getString("section")
            if (showAll && section != previousSection) Section(section)
            previousSection = section
            val logs = run.rows("logs")
            val match = run.optString("matchCode").takeUnless { run.isNull("matchCode") }
            val time = run.optString("time").takeUnless { run.isNull("time") }
            val title = match ?: time ?: logs.first().getString("name")
            val event = match?.let { (run.opt("event") as? String).orEmpty() }
            val length = run.optString("length").takeUnless { run.isNull("length") }
            val matchTime = time.takeIf { match != null }
            val top = if (showAll) length else run.getString("shortDate")
            val bottom = if (showAll) matchTime else matchTime ?: length
            val stacked = LocalDensity.current.fontScale >= 1.3f
            val detail =
                listOfNotNull(
                        run.getString("files").takeIf { it.isNotEmpty() },
                        length.takeIf { !showAll && matchTime != null },
                        top.takeIf { stacked },
                        bottom.takeIf { stacked },
                    )
                    .joinToString("\u2003")
            Item(
                title,
                detail,
                detailLines = Int.MAX_VALUE,
                secondaryTitle = event,
                end =
                    if (stacked || (top == null && bottom == null)) null
                    else
                        ({
                            Column(horizontalAlignment = Alignment.End) {
                                if (top != null)
                                    Text(top, style = MaterialTheme.typography.bodyMedium)
                                if (bottom != null)
                                    Text(bottom, style = MaterialTheme.typography.bodyMedium)
                            }
                        }),
            ) {
                s.openRun(logs, local)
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
