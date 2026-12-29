package studio.doglog

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.animateRectAsState
import androidx.compose.animation.core.snap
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
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.lerp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.*
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.input.pointer.util.addPointerInputChange
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlinx.coroutines.Job
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject

fun JSONObject.paneName(s: Session) =
    opt("label") as? String
        ?: s.cloud
            .rows("widgets")
            .find { it.getString("id") == optString("type") }
            ?.getString("name")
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

/** How far the panes have moved from the shown one, which can be past several panes while scrubbing the tabs. */
class PaneSwipe {
    var travel by mutableFloatStateOf(0f)

    suspend fun settle(s: Session, dashboard: JSONObject, step: Int) {
        val panes = dashboard.rows("panes")
        val index = panes.paneIndex(dashboard)
        val next = panes.getOrNull(index + step).takeIf { step != 0 }
        if (!s.options.optBoolean("reduceMotion")) {
            animate(
                travel,
                if (next == null) 0f else step.toFloat(),
                animationSpec = tween(180),
            ) { value, _ ->
                travel = value
            }
        }
        if (next != null) s.focus(dashboard, next.getString("id")).join()
        travel = 0f
    }
}

private fun List<JSONObject>.paneIndex(dashboard: JSONObject) =
    indexOfFirst { it.getString("id") == dashboard.optString("focus") }.coerceAtLeast(0)

/** The pane at [x] along the tabs: an index at a tab's center, and a fraction between two. */
fun panePosition(x: Float, scrolled: Float, tab: Float, count: Int): Float =
    ((x + scrolled) / tab - 0.5f).coerceIn(0f, (count - 1).toFloat())

fun Modifier.paneSwipes(s: Session, dashboard: JSONObject, swipe: PaneSwipe): Modifier {
    val panes = dashboard.rows("panes")
    if (panes.size < 2) return this
    val index = panes.paneIndex(dashboard)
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
                settling = launch { swipe.settle(s, dashboard, step) }
            }
        }
    }
}

@Composable
fun AddPaneButton(s: Session, dashboard: JSONObject, active: JSONObject, enabled: Boolean) {
    if (dashboard.optBoolean("locked")) return
    val right = active.getBoolean("right")
    IconButton(
        {
            s.change(
                "split",
                dashboard,
                pane = active.getString("id"),
                direction = if (right) "row" else "column",
            )
        },
        IconButtonDefaults.shapes(),
        enabled = enabled && (right || active.getBoolean("down")),
    ) {
        Icon(Icons.Default.Add, "Add pane")
    }
}

private val paneTabSize = 48.dp

@Composable
fun PaneTabs(
    s: Session,
    row: JSONObject,
    panes: List<JSONObject>,
    index: Int,
    enabled: Boolean,
    swipe: PaneSwipe,
) {
    val active = panes.getOrNull(index) ?: return
    val shown = (index + swipe.travel).roundToInt().coerceIn(panes.indices)
    Row(
        Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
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
        LazyRow(
            Modifier.weight(1f, fill = false)
                .paneScrub(s, row, panes.size, index, swipe, state)
                .selectableGroup(),
            state = state,
        ) {
            itemsIndexed(panes, key = { _, panel -> panel.getString("id") }) { i, panel ->
                ShortNavigationBarItem(
                    selected = shown == i,
                    onClick = { s.focus(row, panel.getString("id")) },
                    label = null,
                    modifier = Modifier.size(paneTabSize),
                    icon = {
                        WidgetIcon(
                            panel.optString("type"),
                            "${panel.paneName(s)}, pane ${i + 1} of ${panes.size}",
                        )
                    },
                )
            }
        }
        AddPaneButton(s, row, active, enabled)
    }
}

/** Drags along the tabs move the panes with the finger, and scroll tabs that don't fit near either end. */
@Composable
private fun Modifier.paneScrub(
    s: Session,
    row: JSONObject,
    count: Int,
    index: Int,
    swipe: PaneSwipe,
    state: LazyListState,
): Modifier {
    var finger by remember(swipe) { mutableStateOf<Float?>(null) }
    val dashboard by rememberUpdatedState(row)
    val tab = with(LocalDensity.current) { paneTabSize.toPx() }
    fun follow(x: Float) {
        val scrolled = state.firstVisibleItemIndex * tab + state.firstVisibleItemScrollOffset
        swipe.travel = panePosition(x, scrolled, tab, count) - index
    }
    LaunchedEffect(swipe, finger != null) {
        if (finger == null) return@LaunchedEffect
        var last = withFrameNanos { it }
        while (true) {
            val now = withFrameNanos { it }
            val x = finger ?: break
            val direction =
                when {
                    x < tab -> -1
                    x > state.layoutInfo.viewportSize.width - tab -> 1
                    else -> 0
                }
            // One tab every 350 ms
            if (direction != 0 && state.scrollBy(direction * tab * (now - last) / 350_000_000f) != 0f)
                follow(x)
            last = now
        }
    }
    if (count < 2) return this
    return pointerInput(swipe) {
        coroutineScope {
            var settling: Job? = null
            awaitEachGesture {
                // Handle drags before the row scrolls or a tab is tapped.
                val pass = PointerEventPass.Initial
                val down = awaitFirstDown(requireUnconsumed = false, pass = pass)
                if (settling?.isActive == true) return@awaitEachGesture
                while (true) {
                    val change =
                        awaitPointerEvent(pass).changes.firstOrNull { it.id == down.id } ?: break
                    if (change.changedToUpIgnoreConsumed()) {
                        if (finger != null) change.consume()
                        break
                    }
                    val x = change.position.x
                    if (finger == null && abs(x - down.position.x) < viewConfiguration.touchSlop)
                        continue
                    finger = x
                    follow(x)
                    change.consume()
                }
                if (finger == null) return@awaitEachGesture
                finger = null
                settling = launch { swipe.settle(s, dashboard, swipe.travel.roundToInt()) }
            }
        }
    }
}

fun JSONObject.fraction(key: String) = getDouble(key).toFloat()

private fun JSONObject.paneBounds() =
    Rect(Offset(fraction("x"), fraction("y")), Size(fraction("width"), fraction("height")))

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
    val rects = row.rows("rects")
    if (index !in rects.indices) return
    val position = (index + swipe.travel).coerceIn(0f, rects.lastIndex.toFloat())
    val first = position.toInt()
    val target =
        lerp(
            rects[first].paneBounds(),
            rects[minOf(first + 1, rects.lastIndex)].paneBounds(),
            position - first,
        )
    val highlight by animateRectAsState(
        target,
        if (moving || reduced) snap() else MaterialTheme.motionScheme.fastSpatialSpec(),
    )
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
                        if (hit != null) s.focus(row, hit.getString("paneId"))
                    }
                }
            ) {
                val gap = 1.dp.toPx()
                val radius = CornerRadius(3.dp.toPx())
                fun tile(rect: Rect, color: Color) {
                    drawRoundRect(
                        color,
                        Offset(size.width * rect.left + gap, size.height * rect.top + gap),
                        Size(
                            (size.width * rect.width - 2 * gap).coerceAtLeast(0f),
                            (size.height * rect.height - 2 * gap).coerceAtLeast(0f),
                        ),
                        radius,
                    )
                }
                rects.forEach { tile(it.paneBounds(), colors.surfaceVariant) }
                tile(if (moving || reduced) target else highlight, colors.primary)
            }
        }
    }
}
