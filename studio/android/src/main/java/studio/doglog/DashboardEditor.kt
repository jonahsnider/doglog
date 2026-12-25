package studio.doglog

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import org.json.JSONObject

private fun JSONObject.paneName(s: Session) =
    s.cloud.rows("widgets").find { it.getString("id") == optString("type") }?.getString("name")
        ?: "Empty pane"

fun Modifier.paneSwipes(s: Session, dashboard: JSONObject): Modifier {
    val panes = dashboard.rows("panes")
    if (panes.size < 2) return this
    return pointerInput(dashboard) {
        var distance = 0f
        var inside = false
        val edge = 24.dp.toPx()
        detectHorizontalDragGestures(
            onDragStart = {
                distance = 0f
                inside = it.x in edge..(size.width - edge)
            },
            onHorizontalDrag = { _, dx -> distance += dx },
            onDragEnd = {
                if (inside && kotlin.math.abs(distance) >= 40.dp.toPx()) {
                    val current =
                        panes
                            .indexOfFirst { it.getString("id") == dashboard.optString("focus") }
                            .coerceAtLeast(0)
                    val next = panes.getOrNull(current + if (distance < 0) 1 else -1)
                    if (next != null) s.change("focus", dashboard, pane = next.getString("id"))
                }
            },
        )
    }
}

@Composable
fun ColumnScope.PaneTabs(s: Session, row: JSONObject, index: Int) {
    val panes = row.rows("panes")
    val state = rememberLazyListState()
    LaunchedEffect(index) {
        if (
            state.layoutInfo.visibleItemsInfo.none {
                it.index == index &&
                    it.offset >= 0 &&
                    it.offset + it.size <= state.layoutInfo.viewportEndOffset
            }
        ) {
            state.scrollToItem(index)
        }
    }
    LazyRow(Modifier.align(Alignment.CenterHorizontally).selectableGroup(), state = state) {
        itemsIndexed(panes, key = { _, panel -> panel.getString("id") }) { i, panel ->
            ShortNavigationBarItem(
                selected = index == i,
                onClick = { s.change("focus", row, pane = panel.getString("id")) },
                label = null,
                modifier = Modifier.size(48.dp),
                icon = {
                    WidgetIcon(
                        panel.optString("type"),
                        "${panel.paneName(s)}, pane ${i + 1} of ${panes.size}",
                    )
                },
            )
        }
    }
}

fun JSONObject.fraction(key: String) = getDouble(key).toFloat()

@Composable
fun BoxScope.PaneMap(row: JSONObject, index: Int) {
    var previous by remember(row.getString("id")) { mutableIntStateOf(index) }
    var visible by remember(row.getString("id")) { mutableStateOf(false) }
    LaunchedEffect(row.getString("id"), index) {
        if (previous != index) {
            previous = index
            visible = true
            delay(1500)
            visible = false
        }
    }
    if (!visible) return
    val colors = MaterialTheme.colorScheme
    Surface(
        Modifier.align(Alignment.TopEnd).padding(12.dp),
        shape = MaterialTheme.shapes.small,
        shadowElevation = 3.dp,
    ) {
        Canvas(Modifier.padding(4.dp).size(68.dp, 42.dp)) {
            val gap = 1.dp.toPx()
            row.rows("rects").forEachIndexed { i, rect ->
                drawRect(
                    if (index == i) colors.primary else colors.surfaceVariant,
                    Offset(
                        size.width * rect.fraction("x") + gap,
                        size.height * rect.fraction("y") + gap,
                    ),
                    Size(
                        (size.width * rect.fraction("width") - 2 * gap).coerceAtLeast(0f),
                        (size.height * rect.fraction("height") - 2 * gap).coerceAtLeast(0f),
                    ),
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DashboardEditor(s: Session, row: JSONObject, dismiss: () -> Unit, edit: (JSONObject) -> Unit) {
    val panes = row.rows("panes")
    val others =
        s.dashboards.filter {
            !it.optBoolean("folder") &&
                it.getString("id") != row.getString("id") &&
                it.opt("scope") == row.opt("scope") &&
                !it.optBoolean("locked")
        }
    var combine by remember { mutableStateOf<JSONObject?>(null) }
    ModalBottomSheet(
        onDismissRequest = dismiss,
        sheetState =
            rememberBottomSheetState(
                SheetValue.Hidden,
                setOf(SheetValue.Hidden, SheetValue.Expanded),
            ),
    ) {
        LazyColumn(Modifier.fillMaxWidth()) {
            item {
                Text(
                    "Edit dashboard",
                    Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                    style = MaterialTheme.typography.titleLarge,
                )
            }
            itemsIndexed(panes, key = { _, pane -> pane.getString("id") }) { index, pane ->
                val id = pane.getString("id")
                val name = pane.paneName(s)
                val bindings = pane.getJSONArray("entries")
                val menu = remember { mutableStateOf(false) }
                Item(
                    "${index+1}. $name",
                    if (bindings.length() > 0) bindings.getString(0) else "",
                    menu = menu,
                    end = {
                        Menu(
                            "Actions for pane ${index + 1}",
                            buildMap {
                                put(if (pane.has("widget")) "Edit widget" else "Add widget") {
                                    dismiss()
                                    edit(pane)
                                }
                                if (pane.optBoolean("right"))
                                    put("Split right") { s.change("split", row, pane = id) }
                                if (pane.optBoolean("down"))
                                    put("Split below") {
                                        s.change("split", row, pane = id, direction = "column")
                                    }
                                if (index > 0)
                                    put("Move earlier") {
                                        s.change(
                                            "reorder",
                                            row,
                                            pane = id,
                                            target = panes[index - 1].getString("id"),
                                            side = "left",
                                        )
                                    }
                                if (index < panes.lastIndex)
                                    put("Move later") {
                                        s.change(
                                            "reorder",
                                            row,
                                            pane = id,
                                            target = panes[index + 1].getString("id"),
                                            side = "right",
                                        )
                                    }
                                if (panes.size > 1) {
                                    put("Move to new dashboard") {
                                        s.change("detach", row, pane = id)
                                    }
                                    put("Close pane") { s.change("remove", row, pane = id) }
                                }
                                if (pane.has("widget"))
                                    put("Clear pane") {
                                        s.change(
                                            "widget",
                                            row,
                                            pane = id,
                                            previous = pane.getString("widget"),
                                        )
                                    }
                            },
                            Icons.Default.MoreVert,
                            menu = menu,
                        )
                    },
                ) {
                    dismiss()
                    edit(pane)
                }
            }
            if (others.isNotEmpty()) {
                item { Section("Combine with") }
                items(others) { other -> Item(other.getString("title")) { combine = other } }
            }
        }
    }
    combine?.let { other ->
        Confirm(
            "Move the panes from ${other.getString("title")} here and close that dashboard? Its notes and computed entries stay with the closed dashboard.",
            "Combine",
            { combine = null },
        ) {
            combine = null
            s.change("combine", row, target = other.getString("id"))
        }
    }
}
