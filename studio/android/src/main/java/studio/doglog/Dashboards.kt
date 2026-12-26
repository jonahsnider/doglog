package studio.doglog

import android.content.ClipData
import android.content.ClipboardManager
import android.graphics.BitmapFactory
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.LocalPinnableContainer
import androidx.compose.ui.layout.PinnableContainer
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.core.content.edit
import java.io.File
import kotlinx.coroutines.*
import org.json.*

@Composable
fun CreateMenu(s: Session) {
    var menu by remember { mutableStateOf(false) }
    var folder by remember { mutableStateOf(false) }
    Box {
        IconButton({ menu = true }, IconButtonDefaults.shapes()) {
            Icon(Icons.Default.Add, "Create")
        }
        ActionMenu(menu, { menu = false }) {
            DropdownMenuItem(
                shape = MenuDefaults.leadingItemShape,
                text = { Text("New dashboard") },
                onClick = {
                    menu = false
                    s.change("create") { s.home(it) }
                },
            )
            DropdownMenuItem(
                shape =
                    if (s.cloud.optBoolean("reopen")) MenuDefaults.middleItemShape
                    else MenuDefaults.trailingItemShape,
                text = { Text("New folder") },
                onClick = {
                    menu = false
                    folder = true
                },
            )
            if (s.cloud.optBoolean("reopen"))
                DropdownMenuItem(
                    shape = MenuDefaults.trailingItemShape,
                    text = { Text("Reopen closed dashboard") },
                    onClick = {
                        menu = false
                        s.change("reopen") { if (it != null) s.home(it) }
                    },
                )
        }
    }
    if (folder)
        Prompt("Folder name", "", "Create", { folder = false }) { s.change("folder", value = it) }
}

@Composable
fun DashboardMenu(
    s: Session,
    row: JSONObject,
    menu: MutableState<Boolean> = remember { mutableStateOf(false) },
    edit: ((JSONObject) -> Unit)? = null,
) {
    var prompt by remember(row.getString("id")) { mutableStateOf("") }
    val folder = row.optBoolean("folder")
    var formula by remember { mutableStateOf<JSONObject?>(null) }
    val locked = row.optBoolean("locked")
    val scope = s.cloud.optString("shareScope")
    val actions =
        buildMap<String, () -> Unit> {
            if (edit != null && !locked) put("Edit dashboard") { prompt = "Edit dashboard" }
            put("Rename") { prompt = "Rename" }
            put(if (locked) "Unlock" else "Lock") { s.change("lock", row, (!locked).toString()) }
            if (!folder) {
                put("Duplicate") { s.change("duplicate", row) { s.home(it) } }
                put("Notes") { prompt = "Notes" }
                if (!locked && s.selected == row.getString("id")) {
                    put("New computed entry") { formula = JSONObject() }
                    for (entry in row.rows("computed")) put("Edit " + entry.getString("name")) {
                        formula = entry
                    }
                }
                if (!locked && row.optBoolean("undo")) put("Undo") { s.change("undo", row) }
                if (!locked && row.optBoolean("redo")) put("Redo") { s.change("redo", row) }
                if (row.optString("scope").startsWith("cloud:"))
                    put("Copy link") {
                        s.copy("https://doglog.studio/shared/" + row.getString("id"))
                    }
            }
            if (!row.has("scope") && scope.isNotBlank())
                put(if (scope.startsWith("cloud:")) "Share with team" else "Share on robot") {
                    prompt = "Share"
                }
            if (row.has("scope")) put("Stop sharing") { prompt = "Stop sharing" }
            if (!row.has("scope"))
                for (parent in
                    s.dashboards.filter {
                        it.optBoolean("folder") &&
                            !it.has("scope") &&
                            it.getString("id") != row.getString("id")
                    }) {
                    put("Move to " + parent.getString("title")) {
                        s.change("move", row, parent = parent.getString("id"))
                    }
                }
            if (row.has("parent")) put("Move to top level") { s.change("move", row) }
            put("Close") { prompt = "Close" }
        }
    Menu("", actions, menu = menu)
    formula?.let { FormulaEditor(s, row, it) { formula = null } }
    val dismiss = { prompt = "" }
    when (prompt) {
        "Edit dashboard" -> if (edit != null && !locked) DashboardEditor(s, row, dismiss, edit)
        "Rename" ->
            Prompt("Rename", row.getString("title"), "Save", dismiss) {
                s.change("rename", row, it)
            }
        "Notes" ->
            Prompt("Notes", row.optString("notes"), "Save", dismiss, true) {
                s.change("notes", row, it, previous = row.optString("notes"))
            }
        "Share" ->
            Confirm(
                "Share ${row.getString("title")} with everyone on this ${if(scope.startsWith("cloud:")) "team" else "robot"}?",
                "Share",
                dismiss,
            ) {
                s.change("share", row, target = scope)
            }
        "Stop sharing" ->
            Confirm("Remove the shared copy for everyone?", "Stop sharing", dismiss) {
                s.change("unshare", row)
            }
        "Close" ->
            Confirm(
                buildString {
                    append("Close ${row.getString("title")}?")
                    if (folder) append(" This closes all dashboards in the folder.")
                    if (row.has("scope")) append(" This removes it for everyone with access.")
                },
                "Close",
                dismiss,
            ) {
                s.change("close", row)
            }
    }
}

@Composable
private fun SourceSample(index: Int) {
    val color = LocalContentColor.current
    Canvas(Modifier.size(26.dp, 12.dp)) {
        val pattern =
            when (index % 4) {
                1 -> floatArrayOf(6f, 4f)
                2 -> floatArrayOf(1.5f, 3f)
                3 -> floatArrayOf(8f, 3f, 1.5f, 3f)
                else -> null
            }
        drawLine(
            color,
            Offset(0f, center.y),
            Offset(size.width, center.y),
            2.dp.toPx(),
            pathEffect =
                pattern?.let {
                    androidx.compose.ui.graphics.PathEffect.dashPathEffect(
                        FloatArray(it.size) { i -> it[i] * density }
                    )
                },
        )
    }
    Text(
        (index + 1).toString(),
        Modifier.padding(start = 6.dp),
        style = MaterialTheme.typography.labelMedium,
    )
}

@Composable
fun Source(s: Session, row: JSONObject, live: Boolean = false, line: Int? = null) {
    val id = if (live) "live" else row.getString("id")
    val hidden = row.optBoolean("hidden")
    var confirm by remember { mutableStateOf(false) }
    val menu = remember(id) { mutableStateOf(false) }
    val title = if (live) row.getString("host") else s.sources[id]?.name.orEmpty()
    Item(
        title,
        when {
            hidden -> "Hidden"
            live -> row.optString("status").replaceFirstChar { it.uppercase() }
            line == 0 -> "Time base"
            else -> ""
        },
        leading = {
            Icon(
                when {
                    hidden -> Icons.Default.VisibilityOff
                    live -> Icons.Default.Sensors
                    else -> Icons.Default.Description
                },
                null,
            )
        },
        menu = menu,
        end = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (line != null) SourceSample(line)
                Menu(
                    "",
                    menu = menu,
                    actions =
                        buildMap {
                            put(if (hidden) "Show" else "Hide") { s.source("toggle", id) }
                            put("Show only this source") { s.source("solo", id) }
                            if (live) {
                                if (row.optString("status") == "disconnected")
                                    put("Reconnect") { s.source("reconnect", id) }
                                else put("Disconnect") { s.source("disconnect", id) }
                                put("Save recording") {
                                    s.mutate {
                                        s.logs.receive(s.viewer)
                                        s.refresh()
                                    }
                                }
                            } else {
                                put("Move to top") { s.source("move", id) }
                                s.sources[id]
                                    ?.takeIf { it.parent != null }
                                    ?.let { file -> put("Share") { s.logs.share(file) } }
                            }
                            put("Close") { if (live) confirm = true else s.source("close", id) }
                        },
                )
            }
        },
    ) {
        s.source("toggle", id)
    }
    if (confirm)
        Confirm(
            "Close this session and delete the unsaved recording?",
            "Close",
            { confirm = false },
        ) {
            s.source("close", id)
        }
}

@Composable
fun AddSourceMenu(s: Session, toolbar: Boolean = false) {
    val picker =
        rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
            uris.forEach { uri -> s.open { s.logs.import(uri) } }
        }
    Menu(
        "Add a source",
        buildMap {
            put("Open log") { picker.launch(arrayOf("*/*")) }
            put("Open from URL…") { s.pendingUrl = "" }
            if (s.live == null) {
                put("Connect to robot") { s.connecting = true }
                for (robot in s.cloud.rows("robots")) if (robot.optBoolean("available"))
                    put("Connect to " + robot.getString("name")) {
                        s.connect(robot.getString("host"))
                    }
            }
            put("Try sample log") { s.open { File(sample) } }
        },
        icon = if (toolbar) Icons.Default.FolderOpen else null,
        rowIcon = if (toolbar) null else Icons.Default.Add,
    )
}

private fun JSONObject.folderKey() = opt("scope") to opt("parent")

private enum class DropPosition {
    Before,
    Inside,
    After,
}

private data class DashboardDrop(val key: String, val position: DropPosition)

private fun LazyListState.dashboardDrop(
    row: JSONObject,
    point: Offset,
    byId: Map<String, JSONObject>,
): DashboardDrop? {
    if (
        point.x !in 0f..layoutInfo.viewportSize.width.toFloat() ||
            point.y !in 0f..layoutInfo.viewportSize.height.toFloat()
    )
        return null
    val y = point.y
    val hit =
        layoutInfo.visibleItemsInfo.firstOrNull { y >= it.offset && y < it.offset + it.size }
            ?: return null
    val key = hit.key as? String ?: return null
    val header = if (row.has("scope")) "Shared" else "Dashboards"
    if (key == header && row.has("parent")) return DashboardDrop(key, DropPosition.Inside)
    val target = byId[key] ?: return null
    if (row.opt("scope") != target.opt("scope")) return null
    var ancestor: JSONObject? = target
    while (ancestor != null) {
        if (ancestor == row) return null
        ancestor = byId[ancestor.optString("parent")]
    }
    val fraction = (y - hit.offset) / hit.size
    val position =
        when {
            target.optBoolean("folder") && fraction in 0.2f..0.8f -> DropPosition.Inside
            fraction in 0.4f..0.6f ->
                if (byId.values.first { it == target || it == row } == target) DropPosition.Before
                else DropPosition.After
            fraction < 0.5f -> DropPosition.Before
            else -> DropPosition.After
        }
    return DashboardDrop(key, position)
}

@Composable
private fun Modifier.dropIndicator(position: DropPosition?): Modifier {
    val color = MaterialTheme.colorScheme.primary
    if (position == null) return this
    if (position == DropPosition.Inside)
        return background(MaterialTheme.colorScheme.primaryContainer, MaterialTheme.shapes.medium)
    return drawBehind {
        val y = if (position == DropPosition.Before) 0f else size.height
        drawLine(color, Offset(0f, y), Offset(size.width, y), 3.dp.toPx())
    }
}

@Composable
private fun DashboardHandle(
    row: JSONObject,
    siblings: List<JSONObject>,
    move: (JSONObject, JSONObject?) -> Unit,
    drag: Modifier,
) {
    val index = siblings.indexOf(row)
    Icon(
        Icons.Default.DragHandle,
        "Reorder " + row.getString("title"),
        drag
            .semantics {
                customActions = buildList {
                    if (index > 0)
                        add(
                            CustomAccessibilityAction("Move up") {
                                move(row, siblings.getOrNull(index - 2))
                                true
                            }
                        )
                    if (index < siblings.lastIndex)
                        add(
                            CustomAccessibilityAction("Move down") {
                                move(row, siblings[index + 1])
                                true
                            }
                        )
                }
            }
            .padding(12.dp),
    )
}

@Composable
fun DashboardList(s: Session) {
    var query by rememberSaveable { mutableStateOf("") }
    var collapsed by rememberSaveable { mutableStateOf(setOf<String>()) }
    val rows = s.dashboards
    val list = rememberLazyListState()
    val byId = remember(rows) { rows.associateBy { it.getString("id") } }
    val groups = remember(rows) { rows.groupBy { it.folderKey() } }
    val scopes = remember(rows) { rows.groupingBy { it.opt("scope") }.eachCount() }
    var dragging by remember { mutableStateOf<String?>(null) }
    var listCoordinates by remember { mutableStateOf<LayoutCoordinates?>(null) }
    var pointer by remember { mutableStateOf(Offset.Zero) }
    val source = dragging?.let(byId::get)
    val drop = source?.let { list.dashboardDrop(it, pointer, byId) }
    val edge = with(LocalDensity.current) { 48.dp.toPx() }
    LaunchedEffect(source != null) {
        if (source == null) return@LaunchedEffect
        while (isActive) {
            withFrameNanos {}
            val y = pointer.y
            val bottom = list.layoutInfo.viewportEndOffset
            val scroll =
                when {
                    y < edge -> y - edge
                    y > bottom - edge -> y - bottom + edge
                    else -> 0f
                }
            if (scroll != 0f) list.scrollBy(scroll.coerceIn(-edge, edge) / 6)
        }
    }
    LaunchedEffect(drop) {
        if (drop?.position == DropPosition.Inside && drop.key in collapsed) {
            delay(650)
            collapsed = collapsed - drop.key
        }
    }
    fun move(row: JSONObject, after: JSONObject?) {
        s.change("move", row, parent = row.opt("parent") as? String, after = after?.getString("id"))
    }
    val finish by rememberUpdatedState {
        val row = dragging?.let(byId::get)
        dragging = null
        val destination = row?.let { list.dashboardDrop(it, pointer, byId) }
        if (row != null && destination != null) {
            val target = byId[destination.key]
            if (destination.position == DropPosition.Inside) {
                val parent = target?.getString("id")
                if (parent != null) collapsed = collapsed - parent
                s.change("move", row, parent = parent)
            } else if (target != null) {
                val after =
                    if (destination.position == DropPosition.After) target
                    else
                        rows
                            .takeWhile { it != target }
                            .lastOrNull { it != row && it.folderKey() == target.folderKey() }
                s.change(
                    "move",
                    row,
                    parent = target.opt("parent") as? String,
                    after = after?.getString("id"),
                )
            }
        }
    }
    @Composable
    fun dragHandle(id: String): Modifier {
        val pin = LocalPinnableContainer.current
        var coordinates by remember { mutableStateOf<LayoutCoordinates?>(null) }
        return Modifier.onGloballyPositioned { coordinates = it }
            .pointerInput(id, pin) {
                var handle: PinnableContainer.PinnedHandle? = null
                fun release() {
                    handle?.release()
                    handle = null
                    if (dragging == id) dragging = null
                }
                try {
                    detectDragGestures(
                        onDragStart = {
                            dragging = id
                            handle = pin?.pin()
                        },
                        onDragEnd = {
                            finish()
                            release()
                        },
                        onDragCancel = ::release,
                    ) { change, _ ->
                        change.consume()
                        val origin = listCoordinates
                        val handleCoordinates = coordinates
                        if (origin != null && handleCoordinates != null)
                            pointer = origin.localPositionOf(handleCoordinates, change.position)
                    }
                } finally {
                    release()
                }
            }
    }
    Box {
        LazyColumn(
            Modifier.onGloballyPositioned { listCoordinates = it },
            state = list,
            contentPadding = PaddingValues(horizontal = 12.dp),
        ) {
            item {
                Section("Sources")
                val live = s.live
                val sources = listOfNotNull(live) + s.snapshot.rows("sources")
                val visible =
                    sources
                        .filterNot { it.optBoolean("hidden") }
                        .sortedBy { it.optBoolean("waitingForData") }
                for (row in sources) {
                    val line = visible.indexOf(row).takeIf { visible.size > 1 && it >= 0 }
                    Source(s, row, row === live, line)
                }
                AddSourceMenu(s)
                HorizontalDivider()
            }
            if (s.dashboards.isNotEmpty())
                item {
                    ListSearch(
                        query,
                        { query = it },
                        "Search dashboards",
                        Modifier.padding(top = 12.dp),
                    )
                }
            if (
                query.isNotBlank() &&
                    s.dashboards.none { it.getString("title").contains(query.trim(), true) }
            )
                item { Text("No matching dashboards", Modifier.padding(16.dp)) }
            val skipped = mutableSetOf<String>()
            var group = ""
            for (row in rows) {
                val id = row.getString("id")
                if (!row.getString("title").contains(query.trim(), true)) continue
                if (query.isBlank() && row.optString("parent") in skipped) {
                    skipped.add(id)
                    continue
                }
                val title = if (row.has("scope")) "Shared" else "Dashboards"
                if (group != title) {
                    group = title
                    item(key = title) {
                        Box(
                            Modifier.fillMaxWidth()
                                .dropIndicator(drop?.takeIf { it.key == title }?.position)
                        ) {
                            Section(title)
                        }
                    }
                }
                if (id in collapsed) skipped.add(id)
                item(key = id) {
                    val siblings = groups.getValue(row.folderKey())
                    val movable = query.isBlank() && scopes.getValue(row.opt("scope")) > 1
                    val draggingRow = dragging == id
                    Box(
                        Modifier.fillMaxWidth()
                            .animateItem()
                            .dropIndicator(drop?.takeIf { it.key == id }?.position)
                            .graphicsLayer { alpha = if (draggingRow) 0.45f else 1f }
                    ) {
                        val menu = remember { mutableStateOf(false) }
                        val folder = row.optBoolean("folder")
                        val selected = s.preview == null && s.selected == id
                        val titleLabel: @Composable () -> Unit = {
                            Text(
                                row.getString("title"),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        val leading: @Composable () -> Unit = {
                            if (folder)
                                Icon(
                                    if (id in collapsed) Icons.Default.Folder
                                    else Icons.Default.FolderOpen,
                                    null,
                                )
                            else WidgetIcon(row.optString("mainWidget"))
                        }
                        val modifier =
                            Modifier.padding(start = (row.optInt("depth").coerceAtMost(6) * 12).dp)
                        val onClick = {
                            if (folder)
                                collapsed = if (id in collapsed) collapsed - id else collapsed + id
                            else s.home(id)
                        }
                        val trailing: @Composable () -> Unit = {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                if (!folder && row.optBoolean("locked"))
                                    Icon(Icons.Default.Lock, "Locked")
                                DashboardMenu(s, row, menu)
                                if (movable) DashboardHandle(row, siblings, ::move, dragHandle(id))
                            }
                        }
                        val colors = ListItemDefaults.colors(containerColor = Color.Transparent)
                        if (folder)
                            ListItem(
                                onClick = onClick,
                                onLongClick = { menu.value = true },
                                modifier =
                                    modifier.semantics {
                                        stateDescription =
                                            if (id in collapsed) "Collapsed" else "Expanded"
                                    },
                                leadingContent = leading,
                                trailingContent = trailing,
                                colors = colors,
                                content = titleLabel,
                            )
                        else
                            ListItem(
                                selected = selected,
                                onClick = onClick,
                                onLongClick = { menu.value = true },
                                modifier = modifier,
                                leadingContent = leading,
                                trailingContent = trailing,
                                colors = colors,
                                content = titleLabel,
                            )
                    }
                }
            }
        }
        if (source != null) {
            ElevatedCard(
                Modifier.align(Alignment.TopEnd).offset {
                    IntOffset(-edge.toInt(), (pointer.y - edge).toInt())
                }
            ) {
                Text(
                    source.getString("title"),
                    Modifier.padding(12.dp),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

@Composable
fun EntryBrowser(s: Session, short: Boolean, dismiss: () -> Unit) {
    val list = rememberLazyListState()
    var query by rememberSaveable { mutableStateOf("") }
    var expanded by rememberSaveable { mutableStateOf(setOf<String>()) }
    var collapsedResults by rememberSaveable(query) { mutableStateOf(setOf<String>()) }
    val searching = query.isNotBlank()
    var pins by remember { mutableStateOf(s.prefs.getStringSet("pins", emptySet()).orEmpty()) }
    var hidden by remember { mutableStateOf(s.prefs.getStringSet("hidden", emptySet()).orEmpty()) }
    var shown by remember { mutableStateOf(s.prefs.getStringSet("shown", emptySet()).orEmpty()) }
    fun move(path: String, destination: EntrySection) {
        pins = if (destination == EntrySection.Pinned) pins + path else pins - path
        hidden = if (destination == EntrySection.Hidden) hidden + path else hidden - path
        shown =
            if (destination == EntrySection.Main && hiddenByDefault(path)) shown + path
            else shown - path
        s.prefs.edit {
            putStringSet("pins", pins)
            putStringSet("hidden", hidden)
            putStringSet("shown", shown)
        }
    }
    fun toggle(key: String) {
        if (searching)
            collapsedResults =
                if (key in collapsedResults) collapsedResults - key else collapsedResults + key
        else expanded = if (key in expanded) expanded - key else expanded + key
    }
    val entries =
        remember(s.snapshot) {
            s.snapshot.rows("entries").associateBy { it.getString("name") }.toSortedMap()
        }
    val tree =
        remember(entries, query, hidden, pins, shown) {
            val matches =
                matchingEntries(entries.keys, query) { name ->
                    entries.getValue(name).optString("searchType", "")
                }
            EntryTree(matches, pins, hidden, shown)
        }
    val toggled = if (searching) collapsedResults else expanded
    val visible = remember(tree, toggled) { tree.rows(toggled, searching).groupBy { it.section } }
    var values by remember { mutableStateOf(JSONObject()) }
    val visibleNames by
        remember(list) {
            derivedStateOf {
                list.layoutInfo.visibleItemsInfo.mapNotNull {
                    (it.key as? String)
                        ?.takeIf { key -> key.startsWith("entry:") }
                        ?.removePrefix("entry:")
                }
            }
        }
    LaunchedEffect(visibleNames, s.snapshot) {
        if (visibleNames.isNotEmpty())
            snapshotFlow { s.playback }
                .collect {
                    s.attempt {
                        values = s.viewer.call("entryValues", JSONArray(visibleNames)) as JSONObject
                    }
                }
    }
    var adding by remember { mutableStateOf<JSONObject?>(null) }
    var details by remember { mutableStateOf("") }
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp)) {
        Row(
            Modifier.fillMaxWidth().padding(top = if (short) 8.dp else 0.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (short)
                IconButton(dismiss, IconButtonDefaults.shapes()) {
                    Icon(Icons.Default.KeyboardArrowDown, "Close entries")
                }
            if (short && entries.isNotEmpty())
                ListSearch(query, { query = it }, "Search entries", Modifier.weight(1f))
            else
                Text(
                    "Entries",
                    Modifier.weight(1f).padding(start = 4.dp),
                    style = MaterialTheme.typography.titleLarge,
                )
            if (!short)
                IconButton(dismiss, IconButtonDefaults.shapes()) {
                    Icon(Icons.Default.Close, "Close entries")
                }
        }
        if (entries.isEmpty()) {
            val live = s.live
            val sources = listOfNotNull(live) + s.snapshot.rows("sources")
            when {
                sources.isEmpty() -> OpenButtons(s)
                sources.all { it.optBoolean("hidden") } -> {
                    Section("All sources hidden")
                    LazyColumn { items(sources) { source -> Source(s, source, source === live) } }
                }
                live != null &&
                    !live.optBoolean("hidden") &&
                    live.optString("status") != "disconnected" -> {
                    Section("Waiting for data")
                    Source(s, live, true)
                }
                else -> Text("No entries yet", Modifier.padding(16.dp))
            }
            return
        }
        if (!short) ListSearch(query, { query = it }, "Search entries")
        LaunchedEffect(query) { if (query.isNotEmpty()) list.scrollToItem(0) }
        LazyColumn(Modifier.fillMaxSize(), state = list) {
            if (tree.roots.values.all { it.isEmpty() })
                item { Text("No matching entries", Modifier.padding(12.dp)) }
            for (section in EntrySection.entries) {
                if (tree.roots.getValue(section).isEmpty()) continue
                if (section == EntrySection.Pinned) item { Section("Pinned") }
                if (section == EntrySection.Hidden)
                    item {
                        HorizontalDivider()
                        Item(
                            "Hidden",
                            end = {
                                Icon(
                                    if (searching != ("Hidden" in toggled))
                                        Icons.Default.KeyboardArrowUp
                                    else Icons.Default.KeyboardArrowDown,
                                    null,
                                )
                            },
                        ) {
                            toggle("Hidden")
                        }
                    }
                items(
                    visible[section].orEmpty(),
                    key = { node -> node.name?.let { "entry:$it" } ?: node.key },
                ) { node ->
                    val path = node.path
                    val entry = node.name?.let(entries::get)
                    val name = node.name ?: path
                    val label =
                        if (section == EntrySection.Pinned && node.depth == 0) path
                        else path.substringAfterLast('/').ifEmpty { "/" }
                    val pinned = path in pins
                    val hiddenHere =
                        !pinned && (path in hidden || (path !in shown && hiddenByDefault(path)))
                    val open = searching != (node.key in toggled)
                    val actions =
                        buildMap<String, () -> Unit> {
                            if (entry != null) {
                                put("Details") {
                                    s.launch {
                                        val d =
                                            s.viewer.call("entryDetails", name) as? JSONObject
                                                ?: return@launch
                                        details =
                                            "$name\n${d.getString("type")}\n${d.getInt("samples")} samples\n" +
                                                d.getJSONObject("metadata").toString(2)
                                    }
                                }
                                put("Add to dashboard") { adding = entry }
                                put("Copy path") { s.copy(name) }
                                put("Copy value") {
                                    s.launch {
                                        (s.viewer.call("entryValueForCopy", name) as? String)?.let(
                                            s::copy
                                        )
                                    }
                                }
                            }
                            put(if (pinned) "Unpin" else "Pin") {
                                move(path, if (pinned) EntrySection.Main else EntrySection.Pinned)
                            }
                            if (section != EntrySection.Hidden || hiddenHere)
                                put(if (hiddenHere) "Unhide" else "Hide") {
                                    move(
                                        path,
                                        if (hiddenHere) EntrySection.Main else EntrySection.Hidden,
                                    )
                                }
                        }
                    val menu = remember { mutableStateOf(false) }
                    Box(Modifier.padding(start = (node.depth * 12).coerceAtMost(72).dp)) {
                        Item(
                            label,
                            if (entry == null) "" else values.optString(name, "—"),
                            leading =
                                if (entry == null) null
                                else {
                                    {
                                        WidgetIcon(
                                            entry.getString("widget"),
                                            modifier = Modifier.size(20.dp),
                                            tint = MaterialTheme.colorScheme.primary,
                                        )
                                    }
                                },
                            menu = if (node.contextOnly) null else menu,
                            end = {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    if (node.children.isNotEmpty())
                                        IconButton(
                                            { toggle(node.key) },
                                            IconButtonDefaults.shapes(),
                                        ) {
                                            Icon(
                                                if (open) Icons.Default.KeyboardArrowUp
                                                else Icons.Default.KeyboardArrowDown,
                                                if (open) "Collapse $label" else "Expand $label",
                                            )
                                        }
                                    if (!node.contextOnly) Menu("", actions, menu = menu)
                                }
                            },
                        ) {
                            if (entry != null) s.inspect(entry) else toggle(node.key)
                        }
                    }
                }
                if (
                    section == EntrySection.Pinned &&
                        tree.roots.getValue(EntrySection.Main).isNotEmpty()
                )
                    item { HorizontalDivider() }
            }
        }
    }
    adding?.let { entry -> AddToDashboard(s, entry) { adding = null } }
    if (details.isNotBlank())
        AlertDialog(
            { details = "" },
            confirmButton = {
                TextButton({ details = "" }, ButtonDefaults.shapes()) { Text("Done") }
            },
            text = { Text(details) },
        )
}

private fun JSONObject.acceptsWidget(type: String): Boolean {
    val types = getJSONArray("compatible")
    return (0 until types.length()).any { types.getString(it) == type }
}

private fun Session.entryLimit(type: String) =
    cloud.rows("widgets").first { it.getString("id") == type }.optInt("limit", Int.MAX_VALUE)

@Composable
private fun AddToDashboard(s: Session, entry: JSONObject, dismiss: () -> Unit) {
    val name = entry.getString("name")
    val widget = entry.getString("widget")
    AlertDialog(
        onDismissRequest = dismiss,
        title = { Text("Add to dashboard") },
        text = {
            LazyColumn {
                item {
                    Item("New dashboard") {
                        s.change("create", value = widget, entries = listOf(name)) { s.home(it) }
                        dismiss()
                    }
                }
                for (row in
                    s.dashboards.filter { !it.optBoolean("folder") && !it.optBoolean("locked") }) {
                    val panes = row.rows("panes")
                    val last = panes.lastOrNull() ?: continue
                    item {
                        Section(row.getString("title"))
                        if (
                            !last.has("type") || last.optBoolean("right") || last.optBoolean("down")
                        ) {
                            Item("New widget") {
                                s.change(
                                    if (last.has("type")) "split" else "widget",
                                    row,
                                    widget,
                                    last.getString("id"),
                                    listOf(name),
                                    direction = if (last.optBoolean("right")) "row" else "column",
                                ) {
                                    s.home(row.getString("id"))
                                }
                                dismiss()
                            }
                        }
                        panes.forEachIndexed { i, pane ->
                            val type = pane.optString("type")
                            val entries = pane.getJSONArray("entries")
                            if (
                                entry.acceptsWidget(type) &&
                                    entries.length() < s.entryLimit(type) &&
                                    (0 until entries.length()).none {
                                        entries.getString(it) == name
                                    }
                            ) {
                                val title =
                                    s.cloud
                                        .rows("widgets")
                                        .find { it.getString("id") == type }
                                        ?.getString("name")
                                Item("${i + 1}. $title") {
                                    s.change("add", row, type, pane.getString("id"), listOf(name)) {
                                        s.home(row.getString("id"))
                                    }
                                    dismiss()
                                }
                            }
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(dismiss, ButtonDefaults.shapes()) { Text("Cancel") } },
    )
}

private fun Session.copy(text: String) {
    activity
        .getSystemService(ClipboardManager::class.java)
        .setPrimaryClip(ClipData.newPlainText("DogLog", text))
}

class NotesDraft {
    var focusedPane by mutableStateOf<String?>(null)
    var text by mutableStateOf("")
    private var original = ""
    private var saving = false

    fun sync(notes: String) {
        if (!saving && (text == original || text == notes)) {
            original = notes
            text = notes
        }
    }

    fun save(s: Session, row: JSONObject) {
        if (saving || text == original) return
        saving = true
        val submitted = text
        var saved = false
        s.change("notes", row, submitted, previous = original) { saved = true }
            .invokeOnCompletion {
                saving = false
                if (saved) {
                    original = submitted
                    if (text != submitted) save(s, row)
                }
            }
    }
}

@Composable
fun Viewer(
    s: Session,
    row: JSONObject?,
    tablet: Boolean,
    notesDraft: NotesDraft,
    swipe: PaneSwipe,
    edit: (JSONObject) -> Unit,
) {
    val preview = s.preview
    val panes = row?.rows("panes").orEmpty()
    val index =
        panes.indexOfFirst { it.getString("id") == row?.optString("focus") }.coerceAtLeast(0)
    val pane = panes.getOrNull(index) ?: panes.firstOrNull()
    val id = pane?.getString("id") ?: "preview"
    val widget = preview?.getString("widget") ?: pane?.optString("widget").orEmpty()
    val locked = row?.optBoolean("locked") == true

    val choices = s.cloud.rows("widgets")
    Box(Modifier.fillMaxSize()) {
        val wide = tablet && row?.has("layout") == true
        val layout = if (wide) row!!.getString("layout") else ""
        val notes = pane?.optString("type") == "notepad"
        LaunchedEffect(
            row?.optString("id"),
            if (wide) layout else widget,
            if (wide) null else id,
            locked,
            row?.optJSONArray("computed")?.toString(),
        ) {
            if ((widget.isNotEmpty() && !notes) || wide)
                s.attempt {
                    val tree =
                        if (wide) JSONObject(layout)
                        else json("kind" to "pane", "id" to id, "widget" to JSONObject(widget))
                    s.viewer.call(
                        "show",
                        tree,
                        locked,
                        row?.opt("computed") ?: JSONArray(),
                        s.options,
                        row?.getString("id") ?: "preview",
                    )
                }
        }
        Column(Modifier.fillMaxSize()) {
            if (preview != null)
                Row(
                    Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Menu(
                        "Widget",
                        choices
                            .filter { choice -> preview.acceptsWidget(choice.getString("id")) }
                            .associate {
                                it.getString("name") to { s.inspect(preview, it.getString("id")) }
                            },
                    )
                    Button(
                        { s.change("savePreview", value = widget) { s.home(it) } },
                        ButtonDefaults.shapes(),
                    ) {
                        Text("Save dashboard")
                    }
                }
            Box(Modifier.weight(1f).fillMaxWidth().clipToBounds()) {
                val slide = !tablet && panes.size > 1 && !s.options.optBoolean("reduceMotion")
                Box(
                    if (slide)
                        Modifier.fillMaxSize().graphicsLayer {
                            translationX = -swipe.travel * size.width
                        }
                    else Modifier.fillMaxSize()
                ) {
                    when {
                        wide ->
                            BoxWithConstraints(Modifier.fillMaxSize()) {
                                Page(s.viewer)
                                val rects = row.rows("rects")
                                panes.forEachIndexed { i, panel ->
                                    if (panel.needsOverlay())
                                        key(panel.getString("id")) {
                                            val rect = rects[i]
                                            Surface(
                                                Modifier.absoluteOffset(
                                                        maxWidth * rect.fraction("x"),
                                                        maxHeight * rect.fraction("y"),
                                                    )
                                                    .size(
                                                        maxWidth * rect.fraction("width"),
                                                        maxHeight * rect.fraction("height"),
                                                    )
                                                    .padding(3.dp),
                                                shape = MaterialTheme.shapes.medium,
                                            ) {
                                                PaneContent(s, row, panel, notesDraft, edit)
                                            }
                                        }
                                }
                            }
                        pane != null && row != null && pane.needsOverlay() ->
                            PaneContent(s, row, pane, notesDraft, edit)
                        else -> Page(s.viewer)
                    }
                }
                if (slide && swipe.travel != 0f) PanePreview(s, panes, index, swipe)
                if (!wide && row != null && panes.size > 1) PaneMap(s, row, index, swipe)
            }
        }
    }
}

private fun JSONObject.needsEntries() =
    getJSONArray("entries").length() == 0 &&
        optString("type") in setOf("graph", "swerve", "histogram", "value", "console", "table")

fun JSONObject.needsOverlay() = !has("widget") || optString("type") == "notepad" || needsEntries()

@Composable
private fun PaneContent(
    s: Session,
    row: JSONObject,
    pane: JSONObject,
    notesDraft: NotesDraft,
    edit: (JSONObject) -> Unit,
) {
    val locked = row.optBoolean("locked")
    val id = pane.getString("id")
    val choices = s.cloud.rows("widgets")
    Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally) {
        if (pane.optString("type") == "notepad") {
            val notes = row.optString("notes")
            LaunchedEffect(notesDraft, notes) { notesDraft.sync(notes) }
            LaunchedEffect(notesDraft, notesDraft.text, s.foreground) {
                if (s.foreground) delay(400)
                notesDraft.save(s, row)
            }
            DisposableEffect(notesDraft, id) {
                onDispose {
                    if (notesDraft.focusedPane == id) notesDraft.focusedPane = null
                    notesDraft.save(s, row)
                }
            }
            BasicTextField(
                notesDraft.text,
                { notesDraft.text = it },
                Modifier.fillMaxSize()
                    .semantics { contentDescription = "Notes" }
                    .onFocusChanged {
                        if (it.isFocused) notesDraft.focusedPane = id
                        else if (notesDraft.focusedPane == id) {
                            notesDraft.focusedPane = null
                            notesDraft.save(s, row)
                        }
                    }
                    .padding(16.dp),
                textStyle =
                    MaterialTheme.typography.bodyLarge.copy(
                        color = LocalContentColor.current,
                        fontFamily = FontFamily.Monospace,
                    ),
                cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
            )
        } else if (!pane.has("widget") && !locked) {
            Text(
                "Add widget",
                Modifier.align(Alignment.CenterHorizontally).padding(8.dp),
                style = MaterialTheme.typography.titleLarge,
            )
            LazyVerticalGrid(
                columns = GridCells.Adaptive(154.dp),
                modifier = Modifier.align(Alignment.CenterHorizontally).widthIn(max = 416.dp),
                contentPadding = PaddingValues(16.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                items(choices) { choice ->
                    val type = choice.getString("id")
                    Card(
                        { s.change("widget", row, type, id) },
                        shape = MaterialTheme.shapes.large,
                    ) {
                        Column(
                            Modifier.fillMaxWidth().padding(14.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                        ) {
                            WidgetIcon(type, tint = MaterialTheme.colorScheme.primary)
                            Spacer(Modifier.height(8.dp))
                            Text(
                                choice.getString("name"),
                                style = MaterialTheme.typography.labelLarge,
                            )
                        }
                    }
                }
            }
        } else if (pane.needsEntries()) {
            Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                WidgetIcon("noEntries", modifier = Modifier.size(40.dp))
                Text(
                    if (locked) "Unlock the dashboard to add entries." else "No entries",
                    Modifier.padding(12.dp),
                )
                if (!locked) {
                    if (s.snapshot.rows("entries").isEmpty()) OpenButtons(s)
                    else Button({ edit(pane) }, ButtonDefaults.shapes()) { Text("Add entries") }
                }
            }
        } else
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Text("Empty pane") }
    }
}

@Composable
fun WidgetPicker(
    s: Session,
    row: JSONObject,
    pane: JSONObject,
    reveal: String?,
    dismiss: () -> Unit,
) {
    var type by remember { mutableStateOf(pane.optString("type")) }
    val initial = pane.getJSONArray("entries")
    var names by remember { mutableStateOf(List(initial.length()) { initial.getString(it) }) }
    var query by rememberSaveable { mutableStateOf("") }
    var entries by remember { mutableStateOf(s.snapshot.rows("entries")) }
    LaunchedEffect(Unit) {
        s.attempt { entries = (s.viewer.call("pickerEntries") as JSONArray).objects() }
    }
    val choices = s.cloud.rows("widgets")
    val choice = choices.find { it.getString("id") == type }
    val known = remember(entries) { entries.associateBy { it.getString("name") } }
    EntrySheet(dismiss) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp)) {
            Row(
                Modifier.fillMaxWidth().padding(vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                IconButton(dismiss, IconButtonDefaults.shapes()) {
                    Icon(Icons.Default.Close, "Cancel")
                }
                var expanded by remember { mutableStateOf(false) }
                Box(Modifier.weight(1f)) {
                    TextButton({ expanded = true }, ButtonDefaults.shapes()) {
                        if (choice != null) {
                            WidgetIcon(type, modifier = Modifier.size(20.dp))
                            Spacer(Modifier.width(8.dp))
                        }
                        Text(
                            choice?.getString("name") ?: "Choose widget",
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false),
                        )
                        Icon(Icons.Default.ArrowDropDown, null)
                    }
                    ActionMenu(expanded, { expanded = false }) {
                        choices.forEachIndexed { index, item ->
                            val id = item.getString("id")
                            SelectableDropdownMenuItem(
                                selected = type == id,
                                shapes = MenuDefaults.itemShape(index, choices.size),
                                text = { Text(item.getString("name")) },
                                leadingIcon = { WidgetIcon(id) },
                                onClick = {
                                    expanded = false
                                    if (type != id) {
                                        type = id
                                        if (!item.getBoolean("entries")) names = emptyList()
                                        else {
                                            names =
                                                names
                                                    .filter {
                                                        known[it]?.acceptsWidget(id) != false
                                                    }
                                                    .take(s.entryLimit(id))
                                        }
                                    }
                                },
                            )
                        }
                    }
                }
                if (choice?.optBoolean("entries") == true) {
                    val limit = choice.optInt("limit", Int.MAX_VALUE)
                    Text(
                        if (limit == Int.MAX_VALUE) names.size.toString()
                        else "${names.size}/$limit",
                        modifier = Modifier.padding(end = 12.dp),
                        style = MaterialTheme.typography.labelMedium,
                    )
                }
                Button(
                    {
                        val action =
                            when {
                                pane.optString("type") == type -> "entries"
                                else -> "widget"
                            }
                        s.change(
                            action,
                            row,
                            type,
                            pane.getString("id"),
                            names,
                            pane.optString("widget"),
                        ) {
                            dismiss()
                        }
                    },
                    ButtonDefaults.shapes(),
                    enabled = choice != null,
                ) {
                    Text("Save")
                }
            }
            if (choice?.optBoolean("entries") == true) {
                ListSearch(query, { query = it }, "Search entries")
                val compatible =
                    remember(entries, type) {
                        entries
                            .filter { it.acceptsWidget(type) }
                            .mapTo(linkedSetOf()) { it.getString("name") }
                    }
                val list = rememberLazyListState()
                var target by remember(type) { mutableStateOf(reveal) }
                val matches =
                    remember(compatible, query) {
                        matchingEntries(compatible, query) {
                                known[it]?.optString("searchType", "")
                            }
                            .sorted()
                    }
                val selectedCount = if (query.isBlank()) names.size else 0
                val index = target?.let(matches::indexOf) ?: -1
                LaunchedEffect(target, index, selectedCount) {
                    if (index >= 0) {
                        list.scrollToItem(selectedCount + index)
                        delay(1500)
                        target = null
                    }
                }
                val limit = choice.optInt("limit", Int.MAX_VALUE)
                LazyColumn(Modifier.fillMaxSize(), state = list) {
                    if (matches.isEmpty() && query.isNotBlank())
                        item { Text("No matching entries", Modifier.padding(16.dp)) }
                    items(selectedCount + matches.size) { i ->
                        if (selectedCount > 0 && i == selectedCount) HorizontalDivider()
                        val active = i < selectedCount
                        val name = if (active) names[i] else matches[i - selectedCount]
                        val color =
                            if (!active && name == target)
                                MaterialTheme.colorScheme.secondaryContainer
                            else Color.Transparent
                        val menu =
                            if (active && name in compatible)
                                remember(name) { mutableStateOf(false) }
                            else null
                        val checked = name in names
                        val enabled = checked || names.size < limit
                        ListItem(
                            checked = checked,
                            enabled = enabled,
                            onCheckedChange = { names = if (it) names + name else names - name },
                            onLongClick = if (menu == null) null else ({ menu.value = true }),
                            colors =
                                ListItemDefaults.colors(
                                    containerColor = color,
                                    selectedContainerColor = color,
                                ),
                            supportingContent =
                                if (name in compatible) null
                                else {
                                    { Text("Missing entry") }
                                },
                            trailingContent = {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    if (menu != null) {
                                        val label = "Show in entry browser"
                                        val revealEntry = {
                                            query = ""
                                            target = name
                                        }
                                        Box {
                                            IconButton(revealEntry) {
                                                Icon(Icons.Default.Search, label)
                                            }
                                            MenuActions(menu, mapOf(label to revealEntry))
                                        }
                                    }
                                    Checkbox(checked, null, enabled = enabled)
                                }
                            },
                        ) {
                            Text(name, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun FormulaEditor(s: Session, row: JSONObject, initial: JSONObject, dismiss: () -> Unit) {
    var name by remember { mutableStateOf(initial.optString("name")) }
    var expression by remember { mutableStateOf(initial.optString("formula")) }
    var unit by remember { mutableStateOf(initial.optString("unit")) }
    val editing = initial.has("name")
    AlertDialog(
        onDismissRequest = dismiss,
        title = { Text(if (editing) "Edit computed entry" else "New computed entry") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                OutlinedTextField(
                    name,
                    { name = it },
                    label = { Text("Name") },
                    singleLine = true,
                    readOnly = editing,
                )
                OutlinedTextField(expression, { expression = it }, label = { Text("Formula") })
                OutlinedTextField(
                    unit,
                    { unit = it },
                    label = { Text("Output unit (optional)") },
                    singleLine = true,
                )
                if (editing)
                    TextButton(
                        { s.change("formula", row, target = name) { dismiss() } },
                        ButtonDefaults.shapes(),
                    ) {
                        Text("Delete entry")
                    }
            }
        },
        confirmButton = {
            TextButton(
                {
                    s.launch {
                        val output = unit.ifBlank { null }
                        s.viewer.call(
                            "check",
                            json("name" to name, "formula" to expression, "unit" to output),
                        )
                        s.change("formula", row, expression, target = name, unit = output) {
                            dismiss()
                        }
                    }
                },
                ButtonDefaults.shapes(),
                enabled = name.isNotBlank() && expression.isNotBlank(),
            ) {
                Text("Save")
            }
        },
        dismissButton = { TextButton(dismiss, ButtonDefaults.shapes()) { Text("Cancel") } },
    )
}

@Composable
fun WidgetIcon(
    type: String,
    description: String? = null,
    modifier: Modifier = Modifier.size(24.dp),
    tint: Color = LocalContentColor.current,
) {
    val assets = LocalContext.current.assets
    val bitmap =
        remember(assets, type) {
            val name =
                if (assets.list("icons")?.contains("$type.png") == true) type else "dashboard"
            assets.open("icons/$name.png").use { BitmapFactory.decodeStream(it).asImageBitmap() }
        }
    Icon(bitmap, description, modifier, tint)
}
