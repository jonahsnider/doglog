package studio.doglog

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import android.util.Base64
import androidx.core.content.FileProvider
import java.io.File
import kotlinx.coroutines.*
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Request
import org.json.JSONObject

val extensions = setOf("wpilog", "wpilogxz", "hoot", "revlog")

internal fun logName(raw: String): String {
    val name = raw.substringAfterLast('/').substringAfterLast('\\').trim()
    require(
        !name.startsWith('.') &&
            '\u0000' !in name &&
            name.substringAfterLast('.', "").lowercase() in extensions
    ) {
        "Choose a WPILOG, WPILOGXZ, HOOT, or REVLOG file."
    }
    return name
}

internal fun robotAddress(text: String): String {
    if (text.matches(Regex("[0-9]{1,5}")) && text.toInt() in 1..25599) {
        val team = text.toInt()
        return "10.${team / 100}.${team % 100}.2"
    }
    val parts = text.split('.')
    require(
        parts.size == 4 && parts.all { it.toIntOrNull() in 0..255 && it.toInt().toString() == it }
    ) {
        "Enter a team number or IPv4 address."
    }
    return text
}

class Logs(val context: Context) {
    private val root = File(context.filesDir, "imports").apply { mkdirs() }
    val synced = File(context.filesDir, "robot").apply { mkdirs() }

    fun share(file: File) {
        val uri = FileProvider.getUriForFile(context, context.packageName + ".logs", file)
        val send =
            Intent(Intent.ACTION_SEND).apply {
                type = "application/octet-stream"
                putExtra(Intent.EXTRA_STREAM, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
        context.startActivity(Intent.createChooser(send, null))
    }

    fun list() =
        (root.listFiles().orEmpty().toList() + synced.walk().filter { it.isFile })
            .filter { it.extension.lowercase() in extensions }
            .sortedByDescending { it.lastModified() }

    suspend fun save(name: String, write: suspend (File) -> Unit): File =
        withContext(Dispatchers.IO) {
            val original = File(root, logName(name))
            val temp = File.createTempFile("log", ".part", root)
            try {
                write(temp)
                require(temp.length() > 0) { "This log is empty." }
                var target = original
                var index = 2
                while (target.exists() || target.name == sample) {
                    target =
                        File(
                            root,
                            "${original.nameWithoutExtension} ${index++}.${original.extension}",
                        )
                }
                check(temp.renameTo(target)) { "Couldn't save the log." }
                target
            } finally {
                temp.delete()
            }
        }

    suspend fun import(uri: Uri): File =
        withContext(Dispatchers.IO) {
            require(uri.scheme == "content")
            val resolver = context.contentResolver
            val name =
                resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                    if (it.moveToFirst()) it.getString(0) else null
                } ?: uri.lastPathSegment.orEmpty()
            save(name) { dest ->
                val input = resolver.openInputStream(uri) ?: error("Couldn't open the log.")
                input.use { dest.outputStream().use(input::copyTo) }
            }
        }

    suspend fun download(raw: String): File =
        withContext(Dispatchers.IO) {
            val url = (if ("://" in raw) raw else "https://$raw").toHttpUrl()
            require(url.username.isEmpty() && url.password.isEmpty())
            http
                .newBuilder()
                .followRedirects(true)
                .build()
                .newCall(Request.Builder().url(url).build())
                .execute()
                .use { response ->
                    check(response.isSuccessful) { "Download failed (HTTP ${response.code})." }
                    val stream = response.body!!.byteStream().buffered()
                    stream.mark(81)
                    val header = ByteArray(81)
                    val n = stream.read(header)
                    stream.reset()
                    val name = response.request.url.pathSegments.last().ifBlank { "log" }
                    val ext =
                        when {
                            n >= 6 && String(header, 0, 6) == "WPILOG" -> "wpilog"
                            n >= 6 && header.take(6) == listOf<Byte>(-3, 55, 122, 88, 90, 0) ->
                                "wpilogxz"
                            n >= 81 && (header[70].toInt() == 19 || header[70].toInt() == 21) ->
                                "hoot"
                            n >= 3 && header[0].toInt() in 0..15 -> "revlog"
                            else -> error("This URL didn't return a supported log.")
                        }
                    save(name.substringBeforeLast('.') + "." + ext) { file ->
                        file.outputStream().use(stream::copyTo)
                    }
                }
        }

    suspend fun receive(page: Renderer, log: JSONObject? = null): File {
        val recording = log == null
        try {
            val info = log ?: page.call("exportRecording") as JSONObject
            val size =
                if (recording) info.getLong("size")
                else (page.call("download", info.getString("id")) as Number).toLong()
            return save(info.getString("name")) { file ->
                file.outputStream().use { out ->
                    var offset = 0L
                    while (offset < size) {
                        val length = minOf(524288L, size - offset)
                        val data =
                            withContext(Dispatchers.Main) {
                                if (recording) page.call("recordingChunk", offset, length)
                                else page.call("chunk", offset)
                            }
                        val bytes = Base64.decode(data as String, Base64.DEFAULT)
                        check(bytes.size.toLong() == length)
                        out.write(bytes)
                        offset += length
                    }
                }
            }
        } finally {
            page.send(if (recording) "endExport" else "endDownload")
        }
    }
}
