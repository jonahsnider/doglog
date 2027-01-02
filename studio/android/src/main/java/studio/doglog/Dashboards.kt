package studio.doglog

import android.animation.ValueAnimator
import android.content.ClipData
import android.content.ClipboardManager
import android.graphics.BitmapFactory
import androidx.activity.compose.BackHandler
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
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.shape.CornerSize
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.filled.Redo
import androidx.compose.material.icons.automirrored.filled.Undo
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
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.LocalPinnableContainer
import androidx.compose.ui.layout.PinnableContainer
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextMotion
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.core.content.edit
import kotlinx.coroutines.*
import org.json.*

fun List<JSONObject>.dashboardIds() =
    filter { !it.optBoolean("folder") }.map { it.getString("id") }

/** The closest open dashboard below a closed one in the sidebar, or above it if it was last. */
fun neighbor(id: String?, before: List<String>, after: List<String>): String? {
    val index = before.indexOf(id)
    if (index == -1) return after.firstOrNull()
    val open = after.toSet()
    return before.drop(index).firstOrNull { it in open }
        ?: before.take(index).lastOrNull { it in open }
        ?: after.firstOrNull()
}

/** The IDs of the folders around a dashboard or folder. */
fun JSONObject.ancestors(rows: Map<String, JSONObject>): Set<String> = buildSet {
    var next = opt("parent") as? String
    while (next != null && add(next)) next = rows[next]?.opt("parent") as? String
}

@Composable
fun CreateMenu(s: Session) {
    var menu by remember { mutableStateOf(false) }
    var folder by remember { mutableStateOf(false) }
    var sharedFolder by remember { mutableStateOf<String?>(null) }
    val shareScope = s.cloud.optString("shareScope")
    Box {
        IconButton(
            { menu = true },
            IconButtonDefaults.shapes(),
            enabled = s.cloud.has("dashboards"),
        ) {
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
                    if (s.cloud.optBoolean("reopen") || shareScope.isNotEmpty())
                        MenuDefaults.middleItemShape
                    else MenuDefaults.trailingItemShape,
                text = { Text("New folder") },
                onClick = {
                    menu = false
                    folder = true
                },
            )
            if (shareScope.isNotEmpty())
                DropdownMenuItem(
                    shape =
                        if (s.cloud.optBoolean("reopen")) MenuDefaults.middleItemShape
                        else MenuDefaults.trailingItemShape,
                    text = { Text("New shared folder") },
                    onClick = {
                        menu = false
                        sharedFolder = shareScope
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
    sharedFolder?.let { scope ->
        Prompt("Shared folder name", "", "Create", { sharedFolder = null }) {
            s.change("folder", value = it, scope = scope)
        }
    }
}

private fun Session.movableScopes(): Set<Any?> {
    val canShare = cloud.optString("shareScope").isNotEmpty()
    return dashboardList
        .groupingBy { it.opt("scope") }
        .eachCount()
        .filter { (scope, count) -> count > 1 || (scope == null && canShare) }
        .keys
}

private fun Session.canReorder() =
    snapshot.rows("sources").size > 1 ||
        (cloud.has("dashboards") && movableScopes().isNotEmpty())

@Composable
fun DashboardListActions(s: Session) {
    if (s.reordering)
        IconButton({ s.reordering = false }, IconButtonDefaults.shapes()) {
            Icon(Icons.Default.Check, "Done")
        }
    else {
        CreateMenu(s)
        if (s.canReorder()) Menu("", mapOf("Reorder" to { s.reordering = true }))
    }
}

// The saved index uses the same order as the other clients.
private val folderColors =
    listOf(
        "Blue" to Color(0xff4285d4),
        "Orange" to Color(0xffdb781d),
        "Green" to Color(0xff399456),
        "Red" to Color(0xffd54a49),
        "Purple" to Color(0xff9b69c6),
        "Brown" to Color(0xffa3705a),
        "Pink" to Color(0xffd4599a),
        "Gray" to Color(0xff858585),
        "Yellow" to Color(0xffb39a16),
        "Cyan" to Color(0xff149fae),
    )

private enum class DashboardSubmenu(val title: String) {
    Dashboard("Dashboard"),
    Panes("Select pane"),
    Computed("Computed entries"),
    Move("Move to"),
}

@Composable
fun DashboardMenu(
    s: Session,
    row: JSONObject,
    menu: MutableState<Boolean> = remember { mutableStateOf(false) },
    pane: JSONObject? = null,
    wide: Boolean = false,
    enabled: Boolean = s.cloud.has("dashboards"),
    resize: (() -> Unit)? = null,
    expand: () -> Unit = {},
    browse: () -> Unit = {},
) {
    var prompt by remember(row.getString("id")) { mutableStateOf("") }
    val folder = row.optBoolean("folder")
    var formula by remember { mutableStateOf<JSONObject?>(null) }
    val locked = row.optBoolean("locked")
    val scope = s.cloud.optString("shareScope")
    var page by
        remember(menu.value, row.getString("id")) { mutableStateOf<DashboardSubmenu?>(null) }
    val viewer = pane != null
    val destinations =
        if (
            menu.value &&
                (!viewer || page == DashboardSubmenu.Dashboard || page == DashboardSubmenu.Move)
        ) {
            val rows = s.dashboards.associateBy { it.getString("id") }
            rows.values.filter { parent ->
                parent.optBoolean("folder") &&
                    parent.getString("id") != row.opt("parent") &&
                    row.canMoveTo(parent, rows)
            }
        } else emptyList()
    Box {
        IconButton({ menu.value = true }, IconButtonDefaults.shapes(), enabled = enabled) {
            Icon(Icons.Default.MoreVert, "Actions for ${row.getString("title")}")
        }
        key(page) {
            ActionMenu(menu.value, { menu.value = false }) {
                @Composable
                fun action(label: String, enabled: Boolean = true, run: () -> Unit) {
                    DropdownMenuItem(
                        shape = MenuDefaults.middleItemShape,
                        text = { Text(label) },
                        enabled = enabled,
                        onClick = {
                            menu.value = false
                            run()
                        },
                    )
                }
                @Composable
                fun submenu(target: DashboardSubmenu) {
                    DropdownMenuItem(
                        shape = MenuDefaults.middleItemShape,
                        text = { Text(target.title) },
                        trailingContent = {
                            Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null)
                        },
                        onClick = { page = target },
                    )
                }
                page?.let { current ->
                    DropdownMenuItem(
                        shape = MenuDefaults.leadingItemShape,
                        leadingIcon = { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") },
                        text = { Text(current.title) },
                        onClick = {
                            page =
                                if (
                                    viewer &&
                                        (current == DashboardSubmenu.Computed ||
                                            current == DashboardSubmenu.Move)
                                )
                                    DashboardSubmenu.Dashboard
                                else null
                        },
                    )
                    HorizontalDivider()
                }
                when {
                    page == DashboardSubmenu.Panes -> {
                        row.rows("panes").forEachIndexed { index, panel ->
                            if (panel != pane)
                                action("Pane ${index + 1} (${panel.paneName(s)})") {
                                    s.change("select", row, pane = panel.getString("id"))
                                }
                        }
                    }
                    page == DashboardSubmenu.Move -> {
                        if (row.has("parent")) action("Top level") { s.change("move", row) }
                        for (parent in destinations) action(parent.getString("destination")) {
                            s.change("move", row, parent = parent.getString("id"))
                        }
                    }
                    page == DashboardSubmenu.Computed && !locked -> {
                        action("New computed entry") { formula = JSONObject() }
                        for (entry in row.rows("computed")) action(
                            "Edit " + entry.getString("name")
                        ) {
                            formula = entry
                        }
                    }
                    pane != null && page == null -> {
                        val selectPane = wide && row.has("layout")
                        if (selectPane || !locked) {
                            Section(
                                "Pane ${row.rows("panes").indexOf(pane) + 1} (${pane.paneName(s)})"
                            )
                            val id = pane.getString("id")
                            if (selectPane) {
                                submenu(DashboardSubmenu.Panes)
                                action(
                                    if (row.optString("zoomed") == id) "Restore pane"
                                    else "Zoom pane"
                                ) {
                                    s.change("zoom", row, pane = id)
                                }
                            }
                            if (!locked) {
                                if (
                                    (s.sources.isNotEmpty() || s.live != null) &&
                                        (!pane.has("widget") ||
                                            s.cloud.rows("widgets").any {
                                                it.getString("id") == pane.optString("type") &&
                                                    it.optBoolean("entries")
                                            })
                                )
                                    action("Edit entries", run = browse)
                                action(if (pane.has("widget")) "Change widget" else "Add widget") {
                                    prompt = "Change widget"
                                }
                                if (wide && pane.optBoolean("right"))
                                    action("Split right") { s.change("split", row, pane = id) }
                                if (wide && pane.optBoolean("down"))
                                    action("Split down") {
                                        s.change("split", row, pane = id, direction = "column")
                                    }
                                if (pane.has("widget") || row.has("layout"))
                                    action("Close pane") { s.change("remove", row, pane = id) }
                                if (resize != null) action("Resize panes", run = resize)
                            }

                            HorizontalDivider()
                        }
                        if (locked) action("Unlock dashboard") { s.change("lock", row, "false") }
                        else
                            Row(
                                Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceEvenly,
                            ) {
                                IconButton(
                                    {
                                        menu.value = false
                                        s.change("undo", row)
                                    },
                                    IconButtonDefaults.shapes(),
                                    enabled = row.optBoolean("undo"),
                                ) {
                                    Icon(Icons.AutoMirrored.Filled.Undo, "Undo")
                                }
                                IconButton(
                                    {
                                        menu.value = false
                                        s.change("redo", row)
                                    },
                                    IconButtonDefaults.shapes(),
                                    enabled = row.optBoolean("redo"),
                                ) {
                                    Icon(Icons.AutoMirrored.Filled.Redo, "Redo")
                                }
                            }
                        submenu(DashboardSubmenu.Dashboard)
                    }
                    else -> {
                        if (!folder && !locked) {
                            if (!viewer) {
                                action("Undo", row.optBoolean("undo")) { s.change("undo", row) }
                                action("Redo", row.optBoolean("redo")) { s.change("redo", row) }
                            } else if (s.selected == row.getString("id")) {
                                submenu(DashboardSubmenu.Computed)
                            }
                        }
                        if ((!folder || row.optBoolean("hasDashboards")) && !(viewer && locked)) {
                            val label = if (folder) "dashboards" else "dashboard"
                            action(if (locked) "Unlock $label" else "Lock $label") {
                                s.change("lock", row, (!locked).toString())
                            }
                        }
                        if (!folder) {
                            action("Duplicate") { s.change("duplicate", row) { s.home(it) } }
                            if (row.optString("scope").startsWith("cloud:"))
                                action("Copy link") {
                                    s.copy("https://doglog.studio/shared/" + row.getString("id"))
                                }
                        }
                        if (row.has("scope")) {
                            action("Stop sharing") { prompt = "Stop sharing" }
                        } else {
                            action(
                                if (scope.startsWith("robot:")) "Share on robot"
                                else "Share with team"
                            ) {
                                if (scope.isBlank()) s.selectTab(Tab.Cloud, wide)
                                else prompt = "Share"
                            }
                        }
                        if (folder) action("Color") { prompt = "Color" }
                        if (folder || !locked) action("Rename") { prompt = "Rename" }
                        if (folder) {
                            if (!row.optString("scope").startsWith("guest:"))
                                action("New dashboard") {
                                    s.change("create", row, parent = row.getString("id")) {
                                        s.home(it)
                                    }
                                }
                            action("New folder") { prompt = "New folder" }
                        }
                        if (!folder)
                            action("New folder with dashboard") {
                                prompt = "New folder with dashboard"
                            }
                        if (destinations.isNotEmpty() || row.has("parent"))
                            submenu(DashboardSubmenu.Move)
                        if (folder) action("Ungroup dashboards") { s.change("ungroup", row) }
                        action(if (folder) "Close folder" else "Close dashboard") {
                            if (row.confirmsClose) prompt = "Close" else s.change("close", row)
                        }
                    }
                }
            }
        }
        if (folder)
            ActionMenu(prompt == "Color", { prompt = "" }) {
                Section("Folder color")
                for (index in -1..folderColors.lastIndex) {
                    val color = folderColors.getOrNull(index)
                    SelectableDropdownMenuItem(
                        selected = row.optInt("color", -1) == index,
                        shapes = MenuDefaults.itemShape(index + 1, folderColors.size + 1),
                        text = { Text(color?.first ?: "Default") },
                        leadingIcon = {
                            Icon(
                                Icons.Default.Folder,
                                null,
                                tint = color?.second ?: LocalContentColor.current,
                            )
                        },
                        onClick = {
                            prompt = ""
                            s.change("color", row, color = index.takeIf { it >= 0 })
                        },
                    )
                }
            }
    }
    formula?.let { FormulaEditor(s, row, it) { formula = null } }
    val dismiss = { prompt = "" }
    when (prompt) {
        "Change widget" -> if (pane != null && !locked) ChangeWidget(s, row, pane, dismiss)
        "Rename" ->
            Prompt(
                "Rename",
                if (folder) row.getString("title") else row.optString("name"),
                "Save",
                dismiss,
                automatic = if (folder) null else row.optString("suggestedName"),
            ) {
                s.change("rename", row, it)
            }
        "New folder" ->
            Prompt("Folder name", "", "Create", dismiss) {
                s.change("folder", row, it, parent = row.getString("id")) { expand() }
            }
        "New folder with dashboard" -> NewFolderWithDashboard(s, row, dismiss)
        "Share" -> ShareDashboard(s, row, scope, dismiss)
        "Stop sharing" ->
            Confirm(
                "Stop sharing ${row.getString("title")}?",
                "Stop sharing",
                dismiss,
                message = "Everyone loses access to the shared copy. You keep a local copy.",
            ) {
                // A private copy replaces each dashboard. Keep showing the one that was open.
                val shown = s.selected
                s.change("unshare", row, target = shown.orEmpty()) { copy ->
                    if (copy != null && (folder || shown == row.getString("id"))) s.selected = copy
                }
            }
        "Close" -> ConfirmClose(s, row, dismiss)
    }
}

/** Closing a dashboard on this device can be undone with Reopen closed dashboard. */
val JSONObject.confirmsClose
    get() = has("scope")

@Composable
fun ConfirmClose(s: Session, row: JSONObject, dismiss: () -> Unit) {
    Confirm(
        buildString {
            append("Close ${row.getString("title")}?")
            if (row.optBoolean("folder")) append(" This closes all dashboards in the folder.")
            if (row.has("scope")) append(" This removes it for everyone with access.")
        },
        "Close",
        dismiss,
    ) {
        s.change("close", row)
    }
}

@Composable
fun NewFolderWithDashboard(s: Session, row: JSONObject, dismiss: () -> Unit) {
    Prompt("Folder name", "", "Create", dismiss) { s.change("folderWith", row, it) }
}

@Composable
private fun ShareDashboard(s: Session, row: JSONObject, scope: String, dismiss: () -> Unit) {
    Confirm(
        "Share ${row.getString("title")} with everyone on this ${if(scope.startsWith("cloud:")) "team" else "robot"}?",
        "Share",
        dismiss,
        message = "All contents, including notes, sync automatically.",
    ) {
        s.change("share", row, target = scope)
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
fun Source(
    s: Session,
    row: JSONObject,
    live: Boolean = false,
    line: Int? = null,
    reordering: Boolean = false,
    handle: @Composable () -> Unit = {},
) {
    val id = if (live) "live" else row.getString("id")
    val hidden = row.optBoolean("hidden")
    var confirm by remember { mutableStateOf(false) }
    var offset by remember { mutableStateOf<JSONObject?>(null) }
    val menu = remember(id) { mutableStateOf(false) }
    val title = row.getString("name")
    val status = row.optString("status")
    val sources = listOfNotNull(s.live) + s.snapshot.rows("sources")
    val solo = !hidden && sources.count { !it.optBoolean("hidden") } == 1
    val details = buildList {
        add(row.getString("detail"))
        if (live && status != "disconnected" && row.getString("host").startsWith("relay:")) {
            if (!s.relay.isNull("error")) add(s.relay.getString("error"))
            s.relay.optJSONObject("provider")?.let {
                add(it.getString("details"))
                if (it.getBoolean("degraded")) add("Poor connection")
            }
        }
    }
    Item(
        title,
        details.joinToString("\n"),
        detailLines = details.size + 1,
        highlighted = s.highlightedSource == id,
        leading = {
            Icon(
                when {
                    hidden -> Icons.Default.VisibilityOff
                    live -> Icons.Default.Sensors
                    else -> Icons.Default.Description
                },
                if (hidden) "Hidden" else null,
            )
        },
        menu = menu,
        end = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (line != null) SourceSample(line)
                if (reordering) handle()
                else Menu(
                    "",
                    menu = menu,
                    header = if (live) null else s.sources[id]?.name?.takeIf { it != title },
                    actions =
                        buildMap {
                            put(if (hidden) "Show" else "Hide") { s.source("toggle", id) }
                            if (sources.size > 1)
                                put(if (solo) "Show others" else "Hide others") {
                                    s.source("solo", id)
                                }
                            if (live) {
                                if (status != "connecting") {
                                    put("Save compressed WPILOG") {
                                        s.download { s.logs.receive(s.viewer) }
                                    }
                                    put("Save uncompressed WPILOG") {
                                        s.download { s.logs.receive(s.viewer, compressed = false) }
                                    }
                                }
                                if (status == "disconnected")
                                    put("Reconnect to robot") { s.source("reconnect", id) }
                                else
                                    put(
                                        if (status == "connecting") "Cancel connection"
                                        else "Disconnect"
                                    ) {
                                        s.source("disconnect", id)
                                    }
                                if (sources.size > 1)
                                    put("Line up logs with latest enable") {
                                        s.source("lineUp", id)
                                    }
                                if (status != "connecting") put("Close session") { confirm = true }
                            } else {
                                s.sources[id]?.let { file ->
                                    file.temporary?.let { temporary ->
                                        put("Download") { s.download { file } }
                                        put("Share") { s.logs.share(temporary) }
                                    }
                                    file.uri?.let { uri ->
                                        if (s.canUpload && !s.uploading)
                                            put("Upload to team") { s.upload { listOf(file) } }
                                        if (uri.scheme == "content")
                                            put("Share") { s.logs.share(uri) }
                                    }
                                }
                                if (row.optBoolean("hasOffset"))
                                    put("Time offset…") {
                                        s.launch {
                                            offset =
                                                s.viewer.call("sourceOffset", id) as JSONObject
                                        }
                                    }
                                put("Close log") { s.source("close", id) }
                            }
                        },
                )
            }
        },
        action = if (reordering) null else ({ s.source("toggle", id) }),
    )
    offset?.let { current ->
        TimePrompt(
            s,
            "Time offset",
            "Offset",
            "Save",
            current.getString("value"),
            { offset = null },
            current.getString("automatic"),
            "Leave blank to line up automatically",
        ) {
            s.viewer.call("setSourceOffset", id, it) as? String
        }
    }
    if (confirm)
        Confirm(
            "Discard live history?",
            "Close session",
            { confirm = false },
            "This deletes the session recording. Copies saved to Downloads are kept.",
        ) {
            s.source("close", id)
        }
}

@Composable
fun sourceActions(s: Session, openRecent: (() -> Unit)? = null): Map<String, () -> Unit> {
    val picker =
        rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
            uris.forEach { uri -> s.open { s.logs.import(uri) } }
        }
    return buildMap {
        put(OPEN_LOG) { picker.launch(arrayOf("*/*")) }
        if (openRecent != null && s.recent.isNotEmpty()) put("Open recent", openRecent)
        if (s.live == null) {
            put(CONNECT) { s.connecting = true }
            for (robot in s.cloud.rows("robots")) if (robot.optBoolean("available"))
                put("Connect to " + robot.getString("name")) { s.connect(robot.getString("host")) }
        }
        put("Open from URL…") { s.pendingUrl = "" }
    }
}

const val OPEN_LOG = "Open log"
const val CONNECT = "Connect to robot"

@Composable
private fun SourceCard(
    s: Session,
    sidebar: Boolean,
    log: @Composable (JSONObject, @Composable (handle: @Composable () -> Unit) -> Unit) -> Unit,
) {
    val live = s.live
    val sources = listOfNotNull(live) + s.snapshot.rows("sources")
    Surface(
        Modifier.fillMaxWidth().padding(bottom = 8.dp),
        shape = MaterialTheme.shapes.largeIncreased,
        color =
            if (sidebar) MaterialTheme.colorScheme.surfaceContainerHigh
            else MaterialTheme.colorScheme.surfaceContainer,
    ) {
        if (sources.isEmpty()) {
            val actions = sourceActions(s)
            Column(Modifier.padding(start = 16.dp, end = 12.dp, top = 16.dp, bottom = 12.dp)) {
                Text("No log open", style = MaterialTheme.typography.titleMedium)
                Row(
                    Modifier.padding(top = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    FlowRow(
                        Modifier.weight(1f),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        Button(actions.getValue(OPEN_LOG), ButtonDefaults.shapes()) {
                            Text(OPEN_LOG)
                        }
                        FilledTonalButton(actions.getValue(CONNECT), ButtonDefaults.shapes()) {
                            // The full label doesn't fit beside Open log in the sidebar.
                            Text(
                                if (sidebar) "Connect" else CONNECT,
                                Modifier.semantics { contentDescription = CONNECT },
                            )
                        }
                    }
                    AddSourceMenu(s, exclude = setOf(OPEN_LOG, CONNECT)) { open ->
                        IconButton(open, IconButtonDefaults.shapes()) {
                            Icon(Icons.Default.MoreVert, "More sources")
                        }
                    }
                }
            }
        } else
            Column {
                val visible =
                    sources
                        .filterNot { it.optBoolean("hidden") }
                        .sortedBy { it.optBoolean("waitingForData") }
                val moreLogs = moreRunLogs(s)
                for (row in sources) {
                    val line = visible.indexOf(row).takeIf { visible.size > 1 && it >= 0 }
                    if (row === live) Source(s, row, true, line, s.reordering)
                    else
                        key(row.getString("id")) {
                            log(row) { handle -> Source(s, row, false, line, s.reordering, handle) }
                            if (!s.reordering)
                                moreLogs
                                    .find { it.getString("source") == row.getString("id") }
                                    ?.let { MoreRunLogs(s, it) }
                        }
                }
                AddSourceMenu(s) { open ->
                    ListItem(
                        content = { Text("Add a source") },
                        leadingContent = { Icon(Icons.Default.Add, null) },
                        colors =
                            ListItemDefaults.colors(
                                containerColor = Color.Transparent,
                                contentColor = MaterialTheme.colorScheme.primary,
                                leadingContentColor = MaterialTheme.colorScheme.primary,
                            ),
                        onClick = open,
                    )
                }
            }
    }
}

@Composable
fun AddSourceMenu(
    s: Session,
    exclude: Set<String> = emptySet(),
    anchor: @Composable (open: () -> Unit) -> Unit,
) {
    var expanded by remember { mutableStateOf(false) }
    var recent by remember(expanded) { mutableStateOf(false) }
    val openRecent: () -> Unit = { recent = true }
    val actions = sourceActions(s, openRecent) - exclude
    Box {
        anchor { expanded = true }
        key(recent) {
            ActionMenu(expanded, { expanded = false }) {
                if (recent) {
                    DropdownMenuItem(
                        shape = MenuDefaults.leadingItemShape,
                        leadingIcon = { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") },
                        text = { Text("Open recent") },
                        onClick = { recent = false },
                    )
                    val files = s.recent.take(5)
                    files.forEachIndexed { index, file ->
                        DropdownMenuItem(
                            shape = MenuDefaults.itemShape(index + 1, files.size + 1).shape,
                            text = { Text(file.name) },
                            onClick = {
                                expanded = false
                                s.open { file }
                            },
                        )
                    }
                } else {
                    actions.entries.forEachIndexed { index, (label, action) ->
                        DropdownMenuItem(
                            shape = MenuDefaults.itemShape(index, actions.size).shape,
                            text = { Text(label) },
                            trailingContent =
                                if (action === openRecent) {
                                    { Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null) }
                                } else null,
                            onClick = {
                                if (action !== openRecent) expanded = false
                                action()
                            },
                        )
                    }
                }
            }
        }
    }
}

private fun JSONObject.dashboardSection() = if (has("scope")) "Shared" else "Local"

private fun JSONObject.folderKey() = opt("scope") to opt("parent")

private fun JSONObject.canMoveTo(target: JSONObject, byId: Map<String, JSONObject>): Boolean {
    if (opt("scope") != target.opt("scope")) return false
    var ancestor: JSONObject? = target
    while (ancestor != null) {
        if (ancestor.getString("id") == getString("id")) return false
        ancestor = byId[ancestor.optString("parent")]
    }
    return true
}

private enum class DropPosition {
    Before,
    Inside,
    After,
}

private data class DashboardDrop(val key: String, val position: DropPosition)

private fun LazyListState.showsPoint(point: Offset) =
    point.x in 0f..layoutInfo.viewportSize.width.toFloat() &&
        point.y in 0f..layoutInfo.viewportSize.height.toFloat()

private fun LazyListState.dashboardDrop(
    row: JSONObject,
    point: Offset,
    byId: Map<String, JSONObject>,
    canShare: Boolean,
): DashboardDrop? {
    if (!showsPoint(point)) return null
    val y = point.y
    val hit =
        layoutInfo.visibleItemsInfo.firstOrNull { y >= it.offset && y < it.offset + it.size }
            ?: return null
    val key = hit.key as? String ?: return null
    if (key == "Shared" && canShare && !row.has("scope"))
        return DashboardDrop("Shared", DropPosition.Inside)
    if (key == row.dashboardSection() && row.has("parent"))
        return DashboardDrop(key, DropPosition.Inside)
    val target = byId[key] ?: return null
    if (!row.canMoveTo(target, byId)) return null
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
        // Inset so the source card's rounded corners don't clip it.
        val width = 3.dp.toPx()
        val inset = 16.dp.toPx()
        val y = if (position == DropPosition.Before) width / 2 else size.height - width / 2
        drawLine(color, Offset(inset, y), Offset(size.width - inset, y), width, StrokeCap.Round)
    }
}

@Composable
private fun ReorderHandle(
    title: String,
    index: Int,
    lastIndex: Int,
    move: (Int) -> Unit,
    drag: Modifier,
    share: (() -> Unit)? = null,
) {
    Icon(
        Icons.Default.DragHandle,
        "Reorder $title",
        drag
            .semantics {
                customActions = buildList {
                    if (share != null)
                        add(
                            CustomAccessibilityAction("Share") {
                                share()
                                true
                            }
                        )
                    if (index > 0)
                        add(
                            CustomAccessibilityAction("Move up") {
                                move(index - 1)
                                true
                            }
                        )
                    if (index < lastIndex)
                        add(
                            CustomAccessibilityAction("Move down") {
                                move(index + 1)
                                true
                            }
                        )
                }
            }
            .padding(12.dp),
    )
}

@Composable
fun DashboardList(s: Session, sidebar: Boolean = false) {
    var collapsed by rememberSaveable { mutableStateOf(setOf<String>()) }
    val rows = s.dashboardList
    val ready = s.cloud.has("dashboards")
    val reduceMotion = s.options.optBoolean("reduceMotion")
    val list = rememberLazyListState()
    val byId = remember(rows) { rows.associateBy { it.getString("id") } }
    // Selecting a dashboard shows it, then its folders can be collapsed again. A new dashboard can be selected before
    // its row arrives.
    var revealed by rememberSaveable { mutableStateOf<String?>(null) }
    val selectedRow = byId[s.selected]
    LaunchedEffect(s.selected, selectedRow != null) {
        if (selectedRow == null || revealed == s.selected) return@LaunchedEffect
        revealed = s.selected
        collapsed = collapsed - selectedRow.ancestors(byId)
    }
    val groups = remember(rows) { rows.groupBy { it.folderKey() } }
    val shareScope = s.cloud.optString("shareScope")
    val canShare = shareScope.isNotEmpty() && rows.any { !it.has("scope") }
    val movableScopes = remember(rows, shareScope) { s.movableScopes() }
    val hasShared = rows.any { it.has("scope") }
    val logs = s.snapshot.rows("sources")
    val canReorder = s.canReorder()
    val reordering = s.reordering
    DisposableEffect(canReorder) { onDispose { s.reordering = false } }
    val showSections = hasShared || (reordering && canShare)
    var sharing by remember(shareScope) { mutableStateOf<String?>(null) }
    sharing
        ?.let(byId::get)
        ?.takeUnless { it.has("scope") }
        ?.let { ShareDashboard(s, it, shareScope) { sharing = null } }
    BackHandler(reordering) { s.reordering = false }
    var dragging by remember { mutableStateOf<String?>(null) }
    var listCoordinates by remember { mutableStateOf<LayoutCoordinates?>(null) }
    var pointer by remember { mutableStateOf(Offset.Zero) }
    val source = dragging?.let(byId::get)
    val drop = source?.let { list.dashboardDrop(it, pointer, byId, canShare) }
    val logCoordinates = remember { mutableMapOf<String, LayoutCoordinates>() }
    // The log under the pointer, whose place the dragged log takes.
    fun logDrop(): Int? {
        val origin = listCoordinates ?: return null
        if (logs.none { it.getString("id") == dragging }) return null
        // Reading the layout also updates the drop line while the list scrolls.
        if (!list.showsPoint(pointer)) return null
        return logs
            .indexOfFirst { log ->
                val row = logCoordinates[log.getString("id")]?.takeIf { it.isAttached }
                row != null && origin.localBoundingBoxOf(row, false).contains(pointer)
            }
            .takeIf { it >= 0 && logs[it].getString("id") != dragging }
    }
    val edge = with(LocalDensity.current) { 48.dp.toPx() }
    LaunchedEffect(dragging != null) {
        if (dragging == null) return@LaunchedEffect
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
        val log = dragging
        val index = logDrop()
        dragging = null
        if (log != null && index != null) s.source("move", log, index)
        val destination = row?.let { list.dashboardDrop(it, pointer, byId, canShare) }
        if (row != null && destination != null) {
            val target = byId[destination.key]
            if (destination.key == "Shared" && !row.has("scope")) {
                sharing = row.getString("id")
            } else if (destination.position == DropPosition.Inside) {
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
            item(key = "Sources") {
                SourceCard(s, sidebar) { log, content ->
                    val id = log.getString("id")
                    val index = logs.indexOf(log)
                    val from = logs.indexOfFirst { it.getString("id") == dragging }
                    val position =
                        if (logDrop() != index) null
                        else if (index < from) DropPosition.Before else DropPosition.After
                    Box(
                        Modifier.onGloballyPositioned { logCoordinates[id] = it }
                            .dropIndicator(position)
                            .graphicsLayer { alpha = if (dragging == id) 0.45f else 1f }
                    ) {
                        content {
                            if (logs.size > 1)
                                ReorderHandle(
                                    log.getString("name"),
                                    index,
                                    logs.lastIndex,
                                    { s.source("move", id, it) },
                                    dragHandle(id),
                                )
                        }
                    }
                }
            }
            val skipped = mutableSetOf<String>()
            if (showSections)
                item(key = "Shared") {
                    Column(
                        Modifier.fillMaxWidth()
                            .dropIndicator(drop?.takeIf { it.key == "Shared" }?.position)
                    ) {
                        Section("Shared")
                        if (!hasShared)
                            Text(
                                "Drop here to share",
                                Modifier.padding(start = 16.dp, top = 12.dp, bottom = 12.dp),
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                    }
                }
            var localShown = false
            for (row in rows) {
                val id = row.getString("id")
                if (row.optString("parent") in skipped) {
                    skipped.add(id)
                    continue
                }
                if (showSections && !localShown && !row.has("scope")) {
                    localShown = true
                    item(key = "Local") {
                        Box(
                            Modifier.fillMaxWidth()
                                .dropIndicator(drop?.takeIf { it.key == "Local" }?.position)
                        ) {
                            Section("Local")
                        }
                    }
                }
                if (id in collapsed) skipped.add(id)
                item(key = id) {
                    val siblings = groups.getValue(row.folderKey())
                    val draggingRow = dragging == id
                    Box(
                        Modifier.fillMaxWidth()
                            .then(if (reduceMotion) Modifier else Modifier.animateItem())
                            .dropIndicator(drop?.takeIf { it.key == id }?.position)
                            .graphicsLayer { alpha = if (draggingRow) 0.45f else 1f }
                    ) {
                        val menu = remember { mutableStateOf(false) }
                        val folder = row.optBoolean("folder")
                        val selected = sidebar && s.selected == id
                        val titleLabel: @Composable () -> Unit = {
                            Text(
                                row.getString("title"),
                                maxLines = if (LocalDensity.current.fontScale > 1.3f) 3 else 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                        val leading: @Composable () -> Unit = {
                            if (folder) {
                                val color = folderColors.getOrNull(row.optInt("color", -1))
                                Icon(
                                    if (id in collapsed) Icons.Default.Folder
                                    else Icons.Default.FolderOpen,
                                    color?.let { "${it.first} folder" } ?: "Folder",
                                    tint = color?.second ?: LocalContentColor.current,
                                )
                            } else WidgetIcon(row.optString("mainWidget"))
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
                                if (!reordering)
                                    DashboardMenu(
                                        s,
                                        row,
                                        menu,
                                        expand = { collapsed = collapsed - id },
                                    )
                                if (reordering && row.opt("scope") in movableScopes)
                                    ReorderHandle(
                                        row.getString("title"),
                                        siblings.indexOf(row),
                                        siblings.lastIndex,
                                        { move(row, (siblings - row).getOrNull(it - 1)) },
                                        dragHandle(id),
                                        if (!row.has("scope") && canShare) ({ sharing = id })
                                        else null,
                                    )
                            }
                        }
                        val onLongClick: (() -> Unit)? =
                            if (ready && !reordering) ({ menu.value = true }) else null
                        val colors = ListItemDefaults.colors(containerColor = Color.Transparent)
                        if (folder)
                            ListItem(
                                onClick = onClick,
                                onLongClick = onLongClick,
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
                        else if (reordering)
                            ListItem(
                                headlineContent = titleLabel,
                                modifier =
                                    if (selected)
                                        modifier.background(
                                            colors.selectedContainerColor,
                                            MaterialTheme.shapes.large,
                                        )
                                    else modifier,
                                leadingContent = leading,
                                trailingContent = trailing,
                                colors = colors,
                            )
                        else
                            ListItem(
                                selected = selected,
                                onClick = onClick,
                                onLongClick = onLongClick,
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
private fun EntryLabel(label: String, value: String, sources: String? = null) {
    val stacked = LocalDensity.current.fontScale > 1.3f
    @Composable
    fun labelText(modifier: Modifier) {
        Column(modifier) {
            Text(label, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (sources != null)
                Text(
                    sources,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
        }
    }
    @Composable
    fun valueText(modifier: Modifier) {
        Text(
            value,
            modifier,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = if (stacked) TextAlign.Start else TextAlign.End,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
    if (stacked) {
        Column(Modifier.padding(vertical = 4.dp)) {
            labelText(Modifier)
            valueText(Modifier)
        }
    } else {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            labelText(Modifier.weight(0.65f))
            valueText(Modifier.weight(0.35f))
        }
    }
}

@Composable
fun EntryBrowser(
    s: Session,
    short: Boolean,
    wide: Boolean,
    dashboard: JSONObject?,
    pane: JSONObject?,
    reveal: String?,
    revealed: () -> Unit,
    dismiss: () -> Unit,
) {
    val locked = dashboard?.optBoolean("locked") == true
    val checked = pane?.bindingNames().orEmpty().toSet()
    val panes = dashboard?.rows("panes").orEmpty()
    var pending by remember { mutableStateOf(false) }
    fun applyChange(command: () -> Job) {
        if (pending) return
        pending = true
        command().invokeOnCompletion { pending = false }
    }
    fun changeEntry(name: String, entry: JSONObject?) = applyChange {
        s.change(
            "toggleEntry",
            dashboard,
            entry?.getString("widget").orEmpty(),
            pane?.getString("id").orEmpty(),
            listOf(name),
            compatible = entry?.getJSONArray("compatible") ?: JSONArray(),
            checked = name !in checked,
        ) { id ->
            if (id != null) s.selected = id
        }
    }
    fun changeGroup(group: List<JSONObject>, checked: Boolean) = applyChange {
        s.change(
            "toggleGroup",
            dashboard,
            pane = pane?.getString("id").orEmpty(),
            group = JSONArray(group),
            checked = checked,
        ) { id ->
            if (id != null) s.selected = id
        }
    }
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
    var metadataEntries by remember(s.snapshot) { mutableStateOf(s.snapshot.rows("entries")) }
    LaunchedEffect(s.snapshot, dashboard?.optJSONArray("computed")?.toString()) {
        if (dashboard?.rows("computed")?.isNotEmpty() == true)
            s.attempt { metadataEntries = (s.viewer.call("pickerEntries") as JSONArray).objects() }
        else metadataEntries = s.snapshot.rows("entries")
    }
    val entries =
        remember(metadataEntries) {
            metadataEntries.associateBy { it.getString("name") }
        }
    val missing = checked.filter { it !in entries && it.contains(query.trim(), true) }
    val tree =
        remember(entries, query, hidden, pins, shown) {
            val matches =
                matchingEntries(
                    entries.keys,
                    query,
                    { entries.getValue(it).opt("fieldRoot") as? String },
                ) { name ->
                    entries.getValue(name).opt("searchAliases") as? String
                }
            EntryTree(matches, pins, hidden, shown, numericOrder)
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
    var metadata by remember { mutableStateOf<JSONObject?>(null) }
    var highlighted by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(highlighted) {
        if (highlighted != null) {
            delay(1500)
            highlighted = null
        }
    }
    LaunchedEffect(reveal, tree, visible) {
        val name = reveal ?: return@LaunchedEffect
        if (query.isNotEmpty()) {
            query = ""
            return@LaunchedEffect
        }
        val closed = tree.ancestorsOf(name).filter { !tree.isOpen(it, expanded, false) }
        if (closed.isNotEmpty()) {
            closed.forEach(::toggle)
            return@LaunchedEffect
        }
        var index = missing.size
        for (section in EntrySection.entries) {
            if (tree.roots.getValue(section).isEmpty()) continue
            if (section != EntrySection.Main) index++
            val rows = visible[section].orEmpty()
            val position = rows.indexOfFirst { it.name == name }
            if (position >= 0) {
                list.scrollToItem(index + position)
                highlighted = name
                revealed()
                break
            }
            index += rows.size
            if (
                section == EntrySection.Pinned &&
                    tree.roots.getValue(EntrySection.Main).isNotEmpty()
            )
                index++
        }
    }
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp)) {
        Row(
            Modifier.fillMaxWidth().padding(top = if (short) 8.dp else 0.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (short)
                IconButton(dismiss, IconButtonDefaults.shapes()) {
                    Icon(Icons.Default.KeyboardArrowDown, "Close entries")
                }
            Column(
                Modifier.weight(1f).padding(start = 4.dp).semantics {
                    liveRegion = LiveRegionMode.Polite
                }
            ) {
                Text(
                    dashboard?.getString("title") ?: "New dashboard",
                    style = MaterialTheme.typography.titleMedium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (pane != null && dashboard != null) {
                    if (panes.size == 1)
                        Text(
                            "Pane 1 (${pane.paneName(s)})",
                            style = MaterialTheme.typography.bodyMedium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    else {
                        var choosing by remember { mutableStateOf(false) }
                        Box {
                            FilledTonalButton(
                                { choosing = true },
                                ButtonDefaults.shapes(),
                                enabled = !pending,
                            ) {
                                Text(
                                    "Pane ${panes.indexOf(pane) + 1} (${pane.paneName(s)})",
                                    Modifier.weight(1f, fill = false),
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Icon(Icons.Default.ArrowDropDown, null)
                            }
                            ActionMenu(choosing, { choosing = false }) {
                                panes.forEachIndexed { index, item ->
                                    SelectableDropdownMenuItem(
                                        selected = item == pane,
                                        shapes = MenuDefaults.itemShape(index, panes.size),
                                        text = { Text("Pane ${index + 1} (${item.paneName(s)})") },
                                        onClick = {
                                            choosing = false
                                            applyChange {
                                                s.change(
                                                    if (wide) "select" else "focus",
                                                    dashboard,
                                                    pane = item.getString("id"),
                                                )
                                            }
                                        },
                                    )
                                }
                            }
                        }
                    }
                }
            }
            if (locked)
                TextButton({ s.change("lock", dashboard, "false") }, ButtonDefaults.shapes()) {
                    Text("Unlock")
                }
            else if (dashboard?.optBoolean("undo") == true)
                IconButton(
                    { applyChange { s.change("undo", dashboard) } },
                    IconButtonDefaults.shapes(),
                    enabled = !pending,
                ) {
                    Icon(Icons.AutoMirrored.Filled.Undo, "Undo")
                }
            if (short && (entries.isNotEmpty() || checked.isNotEmpty()))
                ListSearch(query, { query = it }, "Search entries", Modifier.weight(1f))
            if (!short)
                IconButton(dismiss, IconButtonDefaults.shapes()) {
                    Icon(Icons.Default.Close, "Close entries")
                }
        }
        if (entries.isEmpty() && checked.isEmpty()) {
            val live = s.live
            val sources = listOfNotNull(live) + s.snapshot.rows("sources")
            when {
                sources.isEmpty() ->
                    Column(Modifier.verticalScroll(rememberScrollState())) {
                        OpenLogButton(s)
                        RecentLogs(s)
                    }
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
            items(missing) { name ->
                ListItem(
                    checked = true,
                    enabled = !locked && !pending,
                    onCheckedChange = { changeEntry(name, null) },
                    leadingContent = { Checkbox(true, null, enabled = !locked && !pending) },
                    contentPadding = PaddingValues(horizontal = 8.dp),
                ) {
                    EntryLabel(name, if (name.endsWith("/*")) "Tuned folder" else "Missing entry")
                }
            }
            if (missing.isEmpty() && tree.roots.values.all { it.isEmpty() })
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
                                    if (tree.isOpen("Hidden", toggled, searching))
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
                    val label = node.label
                    val pinned = path in pins
                    val hiddenHere = tree.isHidden(path)
                    val open = tree.isOpen(node.key, toggled, searching)
                    val menu = remember { mutableStateOf(false) }
                    var details by remember(name, s.snapshot) { mutableStateOf<JSONObject?>(null) }
                    if (menu.value && entry != null)
                        LaunchedEffect(name, s.snapshot) {
                            s.attempt {
                                details = s.viewer.call("entryDetails", name) as? JSONObject
                            }
                        }
                    val actions =
                        buildMap<String, () -> Unit> {
                            if (entry != null) {
                                put("Add to new dashboard") {
                                    s.change(
                                        "create",
                                        value = entry.getString("widget"),
                                        entries = listOf(name),
                                    ) {
                                        s.home(it)
                                    }
                                }
                                if (
                                    s.dashboards.any {
                                        !it.optBoolean("folder") && !it.optBoolean("locked")
                                    }
                                )
                                    put("Add to widget…") { adding = entry }
                                val fields = details?.optJSONObject("metadata")
                                if (fields != null && fields.length() > 0)
                                    put("Metadata") { metadata = fields }
                                put("Copy name") { s.copy(name) }
                                put("Copy value") {
                                    s.launch {
                                        (s.viewer.call("entryValueForCopy", name) as? String)?.let(
                                            s::copy
                                        )
                                    }
                                }
                            }
                            if (entry == null && !locked) {
                                val group = node.names().map(entries::getValue)
                                val type = pane?.optString("type").orEmpty()
                                val accepted =
                                    group.filter { it.acceptsWidget(type) }.ifEmpty { group }
                                if (accepted.any { it.getString("name") !in checked })
                                    put("Add all entries") { changeGroup(group, true) }
                                if (group.any { it.getString("name") in checked })
                                    put("Remove all entries") { changeGroup(group, false) }
                                if (group.any { it.optBoolean("tunable") })
                                    put("Tune folder") {
                                        applyChange {
                                            s.change(
                                                "tuneFolder",
                                                dashboard,
                                                path,
                                                pane?.getString("id").orEmpty(),
                                            ) { id ->
                                                if (id != null) s.selected = id
                                            }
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
                    Box(Modifier.padding(start = (node.depth * 12).coerceAtMost(72).dp)) {
                        ListItem(
                            modifier =
                                if (entry == null) Modifier
                                else
                                    Modifier.semantics {
                                        toggleableState = ToggleableState(name in checked)
                                    },
                            contentPadding = PaddingValues(start = 8.dp),
                            colors =
                                ListItemDefaults.colors(
                                    containerColor =
                                        if (name == highlighted) MaterialTheme.colorScheme.primaryContainer
                                        else Color.Transparent
                                ),
                            onClick = {
                                when {
                                    entry == null -> toggle(node.key)
                                    locked -> menu.value = true
                                    else -> changeEntry(name, entry)
                                }
                            },
                            onLongClick = if (node.contextOnly) null else ({ menu.value = true }),
                            leadingContent =
                                if (entry == null) null
                                else {
                                    {
                                        Checkbox(
                                            name in checked,
                                            null,
                                            enabled = !locked && !pending,
                                        )
                                    }
                                },
                            trailingContent = {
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
                                    if (!node.contextOnly)
                                        Menu(
                                            "",
                                            actions,
                                            menu = menu,
                                            header =
                                                details?.let {
                                                    val count = it.getInt("samples")
                                                    "${it.getString("type")} ($count ${if (count == 1) "sample" else "samples"})"
                                                },
                                        )
                                }
                            },
                        ) {
                            EntryLabel(
                                label,
                                if (entry == null) node.count.toString()
                                else values.optString(name, "—"),
                                entry?.optJSONArray("sources")?.let { sources ->
                                    "Only in " +
                                        List(sources.length()) { sources.getString(it) }
                                            .joinToString()
                                },
                            )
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
    metadata?.let { fields ->
        AlertDialog(
            { metadata = null },
            title = { Text("Metadata") },
            confirmButton = {
                TextButton({ metadata = null }, ButtonDefaults.shapes()) { Text("Done") }
            },
            text = {
                SelectionContainer {
                    Column(Modifier.verticalScroll(rememberScrollState())) {
                        for (key in fields.keys().asSequence().sorted()) {
                            Text(key, style = MaterialTheme.typography.labelLarge)
                            Text(fields.getString(key), Modifier.padding(bottom = 12.dp))
                        }
                    }
                }
            },
        )
    }
}

internal fun JSONObject.bindingNames(): List<String> {
    val names = getJSONArray("entries")
    return List(names.length()) { names.getString(it) }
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
        title = { Text("Add to widget") },
        text = {
            LazyColumn {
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

fun Session.copy(text: String) {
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

enum class WidgetDisplay {
    Loading,
    Shown,
    Failed,
}

@Composable
fun Viewer(
    s: Session,
    row: JSONObject,
    tablet: Boolean,
    notesDraft: NotesDraft,
    swipe: PaneSwipe,
    display: MutableState<WidgetDisplay>,
    resize: PaneResize?,
) {
    val panes = row.rows("panes")
    val index = panes.indexOfFirst { it.getString("id") == row.optString("focus") }.coerceAtLeast(0)
    val pane = panes.getOrNull(index) ?: return
    val id = pane.getString("id")
    val widget = pane.optString("widget")
    val locked = row.optBoolean("locked")
    Box(Modifier.fillMaxSize()) {
        val preview = !s.cloud.has("dashboards")
        val wide = tablet && panes.size > 1
        val layout = row.optString("layout")
        val zoomed = if (wide) row.opt("zoomed") as? String else null
        val notes = pane.optString("type") == "notepad"
        // The phone layout can select another pane without restoring the zoomed one.
        LaunchedEffect(zoomed) {
            if (zoomed != null && zoomed != id) s.focus(row, zoomed)
        }
        // The zoomed pane that headers, notes and empty panes are placed for. It changes once the
        // renderer's panes have slid.
        var placedZoom by remember(row.optString("id"), wide) { mutableStateOf(zoomed) }
        val paneIds = panes.map { it.getString("id") }
        var placedPanes by remember(row.optString("id"), wide) { mutableStateOf(paneIds) }
        // Views over the renderer can't keep up with its panes, so it draws what's in them itself
        // while they slide.
        var sliding by remember(row.optString("id"), wide) { mutableStateOf(false) }
        fun placeZoom() {
            placedZoom = zoomed
            placedPanes = paneIds
            sliding = false
        }
        val colors = MaterialTheme.colorScheme
        val typography = MaterialTheme.typography
        val density = LocalDensity.current
        // How far each pane drawn here is scrolled, in pixels
        val scrolls = remember { mutableMapOf<String, () -> Int>() }
        // What the renderer shows besides the layout, which can be resized without loading the widgets again.
        val content =
            listOf(row.optString("id"), wide, locked, row.optJSONArray("computed")?.toString())
        var loaded by remember(display) { mutableStateOf<List<Any?>?>(null) }
        LaunchedEffect(
            preview,
            content,
            layout.ifEmpty { widget },
            zoomed,
            if (layout.isEmpty()) id else null,
        ) {
            if (preview) {
                placeZoom()
                return@LaunchedEffect
            }
            if (wide && loaded == content) {
                // Splitting or closing a pane ends the zoom too, but loads the panes again instead of
                // sliding them
                if (
                    placedZoom != zoomed &&
                        placedPanes == paneIds &&
                        !s.options.optBoolean("reduceMotion") &&
                        ValueAnimator.areAnimatorsEnabled()
                ) {
                    s.attempt {
                        val textZoom = s.viewer.textZoom
                        s.viewer.call(
                            "prepareSlide",
                            json(
                                "zoomed" to (zoomed != null),
                                "notes" to notesDraft.text,
                                "accent" to colors.primary.css(),
                                "header" to colors.onSurfaceVariant.css(),
                                "text" to colors.onSurface.css(),
                                "card" to colors.surfaceContainerHighest.css(),
                                "panes" to
                                    JSONObject(
                                        scrolls.mapValues { (_, scroll) ->
                                            json("scroll" to scroll() / density.density)
                                        }
                                    ),
                                "sizes" to
                                    json(
                                        "header" to typography.titleSmall.css(density, textZoom),
                                        "label" to typography.labelLarge.css(density, textZoom),
                                        "notes" to typography.bodyLarge.css(density, textZoom),
                                        "heading" to typography.titleLarge.css(density, textZoom),
                                    ),
                            ),
                        )
                        sliding = true
                    }
                }
                var synced = false
                s.attempt {
                    synced =
                        s.viewer.call("syncPanes", JSONObject(layout), zoomed) as? Boolean == true
                }
                if (synced) {
                    placeZoom()
                    resize?.refresh()
                    return@LaunchedEffect
                }
            }
            placeZoom()
            loaded = null
            if (
                (widget.isNotEmpty() && !notes) ||
                    layout.isNotEmpty() ||
                    row.rows("computed").isNotEmpty()
            ) {
                var result = WidgetDisplay.Failed
                s.attempt {
                    val tree =
                        if (layout.isNotEmpty()) JSONObject(layout)
                        else
                            json(
                                "kind" to "pane",
                                "id" to id,
                                "widget" to
                                    widget.takeIf { it.isNotEmpty() }?.let { JSONObject(it) },
                            )
                    s.viewer.call(
                        "show",
                        tree,
                        locked,
                        row.opt("computed") ?: JSONArray(),
                        s.options,
                        row.getString("id"),
                        if (wide || layout.isEmpty()) null else index,
                        zoomed,
                    )
                    result = WidgetDisplay.Shown
                }
                display.value = result
                if (result == WidgetDisplay.Shown) {
                    loaded = content
                    resize?.refresh()
                }
            }
        }
        val shown = display.value == WidgetDisplay.Shown
        val failed = display.value == WidgetDisplay.Failed
        Box(Modifier.fillMaxSize().clipToBounds().onSizeChanged { s.dashboardSize = it }) {
            val slide = !tablet && panes.size > 1 && !s.options.optBoolean("reduceMotion")
            if (wide) {
                BoxWithConstraints(
                    Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surfaceDim)
                ) {
                    if (!preview) Page(s.viewer)
                    // A dragged handle moves the panes before the dashboard changes.
                    val rects =
                        resize?.rects?.takeIf { resized ->
                            resized.map { it.getString("paneId") } ==
                                panes.map { it.getString("id") }
                        } ?: row.rows("rects")
                    panes.forEachIndexed { i, panel ->
                        val panelId = panel.getString("id")
                        if (placedZoom == null || placedZoom == panelId)
                            key(panelId) {
                                val rect =
                                    if (placedZoom == null) rects[i]
                                    else json("x" to 0, "y" to 0, "width" to 1, "height" to 1)
                                val width = maxWidth * rect.fraction("width")
                                val place =
                                    Modifier.absoluteOffset(
                                            maxWidth * rect.fraction("x"),
                                            maxHeight * rect.fraction("y"),
                                        )
                                        .size(width, maxHeight * rect.fraction("height"))
                                        .graphicsLayer { alpha = if (sliding) 0f else 1f }
                                        .padding(3.dp)
                                if (shown && !panel.needsOverlay())
                                    Box(place) {
                                        PaneHeader(
                                            s,
                                            row,
                                            panel,
                                            zoomed = zoomed != null,
                                            named = width >= 192.dp,
                                        )
                                    }
                                else
                                    Surface(
                                        place,
                                        shape = MaterialTheme.shapes.largeIncreased,
                                        color = MaterialTheme.colorScheme.surfaceBright,
                                    ) {
                                        PaneContent(s, row, panel, notesDraft, failed, scrolls)
                                    }
                            }
                    }
                    // Hidden buttons and notes would still take touches
                    if (sliding)
                        Box(
                            Modifier.matchParentSize().pointerInput(Unit) {
                                awaitPointerEventScope {
                                    while (true) awaitPointerEvent().changes.forEach { it.consume() }
                                }
                            }
                        )
                    if (resize != null && shown) PaneResizeHandles(s, resize, panes)
                }
            } else {
                if (!preview && (panes.size > 1 || !pane.needsOverlay())) Page(s.viewer)
                if (shown && panes.size > 1) {
                    LaunchedEffect(swipe, slide, index) {
                        snapshotFlow { if (slide) swipe.travel else 0f }
                            .collect { offset -> s.viewer.send("movePanes", index, index + offset) }
                    }
                }
                panes.forEachIndexed { i, panel ->
                    if (shown && !panel.needsOverlay()) return@forEachIndexed
                    val offset = i - index - (if (slide) swipe.travel else 0f)
                    if (kotlin.math.abs(offset) < 1f) {
                        key(panel.getString("id")) {
                            Surface(
                                Modifier.fillMaxSize()
                                    .graphicsLayer { translationX = offset * size.width }
                                    .then(
                                        if (i == index) Modifier
                                        else Modifier.clearAndSetSemantics {}
                                    )
                            ) {
                                PaneContent(s, row, panel, notesDraft, failed, scrolls)
                            }
                        }
                    }
                }
            }
            if (!wide && panes.size > 1) PaneMap(s, row, index, swipe)
        }
    }
}

/**
 * Fills the space the renderer leaves above each widget. A narrow pane only has room for the
 * widget's icon.
 */
@Composable
private fun PaneHeader(
    s: Session,
    row: JSONObject,
    pane: JSONObject,
    zoomed: Boolean,
    named: Boolean,
) {
    val title = pane.optString("title").ifEmpty { pane.paneName(s) }
    val color = MaterialTheme.colorScheme.onSurfaceVariant
    CompositionLocalProvider(LocalContentColor provides color) {
        Row(
            Modifier.fillMaxWidth()
                .height(48.dp)
                // Covers the renderer's own while they swap
                .background(
                    MaterialTheme.colorScheme.surfaceBright,
                    MaterialTheme.shapes.largeIncreased.copy(
                        bottomStart = CornerSize(0.dp),
                        bottomEnd = CornerSize(0.dp),
                    ),
                )
                .padding(start = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            WidgetIcon(pane.optString("type"), modifier = Modifier.size(20.dp))
            Text(
                if (named) title else "",
                Modifier.weight(1f).padding(start = 8.dp).semantics {
                    heading()
                    contentDescription = title
                },
                style = MaterialTheme.typography.titleSmall,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            WidgetOptionsButton(s, pane)
            IconButton(
                { s.change("zoom", row, pane = pane.getString("id")) },
                IconButtonDefaults.shapes(),
            ) {
                if (zoomed) Icon(Icons.Default.CloseFullscreen, "Restore pane")
                else Icon(Icons.Default.OpenInFull, "Zoom pane")
            }
        }
    }
}

private fun Color.css() = "#%06x".format(toArgb() and 0xffffff)

/** Sizes in CSS pixels, before the web view enlarges them by [textZoom] percent. */
private fun TextStyle.css(density: Density, textZoom: Int): JSONObject {
    val size = with(density) { fontSize.toDp() }.value * 100 / textZoom
    return json(
        "size" to size,
        // Compose keeps lines in proportion to large text, which grows less than small text
        "line" to size * lineHeight.value / fontSize.value,
        "spacing" to with(density) { letterSpacing.toDp() }.value,
    )
}

fun JSONObject.needsOverlay() = !has("type") || optString("type") == "notepad"

@Composable
private fun PaneContent(
    s: Session,
    row: JSONObject,
    pane: JSONObject,
    notesDraft: NotesDraft,
    failed: Boolean,
    scrolls: MutableMap<String, () -> Int>,
) {
    if (!s.cloud.has("dashboards") || !pane.needsOverlay()) {
        Column(
            Modifier.fillMaxSize(),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            WidgetIcon(
                pane.optString("type"),
                modifier = Modifier.size(40.dp),
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(12.dp))
            Text(pane.paneName(s), style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(16.dp))
            if (!failed) LinearProgressIndicator(Modifier.width(112.dp))
        }
        return
    }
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
            val scroll = rememberScrollState()
            TrackScroll(scrolls, id) { scroll.value }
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
                    .padding(16.dp)
                    .verticalScroll(scroll),
                textStyle =
                    MaterialTheme.typography.bodyLarge.copy(
                        color = LocalContentColor.current,
                        fontFamily = FontFamily.Monospace,
                        // Spaces letters like the renderer, which draws the notes while panes slide
                        textMotion = TextMotion.Animated,
                    ),
                cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
            )
        } else if (!pane.has("widget") && !locked) {
            val grid = rememberLazyGridState()
            TrackScroll(scrolls, id) {
                val info = grid.layoutInfo
                info.visibleItemsInfo.firstOrNull()?.let {
                    it.row * (it.size.height + info.mainAxisItemSpacing) - it.offset.y
                } ?: 0
            }
            Text(
                "Add widget",
                Modifier.align(Alignment.CenterHorizontally).padding(8.dp),
                style = MaterialTheme.typography.titleLarge,
            )
            LazyVerticalGrid(
                state = grid,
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
        } else
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Text("Empty pane") }
    }
}

@Composable
private fun TrackScroll(scrolls: MutableMap<String, () -> Int>, id: String, scroll: () -> Int) {
    DisposableEffect(scrolls, id) {
        scrolls[id] = scroll
        onDispose { scrolls.remove(id, scroll) }
    }
}

/** Change the widget in a pane, keeping the entries the new one accepts. */
fun Session.changeWidget(row: JSONObject, pane: JSONObject, choice: JSONObject) = launch {
    val type = choice.getString("id")
    val names = pane.bindingNames()
    val retained =
        if (choice.getBoolean("entries") && names.isNotEmpty()) {
            val known =
                (viewer.call("pickerEntries") as JSONArray).objects().associateBy {
                    it.getString("name")
                }
            names.filter { known[it]?.acceptsWidget(type) != false }.take(entryLimit(type))
        } else emptyList()
    change("widget", row, type, pane.getString("id"), retained, pane.optString("widget"))
}

@Composable
private fun ChangeWidget(s: Session, row: JSONObject, pane: JSONObject, dismiss: () -> Unit) {
    AlertDialog(
        onDismissRequest = dismiss,
        title = { Text(if (pane.has("widget")) "Change widget" else "Add widget") },
        text = {
            LazyColumn {
                items(s.cloud.rows("widgets")) { choice ->
                    val type = choice.getString("id")
                    ListItem(
                        selected = pane.optString("type") == type,
                        leadingContent = { WidgetIcon(type) },
                        onClick = {
                            dismiss()
                            if (type != pane.optString("type"))
                                s.changeWidget(row, pane, choice)
                        },
                    ) {
                        Text(choice.getString("name"))
                    }
                }
            }
        },
        confirmButton = { TextButton(dismiss, ButtonDefaults.shapes()) { Text("Cancel") } },
    )
}

@Composable
fun FormulaEditor(s: Session, row: JSONObject, initial: JSONObject, dismiss: () -> Unit) {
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
