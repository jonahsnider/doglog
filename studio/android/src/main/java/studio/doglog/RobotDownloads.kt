package studio.doglog

import android.Manifest
import android.app.*
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.text.format.Formatter
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Download
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.state.ToggleableState
import androidx.compose.ui.unit.dp
import androidx.core.content.edit
import java.io.File
import kotlinx.coroutines.*
import okio.ByteString.Companion.encodeUtf8
import org.json.JSONObject

internal data class RobotFile(
    val path: String,
    val name: String,
    val dir: String,
    val run: String,
    val size: Long,
) {
    // Scope resumable bytes to this robot and remote file, never to the display name alone.
    private fun id(host: String) = (host + "\u0000" + path).encodeUtf8().sha256().hex()

    fun partial(root: File, host: String): File = File(root, id(host) + ".part")

    fun savedKey(host: String) = "robot.${id(host)}.$size"

    fun isSaved(host: String, lookup: (String) -> String?, readable: (String) -> Boolean): Boolean {
        val uri = lookup(savedKey(host)) ?: return false
        return readable(uri)
    }

    fun offset(file: File): Long = file.length().takeIf { it <= size } ?: 0

    suspend fun receive(file: File, copy: suspend () -> Boolean) {
        if (file.length() > size) check(file.delete()) { "Couldn't restart the download." }
        while (!file.exists() || file.length() < size) {
            val interruptedByRobot = copy()
            check(interruptedByRobot || (file.exists() && file.length() >= size)) {
                "Download interrupted. Resume to finish."
            }
        }
    }
}

internal fun Set<String>.toggleFiles(paths: List<String>) =
    if (containsAll(paths)) this - paths.toSet() else this + paths

// Only the active service owns a renderer and a robot connection. The activity can be recreated.
internal object Downloads {
    var host by mutableStateOf("")
    var files by mutableStateOf(emptyList<RobotFile>())
    var selected by mutableStateOf(emptySet<String>())
    var running by mutableStateOf(false)
    var status by mutableStateOf("")
    var progress by mutableStateOf<Float?>(null)
    var cancel by mutableStateOf<(() -> Unit)?>(null)

    suspend fun finish(disconnect: suspend () -> Unit, stop: () -> Unit) =
        withContext(NonCancellable) {
            cancel = null
            progress = null
            try {
                disconnect()
            } finally {
                running = false
                stop()
            }
        }

    fun start(s: Session, address: String, download: Boolean) {
        if (running) return
        val intent =
            Intent(s.activity, RobotDownloadService::class.java).putExtra("download", download)
        try {
            s.activity.startForegroundService(intent)
            if (!download) {
                host = address
                selected = emptySet()
                files = emptyList()
            }
            running = true
            status = "Connecting…"
        } catch (e: IllegalStateException) {
            status = "Couldn't start the download. Try again."
        }
    }
}

private const val channel = "robot-downloads"
private const val notificationId = 581

class RobotDownloadService : Service() {
    private val scope = MainScope()
    private val logs by lazy { Logs(applicationContext) }
    private val transfers by lazy { Transfers(logs) }
    private var lastStatus: Long? = null
    private val stale
        get() = lastStatus?.let { SystemClock.elapsedRealtime() - it >= 3000 } ?: true

    private var paused = false
    private var interrupted = false

    override fun onBind(intent: Intent?) = null

    private fun notification(): Notification {
        val open =
            PendingIntent.getActivity(
                this,
                0,
                Intent(this, MainActivity::class.java),
                PendingIntent.FLAG_IMMUTABLE,
            )
        val cancel =
            PendingIntent.getService(
                this,
                0,
                Intent(this, RobotDownloadService::class.java).setAction("cancel"),
                PendingIntent.FLAG_IMMUTABLE,
            )
        val progress = Downloads.progress
        return Notification.Builder(this, channel)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle("Robot logs")
            .setContentText(Downloads.status)
            .setContentIntent(open)
            .setProgress(100, ((progress ?: 0f) * 100).toInt(), progress == null)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .addAction(Notification.Action.Builder(null, "Cancel", cancel).build())
            .build()
    }

    private fun report(message: String, progress: Float? = null) {
        Downloads.status = message
        Downloads.progress = progress
        if (
            Build.VERSION.SDK_INT < 33 ||
                checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) ==
                    PackageManager.PERMISSION_GRANTED
        )
            getSystemService(NotificationManager::class.java).notify(notificationId, notification())
    }

    override fun onStartCommand(intent: Intent, flags: Int, startId: Int): Int {
        if (intent.action == "cancel") {
            Downloads.cancel?.invoke() ?: stopSelf()
            return START_NOT_STICKY
        }
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(
            NotificationChannel(channel, "Robot logs", NotificationManager.IMPORTANCE_LOW)
        )
        startForeground(notificationId, notification())
        val job =
            scope.launch(start = CoroutineStart.UNDISPATCHED) {
                try {
                    transfer(intent.getBooleanExtra("download", false))
                } catch (e: Exception) {
                    Downloads.status =
                        if (!isActive) "Canceled" else e.message ?: "Couldn't download logs."
                } finally {
                    Downloads.finish({ transfers.disconnectRobot() }, { stopSelf() })
                }
            }
        Downloads.cancel = {
            transfers.stopCopy()
            job.cancel()
        }
        return START_NOT_STICKY
    }

    override fun onTimeout(startId: Int, fgsType: Int) {
        Downloads.cancel?.invoke()
        stopSelf()
    }

    override fun onDestroy() {
        Downloads.cancel?.invoke()
        scope.cancel()
        super.onDestroy()
    }

    private suspend fun waitForRobot() {
        if (paused || stale)
            report(if (stale) "Waiting for robot status" else "Waiting for the robot to disable")
        while (paused || stale) delay(250)
    }

    private suspend fun transfer(download: Boolean) {
        val viewer =
            Renderer(this, false) { type, payload ->
                if (type == "enabled") {
                    lastStatus = SystemClock.elapsedRealtime()
                    paused = payload.getBoolean("data")
                    if (paused) {
                        interrupted = true
                        transfers.stopCopy()
                    }
                }
            }
        try {
            viewer.start()
            viewer.call("watchRobot", Downloads.host)
            delay(1000)
            waitForRobot()
            report("Checking for logs…")
            val remote = transfers.listRobot(Downloads.host)
            val plan = viewer.call("plan", remote) as JSONObject
            val files =
                plan.rows("logs").map {
                    RobotFile(
                        it.getString("path"),
                        logName(it.getString("name")),
                        it.getString("dir"),
                        it.getString("run"),
                        it.getLong("size"),
                    )
                }
            Downloads.files = files
            if (!download) {
                Downloads.status = if (files.isEmpty()) "No logs on this robot" else ""
                return
            }
            val queue = files.filter { it.path in Downloads.selected }
            if (queue.size != Downloads.selected.size) {
                Downloads.selected = queue.map { it.path }.toSet()
                error("Some logs are no longer available. Check the list and try again.")
            }
            for ((index, log) in queue.withIndex()) {
                currentCoroutineContext().ensureActive()
                if (log.isSavedOnDevice(logs, Downloads.host)) {
                    Downloads.selected -= log.path
                    continue
                }
                save(log, "${index + 1} of ${queue.size}")
            }
            Downloads.status = "Saved to Downloads"
        } finally {
            viewer.destroy()
        }
    }

    private suspend fun save(log: RobotFile, count: String) {
        val file = log.partial(filesDir, Downloads.host)
        log.receive(file) {
            waitForRobot()
            interrupted = false
            coroutineScope {
                val monitor = launch {
                    while (isActive) {
                        if (stale) {
                            interrupted = true
                            transfers.stopCopy()
                            break
                        }
                        val fraction = file.length().toFloat() / log.size.coerceAtLeast(1)
                        report("Downloading ${log.name} ($count)", fraction.coerceIn(0f, 1f))
                        delay(500)
                    }
                }
                try {
                    transfers.copyRobot(log.path, file)
                } finally {
                    monitor.cancel()
                }
            }
            interrupted
        }
        report("Saving $count to Downloads")
        // Once published, remove this file from the queue even if Cancel was pressed while saving.
        withContext(NonCancellable) {
            val saved = log.copy(size = file.length())
            val uri = logs.saveDownload(log.name, file)
            logs.prefs.edit { putString(saved.savedKey(Downloads.host), uri.toString()) }
            if (saved.size != log.size)
                Downloads.files = Downloads.files.map { if (it == log) saved else it }
            Downloads.selected -= log.path
            file.delete()
        }
    }
}

private suspend fun RobotFile.isSavedOnDevice(logs: Logs, host: String) =
    withContext(Dispatchers.IO) {
        isSaved(host, { logs.prefs.getString(it, null) }) { uri ->
            try {
                LogSource(name, Uri.parse(uri)).input(logs.context).use { true }
            } catch (_: MissingLog) {
                false
            }
        }
    }

@Composable
fun RobotDownloads(s: Session) {
    var open by remember { mutableStateOf(false) }
    Item(
        "Download logs from robot",
        Downloads.status.ifEmpty { s.connectionTarget },
        leading = { Icon(Icons.Default.Download, null) },
    ) {
        open = true
    }
    if (!open) return
    var text by remember { mutableStateOf(s.target) }
    val target = RobotTarget(text, s.cloud.optString("teamNumber"))
    val address = target.host
    val permission =
        rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted || Build.VERSION.SDK_INT >= 33) Downloads.start(s, Downloads.host, true)
            else Downloads.status = "Allow storage access to save logs to Downloads."
        }
    EntrySheet({ open = false }) {
        Column(
            Modifier.fillMaxWidth()
                .padding(horizontal = 20.dp)
                .padding(bottom = 16.dp)
                .imePadding(),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text("Download logs", style = MaterialTheme.typography.titleLarge)
            if (Downloads.running) {
                val progress = Downloads.progress
                if (progress == null) LinearWavyProgressIndicator(Modifier.fillMaxWidth())
                else LinearWavyProgressIndicator({ progress }, Modifier.fillMaxWidth())
                Text(Downloads.status)
                TextButton(
                    onClick = { Downloads.cancel?.invoke() },
                    shapes = ButtonDefaults.shapes(),
                    enabled = Downloads.cancel != null,
                ) {
                    Text("Cancel")
                }
                return@Column
            }
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                OutlinedTextField(
                    text,
                    { text = it },
                    Modifier.weight(1f),
                    singleLine = true,
                    isError = !target.valid,
                    supportingText = if (target.valid) null else ({ Text(target.description) }),
                    label = { Text("Team or IP address") },
                    placeholder = { Text(target.placeholder) },
                )
                Button(
                    onClick = {
                        s.saveTarget(target.saved)
                        Downloads.start(s, address!!, false)
                    },
                    shapes = ButtonDefaults.shapes(),
                    enabled = address != null,
                ) {
                    Text(if (address == Downloads.host) "Refresh" else "Find logs")
                }
            }
            if (address != Downloads.host) return@Column
            if (Downloads.status.isNotEmpty()) Text(Downloads.status)
            val selected = Downloads.selected
            val groups = remember(Downloads.files) { Downloads.files.groupBy { it.run } }
            if (groups.isEmpty()) return@Column
            val resume =
                Downloads.files.any {
                    it.path in selected &&
                        it.offset(it.partial(s.activity.filesDir, Downloads.host)) > 0
                }
            Button(
                onClick = {
                    when {
                        Build.VERSION.SDK_INT == 28 ->
                            permission.launch(Manifest.permission.WRITE_EXTERNAL_STORAGE)
                        Build.VERSION.SDK_INT >= 33 &&
                            s.activity.checkSelfPermission(
                                Manifest.permission.POST_NOTIFICATIONS
                            ) != PackageManager.PERMISSION_GRANTED ->
                            permission.launch(Manifest.permission.POST_NOTIFICATIONS)
                        else -> Downloads.start(s, Downloads.host, true)
                    }
                },
                shapes = ButtonDefaults.shapes(),
                enabled = selected.isNotEmpty(),
            ) {
                Text(
                    if (resume) "Resume download"
                    else if (selected.isEmpty()) "Download" else "Download (${selected.size})"
                )
            }
            LazyColumn(Modifier.weight(1f, fill = false)) {
                groups.values.forEach { files ->
                    val paths = files.map { it.path }
                    if (files.size > 1)
                        item {
                            val state =
                                when {
                                    selected.containsAll(paths) -> ToggleableState.On
                                    paths.any { it in selected } -> ToggleableState.Indeterminate
                                    else -> ToggleableState.Off
                                }
                            Item(files.first().dir, leading = { TriStateCheckbox(state, null) }) {
                                Downloads.selected = selected.toggleFiles(paths)
                            }
                        }
                    items(files, key = { it.path }) { log ->
                        val size = Formatter.formatFileSize(s.activity, log.size)
                        val offset = log.offset(log.partial(s.activity.filesDir, Downloads.host))
                        val saved by
                            produceState(false, log, address, s.foreground) {
                                value = log.isSavedOnDevice(s.logs, address)
                            }
                        val detail =
                            if (saved) "Saved ($size)"
                            else if (offset > 0)
                                "${Formatter.formatFileSize(s.activity, offset)} of $size"
                            else size
                        Item(log.name, detail, leading = { Checkbox(log.path in selected, null) }) {
                            Downloads.selected = selected.toggleFiles(listOf(log.path))
                        }
                    }
                }
            }
        }
    }
}
