package studio.doglog

import android.net.Uri
import android.text.format.Formatter
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import org.json.JSONObject

@Composable
fun TeamLogs(s: Session) {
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
                    listOf("match", "event", "time").any {
                        !run.isNull(it) && run.getString(it).contains(query, true)
                    } ||
                    run.rows("logs").any { it.getString("name").contains(query, true) }
            }
        if (runs.isEmpty()) continue
        found = true
        item { Section(date) }
        items(runs, key = { it.getString("id") }) { run ->
            val logs = run.rows("logs")
            val match = run.optString("match").takeUnless { run.isNull("match") }
            val time = run.optString("time").takeUnless { run.isNull("time") }
            val title = match ?: time ?: logs.first().getString("name")
            val detail =
                listOfNotNull(
                        time.takeIf { match != null },
                        if (logs.size == 1)
                            logs.first().getString("name").takeUnless { it == title }
                        else "${logs.size} logs",
                    )
                    .joinToString(" · ")
            if (logs.size == 1) {
                Item(title, detail) { s.openRun(logs) }
            } else {
                var expanded by rememberSaveable { mutableStateOf(false) }
                Item(
                    title,
                    detail,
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

private fun LazyListScope.files(s: Session, folder: String, query: String) {
    val prefix = if (folder.isEmpty()) "" else "$folder/"
    val folders = sortedSetOf<String>()
    val logs =
        s.teamFiles().filter { file ->
            val path = file.getString("path")
            if (!path.startsWith(prefix)) return@filter false
            val relative = path.removePrefix(prefix)
            if (query.isNotEmpty()) return@filter relative.contains(query, true)
            if ('/' !in relative) return@filter true
            folders.add(relative.substringBefore('/'))
            false
        }
    items(folders.toList()) { name ->
        Item(name, end = { Icon(Icons.Default.Folder, "Folder") }) {
            val path = prefix + name
            s.teamFolder = path
            if (s.cloud.optBoolean("hasOlder"))
                s.launch { s.library.call("linked", "/logs/" + Uri.encode(path, "/")) }
        }
    }
    items(logs.sortedBy { it.getString("path") }, key = { it.getString("id") }) {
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
    ) {
        s.open { s.logs.receive(s.library, log) }
    }
}
