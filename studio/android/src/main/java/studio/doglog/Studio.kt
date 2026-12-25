@file:OptIn(
    androidx.compose.material3.ExperimentalMaterial3Api::class,
    androidx.compose.material3.adaptive.ExperimentalMaterial3AdaptiveApi::class,
)

package studio.doglog

import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.filled.MenuOpen
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.material3.adaptive.currentWindowAdaptiveInfo
import androidx.compose.material3.adaptive.layout.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.*
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.edit
import androidx.core.view.WindowCompat
import java.io.File
import kotlinx.coroutines.*
import org.json.*

private val Tab.icon: ImageVector
    get() =
        when (this) {
            Tab.Dashboards -> Icons.Default.Dashboard
            Tab.Logs -> Icons.Default.Folder
            Tab.Cloud -> Icons.Default.Cloud
            Tab.Settings -> Icons.Default.Settings
        }

@Composable
fun Studio(s: Session) {
    LaunchedEffect(s.syncing, s.foreground, s.target) {
        if (s.syncing && s.foreground)
            try {
                s.transfers.sync(
                    robotAddress(s.target),
                    s.viewer,
                    s.prefs.getInt("days", 14),
                    s.prefs.getBoolean("official", false),
                ) {
                    s.refresh()
                }
            } catch (e: Exception) {
                ensureActive()
                s.error = e.message
                s.syncing = false
            }
    }
    LaunchedEffect(s.cloud.optBoolean("storageReady"), s.foreground, s.transfers.planned) {
        if (s.cloud.optBoolean("storageReady"))
            s.library.send("syncLogs", s.transfers.planned, s.foreground)
    }
    val dark =
        when (s.options.optString("theme")) {
            "dark" -> true
            "light" -> false
            else -> isSystemInDarkTheme()
        }
    val colors =
        if (dark)
            darkColorScheme(
                primary = Color(0xffffb4ab),
                onPrimary = Color(0xff561412),
                surface = Color(0xff201a19),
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
                    surface = Color.White,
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
        val selected = s.dashboards.find { it.getString("id") == s.selected }
        val dashboard = selected.takeIf { s.preview == null }
        val focusManager = LocalFocusManager.current
        val notesDraft = remember(s.selected) { NotesDraft() }
        val targetDraft = remember(s.connectionTarget) { mutableStateOf(s.connectionTarget) }
        val dashboards = s.tab == Tab.Dashboards
        val team = s.tab == Tab.Logs && s.teamLogs
        val size = LocalWindowInfo.current.containerSize
        val wide =
            with(LocalDensity.current) {
                size.width.toDp() >= 800.dp && size.height.toDp() >= 480.dp
            }
        var listExpanded by rememberSaveable { mutableStateOf(true) }
        val viewing = dashboards && (wide || s.dashboardOpen || s.preview != null)
        val showList = dashboards && !viewing
        val showSidebar = viewing && listExpanded
        val canGoBack = viewing && (!wide || s.preview != null)
        var showEntries by rememberSaveable { mutableStateOf(false) }
        val pageState = rememberSaveableStateHolder()
        LaunchedEffect(s) { s.navigations.collect { showEntries = false } }
        BackHandler((!dashboards || canGoBack) && !showEntries) { s.back(wide) }
        var editing by
            remember(s.tab, dashboard?.getString("id")) { mutableStateOf<JSONObject?>(null) }
        var reveal by remember(dashboard?.optString("id")) { mutableStateOf<String?>(null) }
        LaunchedEffect(s.revealEntry) {
            val (pane, name) = s.revealEntry ?: return@LaunchedEffect
            s.revealEntry = null
            if (dashboard != null && !dashboard.optBoolean("locked")) {
                dashboard.rows("panes").find { it.getString("id") == pane }?.let {
                    reveal = name
                    editing = it
                }
            }
        }
        if (dashboard != null) editing?.let {
            WidgetPicker(s, dashboard, it, reveal) {
                editing = null
                reveal = null
            }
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
        val workspace: @Composable () -> Unit = {
            Scaffold(
                modifier = if (notesDraft.focusedPane != null) Modifier.imePadding() else Modifier,
                topBar = {
                    TopAppBar(
                        modifier =
                            if (viewing && !wide && dashboard != null)
                                Modifier.paneSwipes(s, dashboard, swipe)
                            else Modifier,
                        title = {
                            Text(
                                when {
                                    viewing ->
                                        s.preview?.getString("name")
                                            ?: dashboard?.getString("title")
                                            ?: "DogLog Studio"
                                    team -> "Team logs"
                                    else -> s.tab.name
                                },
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
                            if (viewing && notesDraft.focusedPane != null) {
                                IconButton(
                                    { focusManager.clearFocus() },
                                    IconButtonDefaults.shapes(),
                                ) {
                                    Icon(Icons.Default.Check, "Done")
                                }
                            } else {
                                if (showList) CreateMenu(s)
                                if (viewing) {
                                    if (s.live == null && s.sources.isEmpty())
                                        AddSourceMenu(s, toolbar = true)
                                    else
                                        IconButton(
                                            { showEntries = true },
                                            IconButtonDefaults.shapes(),
                                        ) {
                                            Icon(Icons.Default.AccountTree, "Browse entries")
                                        }
                                }
                                if (viewing && dashboard != null) {
                                    val single = dashboard.rows("panes").singleOrNull()
                                    if (!dashboard.optBoolean("locked") && single != null)
                                        IconButton(
                                            {
                                                s.change(
                                                    "split",
                                                    dashboard,
                                                    pane = single.getString("id"),
                                                )
                                            },
                                            IconButtonDefaults.shapes(),
                                        ) {
                                            Icon(Icons.Default.Add, "Add pane")
                                        }
                                    DashboardMenu(s, dashboard) { editing = it }
                                }
                            }
                        },
                    )
                },
                bottomBar = {
                    Column {
                        if (viewing) Playback(s)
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
                    if (s.tab != Tab.Cloud) BackgroundPage(s.library)
                    if (!viewing || (dashboard == null && s.preview == null))
                        BackgroundPage(s.viewer)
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
                                else if (dashboard != null || s.preview != null)
                                    Viewer(s, dashboard, wide, notesDraft, swipe) { editing = it }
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
                    if (s.busy) LinearWavyProgressIndicator(Modifier.fillMaxWidth())
                }
            }
        }
        val sidebar: @Composable () -> Unit = {
            pageState.SaveableStateProvider("sidebar") { Sidebar(s) }
        }
        Row(Modifier.fillMaxSize()) {
            if (wide)
                WideNavigationRail() {
                    for (tab in Tab.entries) WideNavigationRailItem(
                        railExpanded = false,
                        selected = s.tab == tab,
                        onClick = { s.selectTab(tab, wide) },
                        icon = { Icon(tab.icon, null) },
                        label = { Text(tab.name) },
                    )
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
        if (showEntries) {
            ModalBottomSheet(
                onDismissRequest = { showEntries = false },
                sheetState =
                    rememberBottomSheetState(
                        SheetValue.Hidden,
                        setOf(SheetValue.Hidden, SheetValue.Expanded),
                    ),
            ) {
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 20.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        "Entries",
                        Modifier.weight(1f),
                        style = MaterialTheme.typography.titleLarge,
                    )
                    IconButton({ showEntries = false }, IconButtonDefaults.shapes()) {
                        Icon(Icons.Default.Close, "Close entries")
                    }
                }
                Box(Modifier.weight(1f, fill = false)) {
                    pageState.SaveableStateProvider("entries") { EntryBrowser(s) }
                }
                Playback(s, compact = true)
            }
        }
        if (s.connecting)
            Prompt(
                "Team number or IPv4 address",
                s.connectionTarget,
                "Connect",
                { s.connecting = false },
            ) { value ->
                s.launch {
                    s.saveTarget(value)
                    s.connect(value)
                }
            }
        s.pendingUrl?.let { url ->
            Prompt("Open from URL", url, "Open", { s.pendingUrl = null }) {
                s.open { s.logs.download(it) }
            }
        }
        s.error?.let { message ->
            AlertDialog(
                onDismissRequest = { s.error = null },
                text = { Text(message) },
                confirmButton = {
                    TextButton({ s.error = null }, ButtonDefaults.shapes()) { Text("OK") }
                },
            )
        }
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
            CreateMenu(s)
        }
        Box(Modifier.weight(1f)) { DashboardList(s) }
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
                enabled = multiline || value.isNotBlank(),
            ) {
                Text(action)
            }
        },
        dismissButton = { TextButton(dismiss, ButtonDefaults.shapes()) { Text("Cancel") } },
    )
}

@Composable
fun Confirm(title: String, action: String, dismiss: () -> Unit, accept: () -> Unit) {
    AlertDialog(
        onDismissRequest = dismiss,
        title = { Text(title) },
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
) {
    val focusManager = LocalFocusManager.current
    SearchBarDefaults.InputField(
        query = query,
        onQueryChange = change,
        onSearch = { focusManager.clearFocus() },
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
    )
}

@Composable
fun Menu(
    label: String,
    actions: Map<String, () -> Unit>,
    icon: ImageVector? = null,
    rowIcon: ImageVector? = null,
    menu: MutableState<Boolean> = remember { mutableStateOf(false) },
) {
    Box {
        if (rowIcon != null)
            ListItem(
                content = { Text(label) },
                leadingContent = { Icon(rowIcon, null) },
                colors =
                    ListItemDefaults.colors(
                        containerColor = Color.Transparent,
                        contentColor = MaterialTheme.colorScheme.primary,
                        leadingContentColor = MaterialTheme.colorScheme.primary,
                    ),
                onClick = { menu.value = true },
            )
        else if (icon != null)
            IconButton({ menu.value = true }, IconButtonDefaults.shapes()) { Icon(icon, label) }
        else if (label.isEmpty())
            IconButton({ menu.value = true }, IconButtonDefaults.shapes()) {
                Icon(Icons.Default.MoreVert, "More actions")
            }
        else TextButton({ menu.value = true }, ButtonDefaults.shapes()) { Text(label) }
        MenuActions(menu, actions)
    }
}

@Composable
fun MenuActions(menu: MutableState<Boolean>, actions: Map<String, () -> Unit>) {
    ActionMenu(menu.value, { menu.value = false }) {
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
    end: @Composable (() -> Unit)? = null,
    menu: MutableState<Boolean>? = null,
    action: () -> Unit,
) {
    ListItem(
        content = { Text(title, maxLines = 2, overflow = TextOverflow.Ellipsis) },
        supportingContent =
            if (detail.isEmpty()) null
            else {
                { Text(detail, maxLines = 2, overflow = TextOverflow.Ellipsis) }
            },
        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
        trailingContent = end,
        onClick = action,
        onLongClick = if (menu == null) null else ({ menu.value = true }),
    )
}

@Composable
fun Toggle(title: String, checked: Boolean, change: (Boolean) -> Unit) {
    ListItem(
        checked = checked,
        onCheckedChange = change,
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

private val timelineOptions =
    mapOf(
        "timelineAlerts" to "Show alerts",
        "timelineShifts" to "Show active hub shifts",
        "timelineCompress" to "Skip idle time",
    )

@Composable
private fun PreferencePicker(
    title: String,
    current: String,
    choices: Map<String, String>,
    enabled: Boolean = true,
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
    var target by draft
    val address = runCatching { robotAddress(target) }.getOrNull()
    LazyColumn(contentPadding = PaddingValues(12.dp)) {
        item {
            Section("Robot connection")
            OutlinedTextField(
                target,
                { target = it },
                Modifier.fillMaxWidth(),
                singleLine = true,
                enabled = !s.syncing,
                isError = target.isNotBlank() && address == null,
                label = { Text("Team number or IPv4 address") },
                supportingText = {
                    if (address != null) Text("Connect uses $address")
                    else if (target.isNotBlank()) Text("Enter a team number or IPv4 address.")
                },
            )
            if (target != s.target)
                TextButton(
                    { s.saveTarget(target) },
                    ButtonDefaults.shapes(),
                    enabled = !s.syncing && (target.isEmpty() || address != null),
                ) {
                    Text("Save connection")
                }
            Section("Appearance")
            PreferencePicker(
                "Theme",
                s.options.optString("theme", "system"),
                mapOf("system" to "System", "light" to "Light", "dark" to "Dark"),
            ) {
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
            Toggle("Reduce motion in widgets", s.options.optBoolean("reduceMotion")) {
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
        }
    }
}

@Composable
fun OpenButtons(s: Session) {
    val picker =
        rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
            uris.forEach { uri -> s.open { s.logs.import(uri) } }
        }
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Button({ picker.launch(arrayOf("*/*")) }, ButtonDefaults.shapes(), Modifier.weight(1f)) {
            Text("Open log")
        }
        OutlinedButton({ s.open { File(sample) } }, ButtonDefaults.shapes(), Modifier.weight(1f)) {
            Text("Try sample log")
        }
    }
}

@Composable
fun LogList(s: Session, team: Boolean) {
    if (team) {
        TeamLogs(s)
        return
    }
    var prompt by remember { mutableStateOf("") }
    var deleting by remember { mutableStateOf<File?>(null) }
    var days by remember { mutableIntStateOf(s.prefs.getInt("days", 14)) }
    var official by remember { mutableStateOf(s.prefs.getBoolean("official", false)) }
    LazyColumn(
        contentPadding = PaddingValues(12.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        item {
            OpenButtons(s)
            Item("Open from URL") { s.pendingUrl = "" }
            if (s.cloud.optBoolean("ready"))
                Item("Team logs", s.cloud.optString("team")) { s.teamLogs = true }
            Section("Robot")
            if (s.live == null) {
                Item("Connect to robot", s.connectionTarget) { s.connecting = true }
                for (robot in s.cloud.rows("robots")) if (robot.optBoolean("available"))
                    Item(robot.getString("name"), "Connect through Relay") {
                        s.connect(robot.getString("host"))
                    }
            } else Source(s, s.live!!, true)
            if (s.syncing) {
                Item("Pause downloads", s.transfers.status) {
                    s.syncing = false
                    s.transfers.stopCopy()
                }
            } else {
                Item("Start downloading", s.connectionTarget) { prompt = "Download" }
                Item("Days of logs", days.toString()) { prompt = "Days" }
                Toggle("Official matches only", official) {
                    official = it
                    s.prefs.edit { putBoolean("official", it) }
                }
            }
            val upload = s.cloud.optJSONObject("upload")
            if (
                upload != null &&
                    s.cloud.optBoolean("storageReady") &&
                    upload.getString("type") != "no-storage"
            ) {
                Section("Team uploads")
                val state = upload.getString("type")
                val retry = state in listOf("error", "offline", "denied")
                val resume = state == "paused" || retry
                if (state == "read-only") Text("Storage is read-only")
                else
                    Item(
                        if (retry) "Retry" else if (resume) "Resume uploads" else "Pause uploads",
                        when (state) {
                            "uploading" -> "Uploading " + upload.optString("name")
                            "offline" -> "Can't reach team storage"
                            "denied" -> "Upload denied"
                            "error" -> "Upload failed"
                            "paused" -> "Paused"
                            else -> "Up to date"
                        },
                    ) {
                        s.library.send("setUploads", resume)
                    }
            }
            Section("On this device")
            if (s.files.isEmpty())
                Text("Logs you import or download appear here.", Modifier.padding(12.dp))
        }
        items(s.files, key = { it.path }) { file ->
            val menu = remember { mutableStateOf(false) }
            Item(
                file.name,
                android.text.format.Formatter.formatFileSize(s.activity, file.length()),
                menu = menu,
                end = {
                    Menu(
                        "",
                        menu = menu,
                        actions = buildMap {
                            put("Share") { s.logs.share(file) }
                            if (file !in s.sources.values && !s.syncing)
                                put("Delete") { deleting = file }
                        },
                    )
                },
            ) {
                s.open { file }
            }
        }
    }
    deleting?.let { file ->
        Confirm("Delete ${file.name} from this device?", "Delete", { deleting = null }) {
            if (!file.delete()) s.error = "Couldn't delete this log."
            s.refresh()
        }
    }
    when (prompt) {
        "Download" -> {
            Prompt("Team number or IPv4 address", s.connectionTarget, prompt, { prompt = "" }) {
                value ->
                s.launch {
                    s.saveTarget(value)
                    s.syncing = true
                }
            }
        }
        "Days" ->
            Prompt("Days of logs", days.toString(), "Save", { prompt = "" }) {
                if (it.toIntOrNull() in 1..365) {
                    days = it.toInt()
                    s.prefs.edit { putInt("days", days) }
                } else s.error = "Enter a number from 1 to 365."
            }
    }
}

@Composable
fun Playback(s: Session, compact: Boolean = false) {
    val state = s.playback
    if (!state.has("percent")) return
    var scrub by remember { mutableStateOf<Float?>(null) }
    Surface {
        Column(Modifier.padding(horizontal = 12.dp)) {
            val marks = remember(s.track) { s.track.rows("marks") }
            Canvas(Modifier.fillMaxWidth().height(10.dp).padding(horizontal = 4.dp)) {
                for (mark in marks) {
                    val kind = mark.getString("kind")
                    val color =
                        when (kind) {
                            "teleop" -> Color(0xff3575d9)
                            "auto" -> Color(0xff238955)
                            "test" -> Color(0xff9965bb)
                            "error",
                            "estop" -> Color(0xffcf4133)
                            "warning" -> Color(0xffda7b22)
                            "shift" -> Color(0xffc7a122)
                            "enabled" -> Color.Gray
                            else -> continue
                        }
                    val top =
                        when (kind) {
                            "error",
                            "warning" -> 0f
                            "shift" -> 0.75f
                            else -> 0.3f
                        }
                    val start = mark.getDouble("start").toFloat() * size.width / 100
                    val end = mark.getDouble("end").toFloat() * size.width / 100
                    drawRect(
                        color,
                        Offset(start, size.height * top),
                        Size(
                            (end - start).coerceAtLeast(2f),
                            size.height * if (top == 0.3f) 0.4f else 0.25f,
                        ),
                    )
                }
            }
            Slider(
                scrub ?: state.optDouble("percent", 0.0).toFloat().coerceIn(0f, 100f),
                {
                    scrub = it
                    s.viewer.send("seekPercent", it)
                },
                modifier = Modifier.semantics { contentDescription = "Playback position" },
                valueRange = 0f..100f,
                onValueChangeFinished = { scrub = null },
            )
            if (!compact)
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    IconButton({ s.viewer.send("step", -1) }, IconButtonDefaults.shapes()) {
                        Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, "Previous frame")
                    }
                    IconButton({ s.viewer.send("togglePlayback") }, IconButtonDefaults.shapes()) {
                        if (state.optBoolean("playing")) Icon(Icons.Default.Pause, "Pause")
                        else Icon(Icons.Default.PlayArrow, "Play")
                    }
                    IconButton({ s.viewer.send("step", 1) }, IconButtonDefaults.shapes()) {
                        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, "Next frame")
                    }
                    val live = state.optBoolean("live")
                    Text(
                        state.optString("elapsed") +
                            if (live) "" else " / " + s.track.optString("duration"),
                        style = MaterialTheme.typography.labelMedium,
                        maxLines = 1,
                        modifier = Modifier.weight(1f),
                        textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                    )
                    if (live) {
                        val following = state.optBoolean("following")
                        TextButton(
                            { s.viewer.send(if (following) "togglePlayback" else "goLive") },
                            ButtonDefaults.shapes(),
                        ) {
                            Text(if (following) "Live" else "Go live")
                        }
                    }
                    PlaybackMenu(s)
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
        TextButton(
            { expanded = true },
            ButtonDefaults.shapes(),
            modifier = Modifier.semantics { contentDescription = "Timeline options" },
        ) {
            Text(speed)
            Icon(Icons.Default.ArrowDropDown, null)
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
