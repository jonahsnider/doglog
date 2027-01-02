package studio.doglog

import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.*
import androidx.compose.ui.unit.IntSize
import androidx.core.content.edit
import androidx.core.net.toUri
import androidx.core.view.doOnPreDraw
import androidx.lifecycle.lifecycleScope
import java.util.UUID
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.*

class MainActivity : ComponentActivity() {
    lateinit var session: Session

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        session = Session(this)
        setContent { Studio(session) }
        // Draw the saved dashboard list before WebView initialization takes over the main thread.
        window.decorView.doOnPreDraw { view ->
            view.post {
                if (isDestroyed) return@post
                session.start()
                if (savedInstanceState == null) session.handle(intent)
            }
        }
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.keyCode == KeyEvent.KEYCODE_P && (event.isCtrlPressed || event.isMetaPressed)) {
            if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0)
                session.commands = true
            return true
        }
        if (event.keyCode == KeyEvent.KEYCODE_S && (event.isCtrlPressed || event.isMetaPressed) &&
            !event.isShiftPressed && !event.isAltPressed && !session.busy &&
            session.live != null && session.live?.optString("status") != "connecting"
        ) {
            if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0)
                session.download { session.logs.receive(session.viewer) }
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        session.handle(intent)
    }

    override fun onResume() {
        super.onResume()
        session.foreground = true
        lifecycleScope.launch {
            delay(750)
            if (session.foreground) session.finishSignIn(null)
        }
    }

    override fun onPause() {
        session.viewer.send("pausePlayback")
        session.foreground = false
        super.onPause()
    }

    override fun onDestroy() {
        session.sources.values.forEach { it.deleteTemporary() }
        session.transfers.close()
        session.viewer.destroy()
        session.library.destroy()
        super.onDestroy()
    }
}

enum class Tab {
    Dashboards,
    Logs,
    Cloud,
    Settings,
}

class Session(val activity: MainActivity) {
    private val scope = activity.lifecycleScope
    val prefs = activity.getSharedPreferences("studio", 0)
    val logs = Logs(activity)
    val transfers = Transfers(logs)
    val viewer = Renderer(activity, false) { type, payload -> handleEvent(false, type, payload) }
    val library = Renderer(activity, true) { type, payload -> handleEvent(true, type, payload) }
    var missing by mutableStateOf<LogSource?>(null)
    var recent by mutableStateOf(logs.references("recent"))
    var cloud by mutableStateOf(JSONObject())
    var revealEntry by mutableStateOf<Pair<String, String>?>(null)
    /** The open widget options, which the viewer keeps up to date */
    var widgetOptions by mutableStateOf<JSONObject?>(null)
    var snapshot by mutableStateOf(JSONObject())
    var playback by mutableStateOf(JSONObject())
    var track by mutableStateOf(JSONObject())
    private var deviceOptions by mutableStateOf(JSONObject(prefs.getString("options", "{}")!!))
    val theme
        get() = deviceOptions.optString("theme", "system")

    val options
        get() =
            JSONObject(deviceOptions.toString())
                .put("units", cloud.optJSONObject("units"))
                .put("crashIdentity", cloud.optJSONObject("crashIdentity"))
                .put("cloudRobots", cloud.opt("cloudRobots"))
                .apply {
                    // The WebView inherits the activity's light theme even in system dark mode.
                    if (theme == "system") {
                        val mode =
                            activity.resources.configuration.uiMode and
                                Configuration.UI_MODE_NIGHT_MASK
                        put(
                            "theme",
                            if (mode == Configuration.UI_MODE_NIGHT_YES) "dark" else "light",
                        )
                    }
                }

    var tab by mutableStateOf(Tab.Dashboards)
    var dashboardOpen by mutableStateOf(prefs.getBoolean("live", false))
        private set

    val navigations = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
    var connecting by mutableStateOf(false)
    var teamFolder by mutableStateOf<String?>(null)
    var teamLogs by mutableStateOf(false)

    var commands by mutableStateOf(false)
    var reordering by mutableStateOf(false)
    /** The space the open dashboard's panes fill */
    var dashboardSize = IntSize.Zero
    var alert by mutableStateOf<String?>(null)
    var busy by mutableStateOf(false)
    var foreground by mutableStateOf(false)
    var target by mutableStateOf(prefs.getString("target", "").orEmpty())
    val connectionTarget
        get() = target.ifBlank { cloud.optString("teamNumber") }

    fun saveTarget(value: String) {
        target = value.trim()
        prefs.edit { putString("target", target) }
    }

    var pendingUrl by mutableStateOf<String?>(null)
    val sources = mutableStateMapOf<String, LogSource>()
    var highlightedSource by mutableStateOf<String?>(null)
        private set
    private var clearHighlight: Job? = null
    val dashboards
        get() = cloud.rows("dashboards")

    val dashboardList
        get() = if (cloud.has("dashboards")) dashboards else dashboardPreview

    private var dashboardPreview by
        mutableStateOf(
            runCatching { JSONArray(prefs.getString("dashboardPreview", "[]")).objects() }
                .getOrDefault(emptyList())
        )
    var selected by
        mutableStateOf(dashboardPreview.firstOrNull { !it.optBoolean("folder") }?.getString("id"))
    private val previewFocus = mutableMapOf<String, String>()

    fun focus(row: JSONObject, pane: String) = launch {
        val id = row.getString("id")
        if (cloud.has("dashboards")) {
            val current =
                dashboards.find { it.optString("id") == id && it.opt("scope") == row.opt("scope") }
            if (current != null && current.rows("panes").any { it.optString("id") == pane }) {
                // Keep the selected tab through the first frame while the library saves its focus.
                if (previewFocus[id] == pane) current.put("focus", pane)
                change("focus", current, pane = pane).join()
            }
        } else {
            previewFocus[id] = pane
            dashboardPreview =
                dashboardPreview.map {
                    if (it.getString("id") == id) JSONObject(it.toString()).put("focus", pane)
                    else it
                }
        }
    }

    val live
        get() = snapshot.optJSONObject("live")

    /** Who shares the remote robot's data and any problem reaching them */
    var relay by mutableStateOf(JSONObject())
        private set

    private val mutations = Mutex()
    private var signIn: Int? = null

    fun launch(block: suspend () -> Unit) = scope.launch { attempt(block) }

    suspend fun attempt(block: suspend () -> Unit) {
        try {
            block()
        } catch (e: MissingLog) {
            missing = e.source
        } catch (e: Exception) {
            currentCoroutineContext().ensureActive()
            alert = e.message ?: "Studio couldn't finish this action."
        }
    }

    var renderersStarted by mutableStateOf(false)
        private set

    fun start() {
        launch {
            library.start()
            viewer.start()
            renderersStarted = true
            withTimeoutOrNull(30000) {
                viewer.ready.await()
                library.ready.await()
            } ?: error("Studio couldn't start. Update Android System WebView and reopen Studio.")
        }
        if (prefs.getBoolean("live", false))
            mutate { applySnapshot(viewer.call("restore", options)) }
        launch {
            while (scope.isActive) {
                delay(250)
                if (foreground && live != null && !busy)
                    mutations.withLock {
                        viewer.call("liveChanges")?.let { applySnapshot(it, false) }
                    }
            }
        }
    }

    fun setOption(key: String, value: Any) {
        deviceOptions = JSONObject(deviceOptions.toString()).put(key, value)
        prefs.edit { putString("options", deviceOptions.toString()) }
        viewer.send("updateOptions", options)
        viewer.send("watchPlayback")
    }

    fun finishSignIn(link: String?) {
        signIn?.let { library.reply(it, link) }
        signIn = null
    }

    private fun handleEvent(isCloud: Boolean, type: String, payload: JSONObject) {
        val page = if (isCloud) library else viewer
        val id = payload.optInt("id")
        val data = payload.optJSONObject("data")
        when (type) {
            "library" -> {
                if (
                    teamLogs &&
                        (!data!!.optBoolean("ready") ||
                            data.optString("team") != cloud.optString("team"))
                ) {
                    teamLogs = false
                    teamFolder = null
                }
                val firstSnapshot = !cloud.has("signedIn")
                val previous = options
                val listed = dashboardList.dashboardIds()
                cloud = data!!
                val preview = cloud.getString("dashboardPreview")
                if (preview != prefs.getString("dashboardPreview", null))
                    prefs.edit { putString("dashboardPreview", preview) }
                for (row in dashboardPreview) {
                    val pane = previewFocus[row.getString("id")] ?: continue
                    focus(row, pane)
                }
                previewFocus.clear()
                dashboardPreview = emptyList()
                val identity = cloud.optJSONObject("crashIdentity")
                if (
                    firstSnapshot ||
                        previous.optJSONObject("crashIdentity")?.toString() != identity?.toString()
                ) {
                    setCrashIdentity(
                        identity?.getString("userId"),
                        identity?.opt("teamId") as? String,
                    )
                }
                if (previous.toString() != options.toString()) viewer.send("updateOptions", options)
                if (dashboards.none { it.optString("id") == selected && !it.optBoolean("folder") })
                    selected = neighbor(selected, listed, dashboards.dashboardIds())
            }
            "playback" -> {
                playback = data!!
                if (data.has("duration")) track = data
            }
            "revealEntry" -> {
                revealEntry = data!!.getString("pane") to data.getString("name")
            }
            "optionsSheet" -> {
                val options = payload.getString("data")
                widgetOptions = if (options.isEmpty()) null else JSONObject(options)
            }
            "videoFile" -> {
                pickingVideo?.let { page.reply(it) }
                pickingVideo = id
                videoPicker.launch(arrayOf("video/*"))
            }
            "widget" -> {
                val owner = data!!.getString("owner")
                dashboards
                    .find { it.getString("id") == owner }
                    ?.let {
                        change(
                            "options",
                            it,
                            changes = data.getJSONArray("changes"),
                        )
                    }
            }
            "unlock" -> {
                val owner = payload.getString("data")
                dashboards
                    .find { it.getString("id") == owner }
                    ?.let { change("lock", it, "false") }
            }
            "error" -> alert = payload.getString("data")
            "signIn",
            "link" ->
                launch {
                    val uri = payload.getString("data").toUri()
                    if (type == "signIn") {
                        if (
                            !isCloud ||
                                uri.scheme != "https" ||
                                uri.authority + uri.path !in
                                    setOf(
                                        "doglog.studio/desktop-sign-in",
                                        "accounts.google.com/o/oauth2/v2/auth",
                                        "appleid.apple.com/auth/authorize",
                                    )
                        ) {
                            page.reply(id, error = "Invalid sign-in request.")
                            return@launch
                        }
                        finishSignIn(null)
                        signIn = id
                    }
                    activity.startActivity(Intent(Intent.ACTION_VIEW, uri))
                }
            "storage",
            "camera" ->
                launch {
                    try {
                        val result =
                            withContext(Dispatchers.IO) {
                                if (type == "storage" && isCloud)
                                    transfers.storage(data!!, page::download)
                                else if (type == "camera" && !isCloud) transfers.camera(data!!)
                                else error("Invalid request.")
                            }
                        page.reply(id, result)
                    } catch (e: Exception) {
                        page.reply(id, error = e.message ?: "Transfer failed.")
                    }
                }
            "relay" ->
                if (!isCloud) {
                    if (data?.optString("host")?.startsWith("relay:") != true) relay = JSONObject()
                    launch {
                        library.call(
                            "remote",
                            data?.takeIf { it.optString("host").startsWith("relay:") },
                        )
                    }
                } else if (data?.optString("connect")?.startsWith("relay:") == true) {
                    if (live == null) connect(data.getString("connect"))
                    else alert = "Close the current live session first."
                } else if (data?.has("events") == true)
                    viewer.send("remoteEvents", data.getInt("client"), data.getString("events"))
                else if (data?.has("provider") == true) relay = data
        }
    }

    fun mutate(block: suspend () -> Unit) = launch {
        mutations.withLock {
            busy = true
            try {
                block()
            } finally {
                busy = false
            }
        }
    }

    private fun applySnapshot(result: Any?, watch: Boolean = true) {
        val previous =
            live?.takeUnless { it.optString("status") == "disconnected" }?.optString("host")
        snapshot = result as JSONObject
        prefs.edit { putBoolean("live", live != null) }
        val host = live?.takeUnless { it.optString("status") == "disconnected" }?.optString("host")
        if (previous != host) launch { library.call("robot", host.orEmpty()) }
        if (watch) {
            playback = JSONObject()
            viewer.send("watchPlayback")
        }
        if (!result.isNull("recordingError")) alert = result.getString("recordingError")
    }

    private var pickingVideo: Int? = null
    private val videoPicker =
        activity.registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
            val id = pickingVideo ?: return@registerForActivityResult
            pickingVideo = null
            launch {
                try {
                    val file = uri?.let { withContext(Dispatchers.IO) { logs.video(it) } }
                    viewer.reply(
                        id,
                        file?.let { (name, input) ->
                            json("name" to name, "token" to viewer.serve(input))
                        },
                    )
                } catch (e: Exception) {
                    viewer.reply(id, error = e.message ?: "Studio couldn't open the video.")
                }
            }
        }

    private var pendingSave: (suspend () -> Unit)? = null
    private val permission =
        activity.registerForActivityResult(ActivityResultContracts.RequestPermission()) { allowed ->
            val save = pendingSave
            pendingSave = null
            if (allowed && save != null) mutate(save)
            else alert = "Allow storage access to save logs in Downloads."
        }

    fun download(get: suspend () -> LogSource) {
        val save: suspend () -> Unit = {
            val source = get()
            val file = checkNotNull(source.temporary)
            try {
                logs.saveDownload(source.name, file)
                Toast.makeText(activity, "Saved to Downloads", Toast.LENGTH_SHORT).show()
            } finally {
                if (sources.values.none { it.temporary == file }) source.deleteTemporary()
            }
        }
        val write = android.Manifest.permission.WRITE_EXTERNAL_STORAGE
        if (
            Build.VERSION.SDK_INT == 28 &&
                activity.checkSelfPermission(write) != PackageManager.PERMISSION_GRANTED
        ) {
            pendingSave = save
            permission.launch(write)
        } else mutate(save)
    }

    val canUpload
        get() =
            cloud.has("upload") && cloud.optJSONObject("upload")?.optString("type") != "read-only"

    var uploading by mutableStateOf(false)
        private set

    fun upload(get: suspend () -> List<LogSource>) = launch {
        if (uploading) return@launch
        uploading = true
        try {
            alert = logs.upload(library, get())
        } finally {
            uploading = false
        }
    }

    fun open(get: suspend () -> LogSource) = mutate { openFile(get()) }

    fun locate(previous: LogSource, uri: Uri) = mutate { openFile(logs.import(uri), previous.uri) }

    private suspend fun openFile(file: LogSource, replace: Uri? = null) {
        val existing = openSource(file, sources)
        if (existing == null) {
            val id = UUID.randomUUID().toString()
            try {
                val input = withContext(Dispatchers.IO) { file.input(activity) }
                input.use {
                    viewer.importing = id to input
                    val result = viewer.call("open", id, file.name, file.teamPath, options)
                    sources[id] = file
                    applySnapshot(result)
                }
            } finally {
                viewer.importing = null
                if (id !in sources) file.deleteTemporary()
            }
        } else {
            if (file.temporary != sources[existing]?.temporary) file.deleteTemporary()
            if (file.teamLog != null) sources[existing]?.let {
                sources[existing] = it.copy(teamLog = file.teamLog, teamPath = file.teamPath)
            }
            clearHighlight?.cancel()
            highlightedSource = existing
            clearHighlight = scope.launch {
                delay(1000)
                highlightedSource = null
            }
            if (
                snapshot.rows("sources").any {
                    it.getString("id") == existing && it.getBoolean("hidden")
                }
            )
                applySnapshot(viewer.call("sourceAction", "toggle", existing, 0))
        }
        if (file.uri != null && sources.values.any { it.uri == file.uri }) {
            logs.remember(file, replace = replace)
            recent = logs.references("recent")
        }
        home()
    }

    fun connect(address: String) = mutate {
        val host = if (address.startsWith("relay:")) address else robotAddress(address)
        applySnapshot(viewer.call("connect", host, options))
        home()
    }

    fun source(action: String, id: String, index: Int = 0) = mutate {
        applySnapshot(viewer.call("sourceAction", action, id, index))
        if (action == "close") sources.remove(id)?.deleteTemporary()
    }

    fun home(id: String? = selected) {
        selected = id
        dashboardOpen = true
        navigate(Tab.Dashboards)
    }

    fun selectTab(destination: Tab, wide: Boolean) {
        if (destination == Tab.Dashboards && !wide) {
            dashboardOpen = false
        }
        navigate(destination)
    }

    private fun navigate(destination: Tab) {
        tab = destination
        navigations.tryEmit(Unit)
    }

    fun back(wide: Boolean) {
        when {
            tab == Tab.Logs && teamLogs && !teamFolder.isNullOrEmpty() ->
                teamFolder = teamFolder!!.substringBeforeLast('/', "")
            tab == Tab.Logs && teamLogs -> {
                teamLogs = false
                teamFolder = null
            }
            else -> selectTab(Tab.Dashboards, wide)
        }
    }

    fun change(
        action: String,
        row: JSONObject? = null,
        value: String = "",
        pane: String = "",
        entries: List<String> = emptyList(),
        previous: String = "",
        direction: String = "row",
        before: Boolean = false,
        target: String = "",
        parent: String? = null,
        after: String? = null,
        unit: String? = null,
        compatible: JSONArray? = null,
        checked: Boolean? = null,
        group: JSONArray? = null,
        changes: JSONArray? = null,
        resizes: JSONArray? = null,
        color: Int? = null,
        scope: String? = row?.opt("scope") as? String,
        done: (String?) -> Unit = {},
    ) = launch {
        val input =
            json(
                "parent" to parent,
                "after" to after,
                "unit" to unit,
                "action" to action,
                "id" to row?.getString("id").orEmpty(),
                "compatible" to compatible,
                "checked" to checked,
                "group" to group,
                "changes" to changes,
                "resizes" to resizes,
                "color" to color,
                "scope" to scope,
                "value" to value,
                "pane" to pane,
                "entries" to JSONArray(entries),
                "previous" to previous,
                "direction" to direction,
                "before" to before,
                "target" to target,
            )
        val result = library.call("change", input) as? String
        if (checked != null && entries.size == 1 && result != null) {
            // The bridge sends the command result and dashboard snapshot separately.
            withTimeout(5000) {
                snapshotFlow { dashboards.find { it.optString("id") == result } }
                    .first { updated ->
                        val panes = updated?.rows("panes").orEmpty()
                        val active =
                            panes.find { it.optString("id") == updated?.optString("focus") }
                                ?: panes.firstOrNull()
                        active != null && (entries.single() in active.bindingNames()) == checked
                    }
            }
        }
        done(result)
    }

    @Suppress("DEPRECATION")
    fun handle(intent: Intent) {
        val uri =
            when (intent.action) {
                Intent.ACTION_SEND ->
                    intent.getParcelableExtra<android.os.Parcelable>(Intent.EXTRA_STREAM) as? Uri
                Intent.ACTION_VIEW -> intent.data
                else -> null
            } ?: return
        if (uri.scheme == "content") {
            open { logs.import(uri) }
            return
        }
        if (!uri.isHierarchical) return
        val path =
            when {
                uri.scheme == "https" && uri.authority == "doglog.studio" ->
                    uri.encodedPath.orEmpty()
                uri.scheme == "doglog" -> "/" + uri.authority + uri.encodedPath.orEmpty()
                else -> return
            }
        when {
            path == "/sign-in" -> finishSignIn(uri.toString())
            path == "/cloud" && uri.scheme == "https" -> {
                navigate(Tab.Cloud)
                launch { library.call("openCloudLink", uri.toString()) }
            }
            path == "/open" -> pendingUrl = uri.getQueryParameter("url")
            path.startsWith("/shared/") ->
                launch {
                    val row =
                        withTimeoutOrNull(15000) {
                            snapshotFlow {
                                    dashboards.find {
                                        it.optString("id") == path.removePrefix("/shared/") &&
                                            it.optString("scope").startsWith("cloud:")
                                    }
                                }
                                .first { it != null }
                        }
                            ?: error(
                                "Connect to the team that shared this dashboard and reopen the link."
                            )
                    home(row.getString("id"))
                }
            path.startsWith("/logs/") || path.startsWith("/runs/") ->
                mutate {
                    require(
                        withTimeoutOrNull(15000) {
                            snapshotFlow { cloud.optBoolean("ready") }.first { it }
                        } == true
                    ) {
                        "Connect to your team and reopen the link."
                    }
                    val result = library.call("linked", path) as JSONObject
                    val ids = result.getJSONArray("ids")
                    val requested = (0 until ids.length()).map { ids.getString(it) }.toSet()
                    if (result.has("folder")) {
                        navigate(Tab.Logs)
                        teamFolder = result.getString("folder")
                        teamLogs = true
                        return@mutate
                    }
                    teamFolder = null
                    val byId = teamFiles().associateBy { it.getString("id") }
                    val matches = requested.mapNotNull { byId[it] }
                    require(matches.isNotEmpty()) {
                        "No team logs found. Check your team connection."
                    }
                    for (log in matches) openTeamLog(log)
                }
        }
    }

    fun openRun(files: List<JSONObject>, localRuns: List<LogSource> = emptyList()) = mutate {
        for (file in files) openTeamLog(file, localRuns)
    }

    private suspend fun openTeamLog(log: JSONObject, localRuns: List<LogSource> = emptyList()) {
        val id = log.getString("id")
        val open = sources.values.find { it.teamLog == id }
        val path = log.optString("localPath")
        val local = localRuns.find { it.uri.toString() == path }
        openFile(
            open
                ?: local?.copy(teamLog = id, teamPath = log.opt("path") as? String)
                ?: logs.receive(library, log)
        )
    }

    fun teamFiles() = cloud.rows("days").flatMap { it.rows("runs") }.flatMap { it.rows("logs") }
}
