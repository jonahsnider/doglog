package studio.doglog

import androidx.compose.runtime.*
import java.io.File
import java.io.RandomAccessFile
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import okhttp3.*
import okhttp3.RequestBody.Companion.toRequestBody
import okio.ByteString.Companion.decodeBase64
import okio.ByteString.Companion.toByteString
import org.json.*

class Transfers(private val logs: Logs) {
    init {
        System.loadLibrary("studio")
    }

    private external fun execute(
        action: Int,
        input: ByteArray,
        destination: ByteArray,
        offset: Long,
    ): ByteArray?

    private fun native(
        action: Int,
        input: String = "",
        destination: String = "",
        offset: Long = 0,
    ): Any? {
        require('\u0000' !in input && '\u0000' !in destination)
        val bytes =
            execute(
                action,
                (input + "\u0000").encodeToByteArray(),
                (destination + "\u0000").encodeToByteArray(),
                offset,
            ) ?: return null
        val value = JSONTokener(bytes.decodeToString()).nextValue()
        if (value is JSONObject && value.has("error")) error(value.getString("error"))
        return value
    }

    private fun local(path: String): File {
        val file = File(logs.synced, path).canonicalFile
        require(
            file.path.startsWith(logs.synced.canonicalPath + "/") &&
                file.extension.lowercase() in extensions
        )
        return file
    }

    private val calls = ConcurrentHashMap<String, Call>()
    private val cameras = ConcurrentHashMap<String, MultipartReader>()

    fun close() {
        native(3)
        native(6)
        calls.values.forEach { it.cancel() }
    }

    fun camera(input: JSONObject): String? {
        val id = input.getString("id")
        if (input.optString("action") == "close") {
            calls.remove(id)?.cancel()
            cameras.remove(id)?.close()
            return null
        }
        if (input.has("url")) {
            val request = Request.Builder().url(input.getString("url")).build()
            val call = logs.context.robotClient().newCall(request)
            calls[id] = call
            val response = call.execute()
            if (!response.isSuccessful || calls[id] !== call) {
                response.close()
                error("Camera unavailable.")
            }
            cameras[id] = MultipartReader(response.body!!)
        }
        val part = cameras[id]?.nextPart() ?: error("Camera stream ended.")
        return part.use { it.body.readByteString().base64() }
    }

    fun storage(input: JSONObject, download: (File) -> JSONObject): Any? {
        val id = input.getString("id")
        val action = input.getString("action")
        when (action) {
            "cancel" -> {
                calls[id]?.cancel()
                if (input.optBoolean("sftp")) native(6)
                return null
            }
            "range" -> {
                val length = input.getInt("length")
                require(length in 0..8388608)
                val bytes = ByteArray(length)
                RandomAccessFile(local(input.getString("localPath")), "r").use {
                    it.seek(input.getLong("offset"))
                    it.readFully(bytes)
                }
                return bytes.toByteString().base64()
            }
            "http" -> {
                val headers = input.getJSONObject("headers")
                val builder = Request.Builder().url(input.getString("url"))
                for (key in headers.keys()) builder.header(key, headers.getString(key))
                val method = input.getString("method")
                val body =
                    if (input.has("body") || method in listOf("POST", "PUT", "PATCH"))
                        input.optString("body").decodeBase64()!!.toRequestBody()
                    else null
                val call = http.newCall(builder.method(method, body).build())
                calls[id] = call
                try {
                    return call.execute().use { response ->
                        json(
                            "status" to response.code,
                            "headers" to
                                JSONObject(
                                    response.headers.names().associateWith { response.header(it) }
                                ),
                            "body" to
                                temporaryDownload(download) { file ->
                                    file.outputStream().use {
                                        response.body!!.byteStream().copyTo(it)
                                    }
                                },
                        )
                    }
                } finally {
                    calls.remove(id)
                }
            }
            "upload" -> return native(0, input.toString(), local(input.getString("localPath")).path)
            "download" ->
                return temporaryDownload(download) { file ->
                    native(0, input.toString(), file.path)
                }
            else -> return native(0, input.toString())
        }
    }

    private fun temporaryDownload(
        download: (File) -> JSONObject,
        write: (File) -> Unit,
    ): JSONObject {
        val file = File.createTempFile("team", ".log", logs.context.cacheDir)
        try {
            write(file)
            return download(file)
        } finally {
            file.delete()
            File(file.path + ".part").delete()
        }
    }

    private val worker = Mutex()
    var planned by mutableStateOf(JSONArray())
    var status by mutableStateOf("")
    var paused by mutableStateOf(false)

    fun stopCopy() = native(3)

    suspend fun sync(
        host: String,
        viewer: Renderer,
        days: Int,
        official: Boolean,
        refresh: () -> Unit,
    ) =
        worker.withLock {
            try {
                viewer.call("watchRobot", host)
                delay(1000)
                while (currentCoroutineContext().isActive) {
                    try {
                        if (paused) {
                            status = "Waiting for the robot to disable"
                            delay(1000)
                            continue
                        }
                        status = "Checking for logs…"
                        val remote = withContext(Dispatchers.IO) { native(1, host) }
                        val files =
                            withContext(Dispatchers.IO) {
                                logs.synced
                                    .walk()
                                    .filter { it.isFile }
                                    .map {
                                        json(
                                            "name" to it.name,
                                            "size" to it.length(),
                                            "dir" to it.parentFile!!.relativeTo(logs.synced).path,
                                        )
                                    }
                                    .toList()
                            }
                        val plan =
                            viewer.call("plan", remote, JSONArray(files), days, official, 0, null)
                                as JSONObject
                        for (log in plan.rows("logs")) {
                            if (!log.has("path") || paused) continue
                            val file =
                                local(log.getString("dir") + "/" + logName(log.getString("name")))
                            status = "Downloading ${log.getString("label")}"
                            native(4)
                            withContext(Dispatchers.IO) {
                                file.parentFile!!.mkdirs()
                                native(2, log.getString("path"), file.path, log.getLong("offset"))
                                if (file.length() >= log.getLong("size")) log.put("state", "synced")
                            }
                            refresh()
                        }
                        planned = plan.getJSONArray("logs")
                        status = "Up to date"
                    } catch (e: Exception) {
                        currentCoroutineContext().ensureActive()
                        status = e.message ?: "Couldn't reach the robot."
                    }
                    delay(5000)
                }
            } finally {
                viewer.send("watchRobot", "")
                withContext(NonCancellable + Dispatchers.IO) { native(5) }
            }
        }
}
