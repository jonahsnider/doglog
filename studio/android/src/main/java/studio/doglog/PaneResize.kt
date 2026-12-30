package studio.doglog

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.DragInteraction
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Redo
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.max
import kotlin.math.roundToInt
import kotlinx.coroutines.awaitCancellation
import org.json.JSONObject

/**
 * Resize mode's handles. The renderer owns the layout, its limits and snapping, and shows it while a handle is dragged.
 */
class PaneResize(private val s: Session, val dashboard: String) {
    private var places by mutableStateOf<JSONObject?>(null)
    val rects
        get() = places?.rows("rects").orEmpty()

    /** Null until the renderer has measured them. */
    val dividers
        get() = places?.rows("dividers")

    private var width = 0f
    private var height = 0f
    private var next: Pair<JSONObject, Float>? = null
    private var sending = false

    /** In dp, which are the page's pixels. */
    fun measure(width: Float, height: Float) {
        this.width = width
        this.height = height
        refresh()
    }

    fun refresh() {
        s.launch { update(s.viewer.call("paneDividers", width, height)) }
    }

    /** Send only the latest position, since the finger can move faster than the page draws. */
    fun drag(divider: JSONObject, position: Float) {
        next = divider to position
        if (sending) return
        sending = true
        s.launch {
                while (true) {
                    val (target, to) = next ?: break
                    next = null
                    update(call("dragDivider", target, to))
                }
            }
            .invokeOnCompletion { sending = false }
    }

    fun drop(divider: JSONObject, position: Float) {
        next = null
        finish { call("dropDivider", divider, position) }
    }

    fun reset(divider: JSONObject) = finish {
        s.viewer.call(
            "resetDivider",
            divider.getString("splitId"),
            divider.getInt("index"),
            width,
            height,
        )
    }

    fun cancel() {
        next = null
        s.viewer.send("cancelResize")
        refresh()
    }

    private suspend fun call(method: String, divider: JSONObject, position: Float) =
        s.viewer.call(
            method,
            divider.getString("splitId"),
            divider.getInt("index"),
            position,
            width,
            height,
        )

    private fun update(result: Any?) {
        if (result is JSONObject) places = result
    }

    private fun finish(send: suspend () -> Any?) =
        s.launch {
            val result = send()
            update(result)
            val resizes = (result as? JSONObject)?.optJSONArray("resizes")
            val row = row()
            if (resizes == null || resizes.length() == 0 || row == null) return@launch
            var saved = false
            s.change("resize", row, resizes = resizes) { saved = true }.join()
            val layout = row()?.optString("layout").orEmpty()
            if (!saved && layout.isNotEmpty()) {
                s.viewer.call("syncPanes", JSONObject(layout), null)
                refresh()
            }
        }

    private fun row() = s.dashboardList.find { it.getString("id") == dashboard }
}

@Composable
fun ResizeActions(s: Session, row: JSONObject, done: () -> Unit) {
    IconButton(
        { s.change("undo", row) },
        IconButtonDefaults.shapes(),
        enabled = row.optBoolean("undo"),
    ) {
        Icon(Icons.AutoMirrored.Filled.Undo, "Undo")
    }
    IconButton(
        { s.change("redo", row) },
        IconButtonDefaults.shapes(),
        enabled = row.optBoolean("redo"),
    ) {
        Icon(Icons.AutoMirrored.Filled.Redo, "Redo")
    }
    Button(done, ButtonDefaults.shapes(), Modifier.padding(horizontal = 8.dp)) { Text("Done") }
}

/** Covers the panes, so dragging a handle can't move something in a widget. */
@Composable
fun BoxWithConstraintsScope.PaneResizeHandles(
    s: Session,
    resize: PaneResize,
    panes: List<JSONObject>,
) {
    LaunchedEffect(resize, maxWidth, maxHeight) { resize.measure(maxWidth.value, maxHeight.value) }
    val dividers = resize.dividers
    Box(Modifier.fillMaxSize().pointerInput(Unit) { detectTapGestures {} }) {
        dividers?.forEach { divider ->
            key(divider.getString("splitId"), divider.getInt("index")) {
                fun name(id: String) =
                    panes.find { it.getString("id") == divider.getString(id) }?.paneName(s)
                        ?: "pane"
                ResizeHandle(
                    resize,
                    divider,
                    this@PaneResizeHandles.maxWidth,
                    this@PaneResizeHandles.maxHeight,
                    "Resize ${name("before")} and ${name("after")}",
                )
            }
        }
        if (dividers?.isEmpty() == true)
            Surface(
                Modifier.align(Alignment.Center),
                shape = MaterialTheme.shapes.extraLarge,
                color = MaterialTheme.colorScheme.surfaceContainerHighest,
            ) {
                Text(
                    "There isn’t enough room to resize these panes.",
                    Modifier.padding(horizontal = 20.dp, vertical = 12.dp),
                )
            }
    }
}

/** The touch target across a divider, also left clear at its ends for the dividers it meets. */
private val target = 48.dp

@Composable
private fun ResizeHandle(
    resize: PaneResize,
    divider: JSONObject,
    width: Dp,
    height: Dp,
    label: String,
) {
    val row = divider.getString("direction") == "row"
    val position = divider.fraction("position")
    val start = divider.fraction("start")
    val end = divider.fraction("end")
    val extent = if (row) width else height
    val across = if (row) height else width
    val length = max(across * (end - start) - target, target)
    val along = extent * position - target / 2
    val offset = across * ((start + end) / 2) - length / 2
    val current by rememberUpdatedState(divider)
    val pixels by rememberUpdatedState(with(LocalDensity.current) { extent.toPx() })
    val coordinates = remember { mutableStateOf<LayoutCoordinates?>(null, neverEqualPolicy()) }
    val interactions = remember { MutableInteractionSource() }
    val highlighted = divider.optBoolean("highlighted")
    // Dividers that move with the dragged one look pressed too.
    LaunchedEffect(highlighted) {
        if (highlighted) {
            val drag = DragInteraction.Start()
            try {
                interactions.emit(drag)
                awaitCancellation()
            } finally {
                interactions.tryEmit(DragInteraction.Stop(drag))
            }
        }
    }
    Box(
        Modifier.absoluteOffset(if (row) along else offset, if (row) offset else along)
            .size(if (row) target else length, if (row) length else target)
            .onGloballyPositioned { coordinates.value = it }
            .pointerInput(resize) { detectTapGestures(onDoubleTap = { resize.reset(current) }) }
            .pointerInput(resize, row) {
                // The handle moves with the finger, so measure from the screen instead of from it.
                fun finger(point: Offset) =
                    (coordinates.value?.localToRoot(point) ?: point).let { if (row) it.x else it.y }
                var origin = 0f
                var place = 0f
                detectDragGestures(
                    onDragStart = {
                        place = current.fraction("position")
                        origin = place - finger(it) / pixels
                    },
                    onDragEnd = { resize.drop(current, place) },
                    onDragCancel = { resize.cancel() },
                ) { change, _ ->
                    change.consume()
                    place = origin + finger(change.position) / pixels
                    resize.drag(current, place)
                }
            }
            .semantics(mergeDescendants = true) {
                contentDescription = label
                stateDescription = "${(position * 100).roundToInt()}%"
                progressBarRangeInfo = ProgressBarRangeInfo(position, 0f..1f, 19)
                setProgress { value ->
                    resize.drop(current, value)
                    true
                }
                customActions =
                    listOf(
                        CustomAccessibilityAction("Split evenly") {
                            resize.reset(current)
                            true
                        }
                    )
            },
        contentAlignment = Alignment.Center,
    ) {
        val color =
            if (highlighted) MaterialTheme.colorScheme.primary
            else MaterialTheme.colorScheme.outlineVariant
        Box(
            (if (row) Modifier.fillMaxHeight().width(2.dp) else Modifier.fillMaxWidth().height(2.dp))
                .background(color)
        )
        VerticalDragHandle(
            Modifier.rotate(if (row) 0f else 90f),
            colors =
                VerticalDragHandleDefaults.colors(
                    draggedColor = MaterialTheme.colorScheme.primary,
                    pressedColor = MaterialTheme.colorScheme.primary,
                ),
            interactionSource = interactions,
        )
    }
}
