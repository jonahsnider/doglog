package studio.doglog

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.*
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
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.input.pointer.*
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.input.pointer.util.addPointerInputChange
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.dp
import kotlin.math.abs
import kotlinx.coroutines.Job
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject

private fun JSONObject.paneName(s: Session) =
    s.cloud.rows("widgets").find { it.getString("id") == optString("type") }?.getString("name")
        ?: "Empty pane"

// Positive travel goes to the next pane. Velocity is in dp/s.
fun paneStep(travel: Float, velocity: Float): Int =
    when {
        velocity > 500f -> 1
        velocity < -500f -> -1
        travel > 0.5f -> 1
        travel < -0.5f -> -1
        else -> 0
    }

class PaneSwipe {
    var travel by mutableFloatStateOf(0f)
}

fun Modifier.paneSwipes(s: Session, dashboard: JSONObject, swipe: PaneSwipe): Modifier {
    val panes = dashboard.rows("panes")
    if (panes.size < 2) return this
    val index =
        panes.indexOfFirst { it.getString("id") == dashboard.optString("focus") }.coerceAtLeast(0)
    return pointerInput(swipe) {
        coroutineScope {
            var settling: Job? = null
            val edge = 24.dp.toPx()
            awaitEachGesture {
                val down = awaitFirstDown(requireUnconsumed = false)
                if (down.position.x !in edge..(size.width - edge)) return@awaitEachGesture
                val tracker = VelocityTracker()
                tracker.addPointerInputChange(down)
                val start =
                    awaitHorizontalTouchSlopOrCancellation(down.id) { change, _ ->
                        change.consume()
                    } ?: return@awaitEachGesture
                val delta = start.position - down.position
                if (abs(delta.y) >= abs(delta.x)) return@awaitEachGesture
                if (settling?.isActive == true) return@awaitEachGesture
                var lastMove = start.uptimeMillis
                fun move(change: PointerInputChange) {
                    lastMove = change.uptimeMillis
                    tracker.addPointerInputChange(change)
                    val travel = (down.position.x - change.position.x) / size.width
                    val pastEnd =
                        (index == 0 && travel < 0) || (index == panes.lastIndex && travel > 0)
                    swipe.travel =
                        if (pastEnd) travel * 0.55f / (1 + abs(travel) * 0.55f) else travel
                    change.consume()
                }
                move(start)
                val ended = horizontalDrag(start.id) { move(it) }
                val up = currentEvent.changes.firstOrNull { it.id == down.id }
                val step =
                    if (ended && up != null) {
                        val release = up.position - down.position
                        val paused = up.uptimeMillis - lastMove > 50
                        val velocity = if (paused) 0f else -tracker.calculateVelocity().x / density
                        if (abs(release.x) > abs(release.y)) paneStep(swipe.travel, velocity) else 0
                    } else 0
                val next = panes.getOrNull(index + step).takeIf { step != 0 }
                settling = launch {
                    if (!s.options.optBoolean("reduceMotion")) {
                        animate(
                            swipe.travel,
                            if (next == null) 0f else step.toFloat(),
                            animationSpec = tween(180),
                        ) { value, _ ->
                            swipe.travel = value
                        }
                    }
                    if (next != null)
                        s.change("focus", dashboard, pane = next.getString("id")).join()
                    swipe.travel = 0f
                }
            }
        }
    }
}

@Composable
fun PanePreview(s: Session, panes: List<JSONObject>, index: Int, swipe: PaneSwipe) {
    val step = if (swipe.travel < 0f) -1 else 1
    val pane = panes.getOrNull(index + step) ?: return
    Column(
        Modifier.fillMaxSize()
            .graphicsLayer { translationX = (step - swipe.travel) * size.width }
            .clearAndSetSemantics {},
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterVertically),
    ) {
        WidgetIcon(
            pane.optString("type"),
            modifier = Modifier.size(34.dp),
            tint = MaterialTheme.colorScheme.primary,
        )
        Text(pane.paneName(s), style = MaterialTheme.typography.titleMedium)
    }
}

@Composable
fun AddPaneButton(s: Session, dashboard: JSONObject, active: JSONObject) {
    if (dashboard.optBoolean("locked")) return
    IconButton(
        {
            s.change(
                "split",
                dashboard,
                pane = active.getString("id"),
                direction = if (active.getBoolean("right")) "row" else "column",
            )
        },
        IconButtonDefaults.shapes(),
        enabled = active.getBoolean("right") || active.getBoolean("down"),
    ) {
        Icon(Icons.Default.Add, "Add pane")
    }
}

@Composable
fun PaneTabs(s: Session, row: JSONObject, panes: List<JSONObject>, index: Int) {
    val active = panes.getOrNull(index) ?: return
    Row(
        Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (panes.size > 1) {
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
            LazyRow(Modifier.weight(1f, fill = false).selectableGroup(), state = state) {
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
        AddPaneButton(s, row, active)
    }
}

fun JSONObject.fraction(key: String) = getDouble(key).toFloat()

@Composable
fun BoxScope.PaneMap(s: Session, row: JSONObject, index: Int, swipe: PaneSwipe) {
    var previous by remember(row.getString("id")) { mutableIntStateOf(index) }
    var visible by remember(row.getString("id")) { mutableStateOf(false) }
    val moving = swipe.travel != 0f
    LaunchedEffect(row.getString("id"), index, moving) {
        if (moving || previous != index || visible) {
            previous = index
            visible = true
            if (moving) return@LaunchedEffect
            delay(1500)
            visible = false
        }
    }
    if (WindowInsets.isImeVisible) return
    val reduced = s.options.optBoolean("reduceMotion")
    AnimatedVisibility(
        visible,
        modifier = Modifier.align(Alignment.TopEnd).padding(top = 8.dp, end = 12.dp),
        enter =
            if (reduced) androidx.compose.animation.EnterTransition.None
            else fadeIn(MaterialTheme.motionScheme.fastEffectsSpec()),
        exit =
            if (reduced) androidx.compose.animation.ExitTransition.None
            else fadeOut(MaterialTheme.motionScheme.fastEffectsSpec()),
    ) {
        val colors = MaterialTheme.colorScheme
        Surface(shape = MaterialTheme.shapes.small, shadowElevation = 3.dp) {
            val rects = row.rows("rects")
            Canvas(
                Modifier.padding(4.dp).size(68.dp, 42.dp).pointerInput(row) {
                    detectTapGestures { tap ->
                        val x = tap.x / size.width
                        val y = tap.y / size.height
                        val hit =
                            rects.firstOrNull { rect ->
                                val left = rect.fraction("x")
                                val top = rect.fraction("y")
                                x in left..left + rect.fraction("width") &&
                                    y in top..top + rect.fraction("height")
                            }
                        if (hit != null) s.change("focus", row, pane = hit.getString("paneId"))
                    }
                }
            ) {
                val gap = 1.dp.toPx()
                rects.forEachIndexed { i, rect ->
                    drawRect(
                        lerp(
                            colors.surfaceVariant,
                            colors.primary,
                            (1f - abs(index + swipe.travel - i)).coerceIn(0f, 1f),
                        ),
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
