@file:OptIn(
    androidx.compose.material3.ExperimentalMaterial3Api::class,
    androidx.compose.material3.adaptive.ExperimentalMaterial3AdaptiveApi::class,
)

package studio.doglog

import android.content.res.Configuration
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.snap
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.MenuOpen
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.material3.adaptive.currentWindowAdaptiveInfo
import androidx.compose.material3.adaptive.layout.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.toggleableState
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntRect
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Popup
import androidx.compose.ui.window.PopupPositionProvider
import androidx.core.view.WindowCompat
import kotlin.math.abs
import kotlinx.coroutines.*
import org.json.*

internal val Tab.icon: ImageVector
    get() =
        when (this) {
            Tab.Dashboards -> Icons.Default.Dashboard
            Tab.Logs -> Icons.Default.Folder
            Tab.Cloud -> Icons.Default.Cloud
            Tab.Settings -> Icons.Default.Settings
        }

@Composable
fun Studio(s: Session) {
    val dark =
        when (s.theme) {
            "dark" -> true
            "light" -> false
            else -> isSystemInDarkTheme()
        }
    val reduceMotion = s.options.optBoolean("reduceMotion")
    val configuration = LocalConfiguration.current
    val keyboardConnected =
        configuration.keyboard == Configuration.KEYBOARD_QWERTY &&
            configuration.hardKeyboardHidden == Configuration.HARDKEYBOARDHIDDEN_NO
    LaunchedEffect(keyboardConnected) {
        s.viewer.ready.await()
        s.viewer.send("setKeyboardConnected", keyboardConnected)
    }
    LaunchedEffect(dark, reduceMotion) {
        s.viewer.ready.await()
        s.viewer.send("updateOptions", s.options)
        s.library.ready.await()
        s.library.send("setAppearance", dark, reduceMotion)
    }
    val colors =
        if (dark)
            darkColorScheme(
                primary = Color(0xffffb4ab),
                primaryContainer = Color(0xff613532),
                onPrimaryContainer = Color(0xffffdad5),
                onPrimary = Color(0xff561412),
                surface = Color(0xff121212),
                surfaceDim = Color(0xff121212),
                surfaceBright = Color(0xff292120),
                surfaceContainerLow = Color(0xff251e1d),
                surfaceContainer = Color(0xff292120),
                surfaceContainerHigh = Color(0xff342b2a),
                surfaceContainerHighest = Color(0xff403735),
                onSecondaryContainer = Color(0xffffdad5),
                background = Color(0xff151110),
                secondaryContainer = Color(0xff613532),
            )
        else
            expressiveLightColorScheme()
                .copy(
                    primary = Color(0xff992f2b),
                    primaryContainer = Color(0xffffdad5),
                    onPrimaryContainer = Color(0xff641914),
                    surface = Color.White,
                    surfaceDim = Color(0xfff7efed),
                    surfaceBright = Color.White,
                    surfaceContainerLow = Color(0xfffcf8f7),
                    surfaceContainer = Color(0xfff7efed),
                    surfaceContainerHigh = Color(0xfff2e9e7),
                    surfaceContainerHighest = Color(0xffece3e1),
                    background = Color(0xfff6f2f1),
                    secondaryContainer = Color(0xffffdad5),
                    onSecondaryContainer = Color(0xff641914),
                )
    val view = LocalView.current
    SideEffect {
        val controller = WindowCompat.getInsetsController(s.activity.window, view)
        controller.isAppearanceLightStatusBars = !dark
        controller.isAppearanceLightNavigationBars = !dark
    }
    MaterialExpressiveTheme(colorScheme = colors) {
        val ready = s.cloud.has("dashboards")
        val dashboard = s.dashboardList.find { it.getString("id") == s.selected && it.has("panes") }
        val focusManager = LocalFocusManager.current
        val notesDraft = remember(s.selected) { NotesDraft() }
        val targetDraft = remember(s.target) { mutableStateOf(s.target) }
        val dashboards = s.tab == Tab.Dashboards
        val team = s.tab == Tab.Logs && s.teamLogs
        val size = LocalWindowInfo.current.containerSize
        val short = with(LocalDensity.current) { size.height.toDp() < 480.dp }
        val wide = !short && with(LocalDensity.current) { size.width.toDp() >= 800.dp }
        var listExpanded by rememberSaveable { mutableStateOf(true) }
        val viewing = dashboards && (wide || s.dashboardOpen)
        val showList = dashboards && !viewing
        val showSidebar = viewing && listExpanded
        val canGoBack = viewing && !wide
        var showEntries by rememberSaveable { mutableStateOf(false) }
        val pageState = rememberSaveableStateHolder()
        LaunchedEffect(s) { s.navigations.collect { showEntries = false } }
        BackHandler((!dashboards || canGoBack) && !showEntries) { s.back(wide) }
        var reveal by remember { mutableStateOf<String?>(null) }
        val openLog = rememberLogPicker(s)
        fun browse(pane: JSONObject, name: String? = null) {
            if (dashboard == null) return
            val id = pane.getString("id")
            reveal = name
            if (id == dashboard.optString("focus") || !dashboard.has("layout")) showEntries = true
            else s.change("focus", dashboard, pane = id) { showEntries = true }
        }
        LaunchedEffect(s.revealEntry) {
            val (pane, name) = s.revealEntry ?: return@LaunchedEffect
            s.revealEntry = null
            if (s.live == null && s.sources.isEmpty()) openLog()
            else
                dashboard
                    ?.rows("panes")
                    ?.find { it.getString("id") == pane }
                    ?.let { browse(it, name.ifEmpty { null }) }
        }
        val swipe =
            remember(
                viewing,
                wide,
                dashboard?.optString("id"),
                dashboard?.optString("focus"),
                dashboard?.rows("panes")?.map { it.getString("id") },
            ) {
                PaneSwipe()
            }
        val panes = dashboard?.rows("panes").orEmpty()
        val activeIndex =
            panes
                .indexOfFirst { it.getString("id") == dashboard?.optString("focus") }
                .coerceAtLeast(0)
        val active = panes.getOrNull(activeIndex)
        val display = remember(viewing, s.selected) { mutableStateOf(WidgetDisplay.Loading) }
        val controlsEnabled =
            ready &&
                (display.value != WidgetDisplay.Loading || active == null || active.needsOverlay())
        val widget = active?.takeUnless { it.needsOverlay() || (wide && panes.size > 1) }
        val resizable =
            viewing &&
                wide &&
                ready &&
                panes.size > 1 &&
                dashboard?.optBoolean("locked") == false &&
                !dashboard.has("zoomed")
        var resize by remember { mutableStateOf<PaneResize?>(null) }
        fun stopResizing() {
            resize = null
            s.viewer.send("cancelResize")
        }
        LaunchedEffect(resizable, s.selected) {
            if (resize != null && !(resizable && resize?.dashboard == s.selected)) stopResizing()
        }
        BackHandler(resize != null && !showEntries) { stopResizing() }
        // Panes beside each other sit on a frame that also covers the bars around them.
        val background =
            if (viewing && wide && panes.size > 1) MaterialTheme.colorScheme.surfaceDim
            else MaterialTheme.colorScheme.surface
        val workspace: @Composable () -> Unit = {
            Scaffold(
                containerColor = background,
                modifier = if (notesDraft.focusedPane != null) Modifier.imePadding() else Modifier,
                topBar = {
                    TopAppBar(
                        colors = TopAppBarDefaults.topAppBarColors(containerColor = background),
                        expandedHeight =
                            if (viewing && short) 48.dp
                            else TopAppBarDefaults.TopAppBarExpandedHeight,
                        modifier =
                            if (viewing && !wide && dashboard != null)
                                Modifier.paneSwipes(s, dashboard, swipe)
                            else Modifier,
                        title = {
                            Text(
                                when {
                                    viewing -> dashboard?.getString("title") ?: "DogLog Studio"
                                    team -> "Team logs"
                                    else -> s.tab.name
                                },
                                style =
                                    if (viewing && !wide) MaterialTheme.typography.titleMedium
                                    else MaterialTheme.typography.titleLarge,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        },
                        navigationIcon = {
                            Row {
                                if (team || canGoBack)
                                    IconButton({ s.back(wide) }, IconButtonDefaults.shapes()) {
                                        Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back")
                                    }
                                if (viewing && wide)
                                    IconButton(
                                        { listExpanded = !listExpanded },
                                        IconButtonDefaults.shapes(),
                                    ) {
                                        if (listExpanded)
                                            Icon(
                                                Icons.AutoMirrored.Filled.MenuOpen,
                                                "Hide dashboard list",
                                            )
                                        else Icon(Icons.Default.Menu, "Show dashboard list")
                                    }
                            }
                        },
                        actions = {
                            if (resize != null && dashboard != null) {
                                ResizeActions(s, dashboard) { stopResizing() }
                            } else if (viewing && notesDraft.focusedPane != null) {
                                IconButton(
                                    { focusManager.clearFocus() },
                                    IconButtonDefaults.shapes(),
                                ) {
                                    Icon(Icons.Default.Check, "Done")
                                }
                            } else {
                                if (showList) DashboardListActions(s)
                                if (viewing) {
                                    if (s.live == null && s.sources.isEmpty())
                                        AddSourceMenu(s) { open ->
                                            IconButton(
                                                open,
                                                IconButtonDefaults.shapes(),
                                                enabled = ready,
                                            ) {
                                                Icon(Icons.Default.FolderOpen, "Add a source")
                                            }
                                        }
                                    else
                                        IconButton(
                                            { showEntries = true },
                                            IconButtonDefaults.shapes(),
                                            enabled = ready,
                                        ) {
                                            Icon(Icons.Default.Search, "Browse entries")
                                        }
                                    if (
                                        widget != null &&
                                            (widget.optBoolean("options") ||
                                                s.cloud.rows("widgets").any {
                                                    it.getString("id") ==
                                                        widget.optString("type") &&
                                                        it.optBoolean("options")
                                                })
                                    )
                                        IconButton(
                                            { s.viewer.send("toggleWidgetOptions") },
                                            IconButtonDefaults.shapes(),
                                            enabled = display.value == WidgetDisplay.Shown,
                                        ) {
                                            Icon(Icons.Default.Settings, "Widget options")
                                        }
                                    if (dashboard != null)
                                        DashboardMenu(
                                            s,
                                            dashboard,
                                            pane = active,
                                            wide = wide,
                                            enabled = controlsEnabled,
                                            resize =
                                                if (
                                                    resizable &&
                                                        display.value == WidgetDisplay.Shown
                                                ) {
                                                    {
                                                        focusManager.clearFocus()
                                                        resize =
                                                            PaneResize(
                                                                s,
                                                                dashboard.getString("id"),
                                                            )
                                                    }
                                                } else null,
                                        ) {
                                            showEntries = true
                                        }
                                }
                            }
                        },
                    )
                },
                bottomBar = {
                    Column {
                        if (viewing) {
                            Column(
                                Modifier.windowInsetsPadding(
                                    WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal)
                                )
                            ) {
                                Playback(s, background)
                                if (!wide && dashboard != null && !WindowInsets.isImeVisible)
                                    PaneTabs(
                                        s,
                                        dashboard,
                                        panes,
                                        activeIndex,
                                        controlsEnabled,
                                        swipe,
                                    )
                            }
                        }
                        if (wide || viewing) Spacer(Modifier.navigationBarsPadding())
                        else
                            ShortNavigationBar {
                                for (tab in Tab.entries) ShortNavigationBarItem(
                                    selected = s.tab == tab,
                                    onClick = { s.selectTab(tab, wide) },
                                    icon = { Icon(tab.icon, null) },
                                    label = { Text(tab.name) },
                                )
                            }
                    }
                },
            ) { insets ->
                Box(Modifier.padding(insets).fillMaxSize()) {
                    if (s.renderersStarted) {
                        if (s.tab != Tab.Cloud) BackgroundPage(s.library)
                        if (!viewing || dashboard == null || !ready) BackgroundPage(s.viewer)
                    }
                    Surface(Modifier.fillMaxSize()) {
                        when (s.tab) {
                            Tab.Cloud -> Page(s.library)
                            Tab.Logs ->
                                pageState.SaveableStateProvider(if (team) "team" else "logs") {
                                    LogList(s, team)
                                }
                            Tab.Settings ->
                                pageState.SaveableStateProvider("settings") {
                                    Settings(s, targetDraft)
                                }
                            Tab.Dashboards ->
                                if (showList)
                                    pageState.SaveableStateProvider("sidebar") { DashboardList(s) }
                                else if (dashboard != null)
                                    Viewer(s, dashboard, wide, notesDraft, swipe, display, resize)
                                else
                                    Box(
                                        Modifier.fillMaxSize(),
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        if (!s.cloud.has("dashboards")) LoadingIndicator()
                                        else
                                            Button(
                                                { s.change("create") { s.home(it) } },
                                                ButtonDefaults.shapes(),
                                            ) {
                                                Text("New dashboard")
                                            }
                                    }
                        }
                    }
                    if (s.busy || s.uploading) LinearWavyProgressIndicator(Modifier.fillMaxWidth())
                }
            }
        }
        val sidebar: @Composable () -> Unit = {
            pageState.SaveableStateProvider("sidebar") { Sidebar(s) }
        }
        Row(Modifier.fillMaxSize()) {
            if (wide) {
                val railLabel =
                    TextAutoSize.StepBased(
                        minFontSize = 8.sp,
                        maxFontSize = MaterialTheme.typography.labelMedium.fontSize,
                    )
                WideNavigationRail() {
                    for (tab in Tab.entries) WideNavigationRailItem(
                        railExpanded = false,
                        selected = s.tab == tab,
                        onClick = { s.selectTab(tab, wide) },
                        icon = { Icon(tab.icon, null) },
                        label = { Text(tab.name, maxLines = 1, autoSize = railLabel) },
                    )
                }
            }
            if (wide) {
                val directive =
                    calculatePaneScaffoldDirective(currentWindowAdaptiveInfo())
                        .copy(
                            maxHorizontalPartitions = if (showSidebar) 2 else 1,
                            horizontalPartitionSpacerSize = 12.dp,
                        )
                ListDetailPaneScaffold(
                    directive = directive,
                    value =
                        calculateThreePaneScaffoldValue(
                            directive.maxHorizontalPartitions,
                            ListDetailPaneScaffoldDefaults.adaptStrategies(),
                            null,
                        ),
                    listPane = {
                        if (showSidebar)
                            Surface(
                                Modifier.preferredWidth(300.dp).fillMaxSize(),
                                color = MaterialTheme.colorScheme.surfaceContainerLow,
                            ) {
                                Box(Modifier.systemBarsPadding()) { sidebar() }
                            }
                    },
                    detailPane = { workspace() },
                    modifier =
                        Modifier.fillMaxSize()
                            .background(MaterialTheme.colorScheme.surfaceContainerLow),
                )
            } else workspace()
        }
        CommandPalette(
            s,
            wide,
            dashboard.takeIf { dashboards && ready },
            if (viewing && (s.live != null || s.sources.isNotEmpty())) ({ showEntries = true })
            else null,
        )
        if (showEntries) {
            EntrySheet({ showEntries = false }) { short ->
                Box(Modifier.weight(1f, fill = false)) {
                    pageState.SaveableStateProvider("entries") {
                        EntryBrowser(
                            s,
                            short,
                            wide,
                            dashboard,
                            active,
                            reveal,
                            { reveal = null },
                        ) {
                            showEntries = false
                        }
                    }
                }
                if (!WindowInsets.isImeVisible)
                    Playback(
                        s,
                        BottomSheetDefaults.ContainerColor,
                        Modifier.padding(top = 8.dp),
                        compact = true,
                    )
            }
        }
        s.widgetOptions?.let { WidgetOptionsSheet(s, it) }
        if (s.connecting) ConnectDialog(s)
        s.pendingUrl?.let { url ->
            Prompt("Open from URL", url, "Open", { s.pendingUrl = null }) {
                s.open { s.logs.download(it) }
            }
        }
        val locate =
            rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
                val file = s.missing
                s.missing = null
                if (uri != null && file != null) s.locate(file, uri)
            }
        s.missing?.let { file ->
            AlertDialog(
                onDismissRequest = { s.missing = null },
                text = { Text("Studio can’t open ${file.name}.") },
                confirmButton = {
                    TextButton({ locate.launch(arrayOf("*/*")) }, ButtonDefaults.shapes()) {
                        Text("Locate file")
                    }
                },
                dismissButton = {
                    TextButton({ s.missing = null }, ButtonDefaults.shapes()) { Text("Cancel") }
                },
            )
        }
        s.alert?.let { message ->
            AlertDialog(
                onDismissRequest = { s.alert = null },
                text = { Text(message) },
                confirmButton = {
                    TextButton({ s.alert = null }, ButtonDefaults.shapes()) { Text("OK") }
                },
            )
        }
    }
}

@Composable
fun EntrySheet(dismiss: () -> Unit, content: @Composable ColumnScope.(Boolean) -> Unit) {
    val short =
        with(LocalDensity.current) { LocalWindowInfo.current.containerSize.height.toDp() < 480.dp }
    ModalBottomSheet(
        onDismissRequest = dismiss,
        dragHandle =
            if (short) null
            else {
                { BottomSheetDefaults.DragHandle() }
            },
        sheetState =
            rememberBottomSheetState(
                SheetValue.Hidden,
                setOf(SheetValue.Hidden, SheetValue.Expanded),
            ),
    ) {
        content(short)
    }
}

@Composable
private fun Sidebar(s: Session) {
    Column(Modifier.fillMaxSize()) {
        Row(
            Modifier.fillMaxWidth().padding(start = 28.dp, end = 12.dp, top = 8.dp, bottom = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("Dashboards", Modifier.weight(1f), style = MaterialTheme.typography.titleLarge)
            DashboardListActions(s)
        }
        Box(Modifier.weight(1f)) {
            DashboardList(s, sidebar = true)
        }
        Item("Command palette", leading = { Icon(Icons.Default.Search, null) }) {
            s.commands = true
        }
    }
}

@Composable
fun BackgroundPage(renderer: Renderer) {
    AndroidView(
        { renderer.attach() },
        Modifier.fillMaxSize(),
        update = {
            it.importantForAccessibility =
                android.view.View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        },
    )
}

@Composable
fun Page(renderer: Renderer) {
    AndroidView(
        factory = { renderer.attach() },
        modifier = Modifier.fillMaxSize(),
        update = {
            it.importantForAccessibility = android.view.View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
        },
    )
}

@Composable
fun Prompt(
    title: String,
    initial: String,
    action: String,
    dismiss: () -> Unit,
    multiline: Boolean = false,
    /** What saving a blank value restores, shown as the placeholder. Blank values can't be saved without it. */
    automatic: String? = null,
    save: (String) -> Unit,
) {
    var value by remember { mutableStateOf(initial) }
    AlertDialog(
        onDismissRequest = dismiss,
        title = { Text(title) },
        text = {
            OutlinedTextField(
                value,
                { value = it },
                placeholder = automatic?.let { { Text(it) } },
                singleLine = !multiline,
                minLines = if (multiline) 5 else 1,
            )
        },
        confirmButton = {
            TextButton(
                {
                    save(if (multiline) value else value.trim())
                    dismiss()
                },
                ButtonDefaults.shapes(),
                enabled = multiline || automatic != null || value.isNotBlank(),
            ) {
                Text(action)
            }
        },
        dismissButton = { TextButton(dismiss, ButtonDefaults.shapes()) { Text("Cancel") } },
    )
}

/** Asks for a time and stays open until [save] accepts it. [save] returns what's wrong with the text, if anything. */
@Composable
fun TimePrompt(
    s: Session,
    title: String,
    label: String,
    action: String,
    initial: String,
    dismiss: () -> Unit,
    placeholder: String = "",
    blankHint: String? = null,
    save: suspend (String) -> String?,
) {
    var value by remember {
        mutableStateOf(TextFieldValue(initial, TextRange(0, initial.length)))
    }
    var problem by remember { mutableStateOf<String?>(null) }
    val focus = remember { FocusRequester() }
    val valid = blankHint != null || value.text.isNotBlank()
    val submit: () -> Unit = {
        if (value.text == initial) dismiss()
        else if (valid)
            s.launch {
                problem = save(value.text)
                if (problem == null) dismiss()
            }
    }
    AlertDialog(
        onDismissRequest = dismiss,
        title = { Text(title) },
        text = {
            OutlinedTextField(
                value,
                {
                    if (it.text != value.text) problem = null
                    value = it
                },
                Modifier.focusRequester(focus),
                label = { Text(label) },
                placeholder = { Text(placeholder) },
                supportingText = (problem ?: blankHint)?.let { { Text(it) } },
                isError = problem != null,
                singleLine = true,
                keyboardOptions =
                    KeyboardOptions(
                        autoCorrectEnabled = false,
                        keyboardType = KeyboardType.Ascii,
                        imeAction = ImeAction.Done,
                    ),
                keyboardActions = KeyboardActions { submit() },
            )
            LaunchedEffect(Unit) { focus.requestFocus() }
        },
        confirmButton = {
            TextButton(submit, ButtonDefaults.shapes(), enabled = valid) { Text(action) }
        },
        dismissButton = { TextButton(dismiss, ButtonDefaults.shapes()) { Text("Cancel") } },
    )
}

@Composable
fun Confirm(
    title: String,
    action: String,
    dismiss: () -> Unit,
    message: String? = null,
    accept: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = dismiss,
        title = { Text(title) },
        text = message?.let { { Text(it) } },
        confirmButton = {
            TextButton(
                {
                    dismiss()
                    accept()
                },
                ButtonDefaults.shapes(),
            ) {
                Text(action)
            }
        },
        dismissButton = { TextButton(dismiss, ButtonDefaults.shapes()) { Text("Cancel") } },
    )
}

@Composable
fun ActionMenu(
    expanded: Boolean,
    dismiss: () -> Unit,
    content: @Composable ColumnScope.() -> Unit,
) {
    DropdownMenuPopup(expanded, dismiss) {
        DropdownMenuGroup(
            MenuDefaults.groupShapes(),
            Modifier.verticalScroll(rememberScrollState()),
            content = content,
        )
    }
}

@Composable
fun ListSearch(
    query: String,
    change: (String) -> Unit,
    hint: String,
    modifier: Modifier = Modifier,
    submit: (() -> Unit)? = null,
) {
    val focusManager = LocalFocusManager.current
    SearchBarDefaults.InputField(
        query = query,
        onQueryChange = change,
        onSearch = { submit?.invoke() ?: focusManager.clearFocus() },
        expanded = false,
        onExpandedChange = {},
        modifier =
            modifier
                .fillMaxWidth()
                .background(
                    SearchBarDefaults.colors().containerColor,
                    SearchBarDefaults.inputFieldShape,
                ),
        placeholder = { Text(hint) },
        leadingIcon = { Icon(Icons.Default.Search, null) },
        trailingIcon =
            if (query.isEmpty()) null
            else {
                { IconButton({ change("") }) { Icon(Icons.Default.Close, "Clear search") } }
            },
    )
}

@Composable
fun Menu(
    label: String,
    actions: Map<String, () -> Unit>,
    icon: ImageVector? = null,
    menu: MutableState<Boolean> = remember { mutableStateOf(false) },
    header: String? = null,
) {
    Box {
        if (icon != null)
            IconButton({ menu.value = true }, IconButtonDefaults.shapes()) { Icon(icon, label) }
        else if (label.isEmpty())
            IconButton({ menu.value = true }, IconButtonDefaults.shapes()) {
                Icon(Icons.Default.MoreVert, "More actions")
            }
        else TextButton({ menu.value = true }, ButtonDefaults.shapes()) { Text(label) }
        MenuActions(menu, actions, header)
    }
}

@Composable
fun MenuActions(
    menu: MutableState<Boolean>,
    actions: Map<String, () -> Unit>,
    header: String? = null,
) {
    ActionMenu(menu.value, { menu.value = false }) {
        if (header != null)
            Text(
                header,
                Modifier.padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 8.dp),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        actions.entries.forEachIndexed { index, (text, action) ->
            DropdownMenuItem(
                shape = MenuDefaults.itemShape(index, actions.size).shape,
                text = { Text(text) },
                onClick = {
                    menu.value = false
                    action()
                },
            )
        }
    }
}

@Composable
fun Section(label: String) {
    Text(
        label,
        Modifier.padding(start = 8.dp, top = 16.dp, bottom = 6.dp),
        style = MaterialTheme.typography.titleSmall,
        color = MaterialTheme.colorScheme.primary,
    )
}

@Composable
fun Item(
    title: String,
    detail: String = "",
    detailLines: Int = 2,
    end: @Composable (() -> Unit)? = null,
    leading: @Composable (() -> Unit)? = null,
    menu: MutableState<Boolean>? = null,
    checked: Boolean? = null,
    secondaryTitle: String? = null,
    /** Ends the title's line when there's a `secondaryTitle`, or goes below it when it doesn't fit */
    titleEnd: String = "",
    /** Ends the detail's line */
    detailEnd: String = "",
    /** Offsets of the characters in the title that match a search */
    highlights: Set<Int> = emptySet(),
    highlighted: Boolean = false,
    /** Its place in a group of items drawn as one card, and how many there are */
    segment: Pair<Int, Int>? = null,
    action: (() -> Unit)?,
) {
    val content = @Composable {
        if (secondaryTitle == null) {
            val matched =
                SpanStyle(MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold)
            val text = buildAnnotatedString {
                append(title)
                for (offset in highlights) addStyle(matched, offset, offset + 1)
            }
            Text(text, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        else SpacedLine(titleEnd) {
            Row(it, Arrangement.spacedBy(8.dp)) {
                Text(title, Modifier.alignByBaseline(), style = MaterialTheme.typography.titleMedium)
                if (secondaryTitle.isNotEmpty()) Text(
                    secondaryTitle,
                    Modifier.alignByBaseline(),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
    val supporting: @Composable (() -> Unit)? =
        if (detail.isEmpty() && detailEnd.isEmpty()) null
        else ({
            SpacedLine(detailEnd) {
                Text(detail, it, maxLines = detailLines, overflow = TextOverflow.Ellipsis)
            }
        })
    val colors =
        ListItemDefaults.colors(
            containerColor =
                if (highlighted) MaterialTheme.colorScheme.primaryContainer
                else if (segment != null) MaterialTheme.colorScheme.surfaceContainer
                else Color.Transparent
        )
    if (action == null)
        ListItem(
            headlineContent = content,
            supportingContent = supporting,
            colors = colors,
            leadingContent = leading,
            trailingContent = end,
        )
    else
        ListItem(
            modifier =
                (if (checked == null) Modifier
                else Modifier.semantics { toggleableState = ToggleableState(checked) }).then(
                    if (segment == null) Modifier
                    else Modifier.padding(bottom = ListItemDefaults.SegmentedGap)
                ),
            shapes =
                if (segment == null) ListItemDefaults.shapes()
                else ListItemDefaults.segmentedShapes(segment.first, segment.second),
            content = content,
            supportingContent = supporting,
            colors = colors,
            leadingContent = leading,
            trailingContent = end,
            onClick = action,
            onLongClick = if (menu == null) null else ({ menu.value = true }),
        )
}

/** Puts secondary text at the end of a line, or below its start when it doesn't fit. */
@Composable
private fun SpacedLine(end: String, start: @Composable (Modifier) -> Unit) {
    if (end.isEmpty()) return start(Modifier)
    FlowRow(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) {
        start(Modifier.alignByBaseline().padding(end = 8.dp))
        Text(
            end,
            Modifier.alignByBaseline(),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
fun Toggle(
    title: String,
    checked: Boolean,
    detail: String? = null,
    change: (Boolean) -> Unit,
) {
    ListItem(
        checked = checked,
        onCheckedChange = change,
        supportingContent = detail?.let { { Text(it) } },
        trailingContent = { Switch(checked, null) },
        colors =
            ListItemDefaults.colors(
                containerColor = Color.Transparent,
                selectedContainerColor = Color.Transparent,
            ),
    ) {
        Text(title)
    }
}

val themes = mapOf("system" to "System", "light" to "Light", "dark" to "Dark")

private val timelineOptions =
    mapOf(
        "timelineAlerts" to "Show alerts",
        "timelineShifts" to "Show active hub shifts",
        "timelineCompress" to "Skip idle time",
    )

@Composable
fun PreferencePicker(
    title: String,
    current: String,
    choices: Map<String, String>,
    enabled: Boolean = true,
    /** Choices from the team's Cloud, marked with a cloud */
    cloud: Set<String> = emptySet(),
    select: (String) -> Unit,
) {
    var expanded by remember { mutableStateOf(false) }
    Box {
        ListItem(
            content = { Text(title) },
            trailingContent = {
                Text(choices[current].orEmpty(), color = MaterialTheme.colorScheme.primary)
            },
            enabled = enabled,
            onClick = { expanded = true },
            colors = ListItemDefaults.colors(containerColor = Color.Transparent),
        )
        ActionMenu(expanded, { expanded = false }) {
            choices.entries.forEachIndexed { index, (key, label) ->
                SelectableDropdownMenuItem(
                    selected = key == current,
                    shapes = MenuDefaults.itemShape(index, choices.size),
                    text = { Text(label) },
                    selectedLeadingIcon = { Icon(Icons.Default.Check, null) },
                    trailingContent =
                        if (key in cloud) ({ Icon(Icons.Default.Cloud, "Cloud robot") }) else null,
                    onClick = {
                        expanded = false
                        select(key)
                    },
                )
            }
        }
    }
}

@Composable
fun Settings(s: Session, draft: MutableState<String>) {
    var text by draft
    val target = RobotTarget(text, s.cloud.optString("teamNumber"))
    LazyColumn(contentPadding = PaddingValues(12.dp)) {
        item {
            Section("Robot connection")
            RobotTargetField(text, { text = it }, target, Modifier.fillMaxWidth())
            if (target.saved != s.target)
                TextButton(
                    {
                        s.saveTarget(target.saved)
                        text = target.saved
                    },
                    ButtonDefaults.shapes(),
                    enabled = target.valid,
                ) {
                    Text("Save connection")
                }
            Toggle(
                "Reduce live bandwidth",
                s.options.optBoolean("reduceLiveBandwidth"),
                "Update fields outside the current dashboard less often.",
            ) {
                s.setOption("reduceLiveBandwidth", it)
            }
            val projects = s.cloud.rows("robotProjects")
            if (projects.isNotEmpty()) {
                Section("Robot projects")
                for (project in projects) {
                    val robots = project.getJSONArray("robots")
                    Item(
                        project.getString("name"),
                        List(robots.length()) { robots.getString(it) }.joinToString(", "),
                        detailLines = Int.MAX_VALUE,
                        leading = { Icon(Icons.Default.Cloud, "Cloud project") },
                        action = null,
                    )
                }
            }
            Section("Appearance")
            PreferencePicker("Theme", s.theme, themes) {
                s.setOption("theme", it)
            }
            if (s.cloud.has("unitChoices")) {
                Section("Preferred units")
                for (choice in s.cloud.rows("unitChoices")) {
                    val key = choice.getString("key")
                    val choices = buildMap {
                        put("auto", "Automatic (${choice.getString("automatic")})")
                        val values = choice.getJSONArray("values")
                        for (i in 0 until values.length()) {
                            val value = values.getString(i)
                            put(value, if (value == "logged") "As logged" else value)
                        }
                    }
                    PreferencePicker(
                        choice.getString("label"),
                        s.cloud.optJSONObject("units")?.optString(key, "auto") ?: "auto",
                        choices,
                        !s.cloud.optBoolean("unitsReadOnly"),
                    ) { value ->
                        s.launch { s.library.call("setUnit", key, value) }
                    }
                }
            }
            Section("Accessibility")
            Toggle("High contrast in widgets", s.options.optBoolean("highContrast")) {
                s.setOption("highContrast", it)
            }
            PreferencePicker(
                "Visualization colors",
                s.options.optString("visualizationPalette", "default"),
                mapOf(
                    "default" to "Default",
                    "protan" to "Red–green (protan)",
                    "deutan" to "Red–green (deutan)",
                    "tritan" to "Blue–yellow (tritan)",
                ),
            ) {
                s.setOption("visualizationPalette", it)
            }
            Toggle("Reduce motion", s.options.optBoolean("reduceMotion")) {
                s.setOption("reduceMotion", it)
            }
            if (s.cloud.has("sharingName") && !s.cloud.optBoolean("signedIn")) {
                Section("Sharing")
                val current = s.cloud.getString("sharingName")
                var name by rememberSaveable(current) { mutableStateOf(current) }
                OutlinedTextField(
                    name,
                    { name = it },
                    Modifier.fillMaxWidth(),
                    singleLine = true,
                    label = { Text("Name") },
                    supportingText = { Text("Shown to others in shared dashboards") },
                )
                if (name != current)
                    TextButton(
                        { s.launch { s.library.call("setSharingName", name) } },
                        ButtonDefaults.shapes(),
                    ) {
                        Text("Save name")
                    }
            }
            Section("Timeline")
            for ((key, title) in timelineOptions) Toggle(title, s.options.optBoolean(key, true)) {
                s.setOption(key, it)
            }
            Toggle("Media controls", s.options.optBoolean("mediaControls")) {
                s.setOption("mediaControls", it)
            }
            AboutLinks()
        }
    }
}

@Composable
private fun rememberLogPicker(s: Session): () -> Unit {
    val picker =
        rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
            uris.forEach { uri -> s.open { s.logs.import(uri) } }
        }
    return { picker.launch(arrayOf("*/*")) }
}

@Composable
fun OpenLogButton(s: Session) {
    val open = rememberLogPicker(s)
    if (s.tab != Tab.Logs) {
        Button(open, ButtonDefaults.shapes(), Modifier.fillMaxWidth()) { Text("Open log") }
        return
    }
    val menu = remember { mutableStateOf(false) }
    SplitButtonLayout(
        leadingButton = {
            SplitButtonDefaults.LeadingButton(onClick = open, modifier = Modifier.fillMaxWidth()) {
                Text("Open log")
            }
        },
        trailingButton = {
            Box {
                SplitButtonDefaults.TrailingButton(
                    checked = menu.value,
                    onCheckedChange = { menu.value = it },
                ) {
                    Icon(Icons.Default.ArrowDropDown, "More ways to open a log")
                }
                MenuActions(menu, mapOf("Open from URL…" to { s.pendingUrl = "" }))
            }
        },
    )
}

@Composable
fun LogList(s: Session, team: Boolean) {
    if (team) {
        TeamLogs(s)
        return
    }
    LazyColumn(
        contentPadding = PaddingValues(12.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        item {
            OpenLogButton(s)
            RobotDownloads(s)
            if (s.cloud.optBoolean("ready"))
                Item("Team logs", s.cloud.optString("team")) { s.teamLogs = true }
            RecentLogs(s)
        }
    }
}

@Composable
fun Playback(s: Session, color: Color, modifier: Modifier = Modifier, compact: Boolean = false) {
    val state = s.playback
    if (!state.has("percent")) return
    Surface(modifier, color = color) {
        BoxWithConstraints(Modifier.padding(horizontal = 12.dp)) {
            val inline = !compact && maxWidth >= 600.dp
            val stackTime = maxWidth - 128.dp < 120.dp * LocalDensity.current.fontScale
            Column {
                if (!inline) PlaybackTrack(s, compact)
                if (!compact)
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        FilledIconButton(
                            { s.viewer.send("togglePlayback") },
                            IconButtonDefaults.shapes(),
                        ) {
                            Crossfade(
                                state.optBoolean("playing"),
                                animationSpec =
                                    if (s.options.optBoolean("reduceMotion")) snap()
                                    else MaterialTheme.motionScheme.fastEffectsSpec(),
                            ) { playing ->
                                if (playing) Icon(Icons.Default.Pause, "Pause")
                                else Icon(Icons.Default.PlayArrow, "Play")
                            }
                        }
                        val live = state.optBoolean("live")
                        val elapsed = state.optString("elapsed")
                        val duration = s.track.optString("duration")
                        TimeButton(s) {
                            Text(
                                when {
                                    live -> elapsed
                                    stackTime -> "$elapsed\n$duration"
                                    else -> "$elapsed / $duration"
                                },
                                style =
                                    MaterialTheme.typography.labelLarge.copy(
                                        fontFeatureSettings = "tnum"
                                    ),
                                maxLines = 2,
                                modifier = Modifier.padding(horizontal = if (inline) 12.dp else 8.dp),
                            )
                        }
                        if (!inline) Spacer(Modifier.weight(1f))
                        if (live) {
                            val following = state.optBoolean("following")
                            TextButton(
                                { s.viewer.send(if (following) "togglePlayback" else "goLive") },
                                ButtonDefaults.shapes(),
                            ) {
                                Text(if (following) "Live" else "Go live")
                            }
                        }
                        if (inline) Box(Modifier.weight(1f)) { PlaybackTrack(s) }
                        PlaybackMenu(s)
                    }
            }
        }
    }
}

/** The current time, which opens a dialog for typing one to go to. */
@Composable
private fun TimeButton(
    s: Session,
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit,
) {
    var time by remember { mutableStateOf<String?>(null) }
    Column(
        modifier
            .clip(MaterialTheme.shapes.small)
            .clickable(onClickLabel = "Go to time", role = Role.Button) {
                time = s.playback.optString("elapsed")
            }
            .heightIn(min = 48.dp),
        verticalArrangement = Arrangement.Center,
        content = content,
    )
    time?.let { initial ->
        TimePrompt(s, "Go to time", "Time", "Go", initial, { time = null }) {
            s.viewer.call("goToTime", it) as? String
        }
    }
}

@Composable
private fun PlaybackTrack(s: Session, compact: Boolean = false) {
    val state = s.playback
    var scrub by remember { mutableStateOf<Float?>(null) }
    Row(verticalAlignment = Alignment.CenterVertically) {
        if (compact) {
            TimeButton(s, Modifier.padding(end = 12.dp)) {
                Text(state.optString("elapsed"), style = MaterialTheme.typography.labelMedium)
                Text(
                    s.track.optString("duration"),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        val marks = remember(s.track) { s.track.rows("marks") }
        val colors = MaterialTheme.colorScheme
        val trackBackground = if (compact) BottomSheetDefaults.ContainerColor else colors.surface
        val dataEnd = s.track.optDouble("end", 100.0).toFloat()
        val sections =
            remember(s.track) {
                val starts = s.track.optJSONArray("sections") ?: JSONArray()
                List(starts.length()) { starts.getDouble(it).toFloat() }
            }
        var trackWidth by remember { mutableFloatStateOf(1f) }
        // How much of the track a dp takes, as a percent
        val dp = with(LocalDensity.current) { 1.dp.toPx() } / trackWidth * 100
        val position = (scrub ?: state.optDouble("percent", 0.0).toFloat()).coerceAtMost(dataEnd)
        val slider = remember { SliderState(position / 100) }
        SideEffect { slider.value = position / 100 }
        var preview by remember { mutableStateOf<JSONObject?>(null) }
        LaunchedEffect(scrub != null) {
            if (scrub == null) return@LaunchedEffect
            // Keep one seek in flight and pick up the latest finger position when it completes.
            snapshotFlow { scrub }
                .collect { target ->
                    if (target != null)
                        s.attempt {
                            val result = s.viewer.call("seekPercent", target, dp * 4) as? JSONObject
                            if (scrub != null) preview = result
                        }
                }
        }
        Box(Modifier.weight(1f)) {
            Slider(
                slider,
                { value ->
                    val touch = value * 100
                    val start = sections.minByOrNull { abs(it - touch) }
                    scrub = if (start != null && abs(start - touch) <= dp * 6) start else touch
                },
                modifier =
                    Modifier.fillMaxWidth().semantics { contentDescription = "Playback position" },
                onValueChangeFinished = {
                    scrub?.let { s.viewer.send("seekPercent", it) }
                    scrub = null
                    preview = null
                },
                track = {
                    Canvas(
                        Modifier.fillMaxWidth().height(24.dp).onSizeChanged {
                            trackWidth = it.width.coerceAtLeast(1).toFloat()
                        }
                    ) {
                        val height = 12.dp.toPx()
                        val top = center.y - height / 2
                        val radius = CornerRadius(height / 2)
                        drawRoundRect(
                            colors.outlineVariant.copy(alpha = if (dataEnd < 100) 0.4f else 1f),
                            Offset(0f, top),
                            Size(size.width, height),
                            radius,
                        )
                        if (dataEnd < 100)
                            drawRoundRect(
                                colors.outlineVariant,
                                Offset(0f, top),
                                Size(size.width * dataEnd / 100, height),
                                radius,
                            )
                        if (!s.track.optBoolean("hasModes")) {
                            drawRoundRect(
                                colors.primary,
                                Offset(0f, top),
                                Size(size.width * position / 100, height),
                                radius,
                            )
                        }
                        for (mark in marks) {
                            val kind = mark.getString("kind")
                            val color =
                                when (kind) {
                                    "teleop" -> Color(0xff3575d9)
                                    "auto" -> Color(0xff238955)
                                    "test" -> Color(0xff9965bb)
                                    "error",
                                    "estop" -> colors.error
                                    "warning" -> Color(0xffda7b22)
                                    "shift" -> Color(0xffc7a122)
                                    "enabled" -> colors.onSurfaceVariant
                                    "gap",
                                    "compressed" -> colors.surface
                                    "unread" -> colors.errorContainer
                                    else -> continue
                                }
                            val start = mark.getDouble("start").toFloat() * size.width / 100
                            val end = mark.getDouble("end").toFloat() * size.width / 100
                            if (kind == "error" || kind == "warning" || kind == "shift") {
                                val shift = kind == "shift"
                                val y = if (shift) 20.dp.toPx() else 0f
                                val width =
                                    (end - start - if (shift) 2.dp.toPx() else 0f).coerceAtLeast(
                                        6.dp.toPx()
                                    )
                                val x =
                                    (start + if (shift) 1.dp.toPx() else 0f).coerceAtMost(
                                        size.width - width
                                    )
                                drawRoundRect(color, Offset(x, y), Size(width, 4.dp.toPx()), radius)
                            } else {
                                val width =
                                    (end - start).coerceAtLeast(
                                        if (kind == "gap") 3.dp.toPx() else 1f
                                    )
                                drawRect(color, Offset(start, top), Size(width, height))
                                if (kind == "compressed" || kind == "unread") {
                                    clipRect(start, top, end, top + height) {
                                        var x = start - height
                                        while (x < end) {
                                            drawLine(
                                                if (kind == "unread") colors.error
                                                else colors.outlineVariant,
                                                Offset(x, top + height),
                                                Offset(x + height, top),
                                                2.dp.toPx(),
                                            )
                                            x += 4.dp.toPx()
                                        }
                                    }
                                }
                            }
                        }
                        // Leave a gap around the Material handle only on the mode track.
                        val gap = if (scrub != null) 2.dp.toPx() else 4.dp.toPx()
                        drawRect(
                            trackBackground,
                            Offset(size.width * position / 100 - gap, top),
                            Size(gap * 2, height),
                        )
                        val start = state.optDouble("viewStart", 0.0).toFloat()
                        val end = state.optDouble("viewEnd", 100.0).toFloat()
                        if (start > 0f || end < 100f) {
                            val width =
                                ((end - start) * size.width / 100).coerceAtLeast(4.dp.toPx())
                            val origin =
                                Offset(
                                    (start * size.width / 100).coerceAtMost(size.width - width),
                                    0f,
                                )
                            val bounds = Size(width, size.height)
                            drawRoundRect(
                                colors.onSurface.copy(alpha = 0.08f),
                                origin,
                                bounds,
                                radius,
                            )
                            drawRoundRect(
                                colors.onSurface.copy(alpha = 0.6f),
                                origin,
                                bounds,
                                radius,
                                style = Stroke(1.dp.toPx()),
                            )
                        }
                    }
                },
            )
            if (scrub != null) preview?.let { ScrubPreview(it, position / 100) }
        }
    }
}

@Composable
private fun ScrubPreview(preview: JSONObject, fraction: Float) {
    Popup(
        popupPositionProvider =
            object : PopupPositionProvider {
                override fun calculatePosition(
                    anchorBounds: IntRect,
                    windowSize: IntSize,
                    layoutDirection: LayoutDirection,
                    popupContentSize: IntSize,
                ): IntOffset {
                    val cursor = anchorBounds.left + fraction * anchorBounds.width
                    val x = (cursor - popupContentSize.width / 2).toInt()
                    return IntOffset(
                        x.coerceIn(0, (windowSize.width - popupContentSize.width).coerceAtLeast(0)),
                        (anchorBounds.top - popupContentSize.height).coerceAtLeast(0),
                    )
                }
            }
    ) {
        Surface(
            modifier = Modifier.widthIn(max = 320.dp).clearAndSetSemantics {},
            shape = MaterialTheme.shapes.medium,
            color = MaterialTheme.colorScheme.surfaceContainerHigh,
            shadowElevation = 4.dp,
        ) {
            Column(Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) {
                Text(preview.getString("elapsed"), style = MaterialTheme.typography.labelLarge)
                val items = preview.rows("items")
                if (items.isNotEmpty() && !preview.isNull("source"))
                    Text(
                        preview.getString("source"),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                for (item in items) {
                    Text(
                        item.getString("label"),
                        style = MaterialTheme.typography.labelMedium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        for (key in listOf("range", "progress"))
                            Text(
                                item.getString(key),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                    }
                }
                val more = preview.getInt("more")
                if (more > 0)
                    Text(
                        "$more more alerts",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
            }
        }
    }
}

@Composable
private fun PlaybackMenu(s: Session) {
    var expanded by remember { mutableStateOf(false) }
    var speedMenu by remember { mutableStateOf(false) }
    val speed = s.playback.optString("speed", "1") + "×"
    Box {
        IconButton({ expanded = true }, IconButtonDefaults.shapes()) {
            Icon(Icons.Default.MoreVert, "Playback options")
        }
        ActionMenu(expanded, { expanded = false }) {
            DropdownMenuItem(
                shape = MenuDefaults.leadingItemShape,
                text = { Text("Playback speed") },
                trailingContent = { Text(speed) },
                onClick = {
                    expanded = false
                    speedMenu = true
                },
            )
            HorizontalDivider()
            timelineOptions.entries.forEachIndexed { index, (key, title) ->
                val checked = s.options.optBoolean(key, true)
                CheckableDropdownMenuItem(
                    checked = checked,
                    shapes = MenuDefaults.itemShape(index + 1, timelineOptions.size + 1),
                    text = { Text(title) },
                    checkedLeadingIcon = { Icon(Icons.Default.Check, null) },
                    onCheckedChange = { s.setOption(key, it) },
                )
            }
        }
        ActionMenu(speedMenu, { speedMenu = false }) {
            val speeds = s.track.optJSONArray("speeds") ?: JSONArray()
            for (i in 0 until speeds.length()) {
                val label = speeds.getString(i) + "×"
                SelectableDropdownMenuItem(
                    selected = label == speed,
                    shapes = MenuDefaults.itemShape(i, speeds.length()),
                    text = { Text(label) },
                    selectedLeadingIcon = { Icon(Icons.Default.Check, null) },
                    onClick = {
                        speedMenu = false
                        s.viewer.send("setSpeed", speeds.get(i))
                    },
                )
            }
        }
    }
}
