package studio.doglog

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Base64
import androidx.core.content.FileProvider
import androidx.core.content.edit
import java.io.File
import java.io.InputStream
import java.security.DigestInputStream
import java.security.MessageDigest
import java.util.UUID
import kotlinx.coroutines.*
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Request
import org.json.JSONArray
import org.json.JSONObject

private val compressedSuffix = Regex("""\.wpilog(?: \([0-9]+\))?\.zst\z""", RegexOption.IGNORE_CASE)

internal fun downloadName(name: String, ext: String) =
    if (ext == "wpilog.zst" && compressedSuffix.containsMatchIn(name)) name
    else name.substringBeforeLast('.') + "." + ext

internal fun isLogName(name: String) =
    compressedSuffix.containsMatchIn(name) ||
        name.substringAfterLast('.', "").lowercase() in setOf("wpilog", "wpilogxz", "hoot", "revlog")

internal fun logName(raw: String): String {
    val name = raw.substringAfterLast('/').substringAfterLast('\\').trim()
    require(
        !name.startsWith('.') &&
            '\u0000' !in name &&
            isLogName(name)
    ) {
        "Choose a WPILOG, WPILOG.ZST, WPILOGXZ, HOOT, or REVLOG file."
    }
    return name
}

internal fun robotAddress(input: String): String {
    val text = input.trim()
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

private val downloadLock = Any()

class MissingLog(val source: LogSource) : Exception()

data class LogSource(
    val name: String,
    val uri: Uri? = null,
    val temporary: File? = null,
    val size: Long = 0,
    val downloaded: Boolean = false,
    /** The team log this was opened from */
    val teamLog: String? = null,
    /** The team log's path in storage, only for telling sources apart. It isn't a path on this device. */
    val teamPath: String? = null,
) {
    fun deleteTemporary() {
        temporary?.parentFile?.deleteRecursively()
    }

    fun input(context: Context) =
        when {
            uri != null ->
                try {
                    context.contentResolver.openInputStream(uri) ?: error("File unavailable")
                } catch (_: Exception) {
                    throw MissingLog(this)
                }
            else -> checkNotNull(temporary).inputStream()
        }
}

/** The open source for a file. Team logs match only by ID, and other logs by file name like on the web. */
internal fun openSource(file: LogSource, sources: Map<String, LogSource>): String? =
    (sources.entries.find { file.uri != null && it.value.uri == file.uri }
            ?: sources.entries.find { (_, open) ->
                open.teamLog == file.teamLog && (file.teamLog != null || open.name == file.name)
            })
        ?.key

class Logs(val context: Context) {
    private val resolver = context.contentResolver
    val prefs = context.getSharedPreferences("logs", 0)
    val synced = File(context.cacheDir, "uploads").apply { mkdirs() }

    suspend fun previousImports() =
        withContext(Dispatchers.IO) {
            listOf("imports", "robot")
                .flatMap { folder ->
                    File(context.filesDir, folder)
                        .walk()
                        .filter { it.isFile && isLogName(it.name) }
                        .toList()
                }
                .sortedByDescending { it.lastModified() }
                .map { file ->
                    LogSource(
                        file.name,
                        FileProvider.getUriForFile(context, context.packageName + ".logs", file),
                        size = file.length(),
                    )
                }
        }

    fun share(uri: Uri) {
        val send =
            Intent(Intent.ACTION_SEND).apply {
                type = "application/octet-stream"
                putExtra(Intent.EXTRA_STREAM, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
        context.startActivity(Intent.createChooser(send, null))
    }

    fun share(file: File) =
        share(FileProvider.getUriForFile(context, context.packageName + ".logs", file))

    fun references(key: String) =
        JSONArray(prefs.getString(key, "[]")).objects().map {
            LogSource(
                it.getString("name"),
                Uri.parse(it.getString("uri")),
                size = it.getLong("size"),
                downloaded = key == "downloads" || it.optBoolean("downloaded"),
            )
        }

    private fun store(key: String, files: List<LogSource>) {
        val rows =
            files.map {
                json(
                    "name" to it.name,
                    "uri" to it.uri.toString(),
                    "size" to it.size,
                    "downloaded" to it.downloaded,
                )
            }
        prefs.edit { putString(key, JSONArray(rows).toString()) }
    }

    suspend fun pruneDownloads() =
        withContext(Dispatchers.IO) {
            val missing =
                references("downloads")
                    .filter { file ->
                        val uri = checkNotNull(file.uri)
                        try {
                            if (uri.scheme == "file") !File(checkNotNull(uri.path)).isFile
                            else
                                resolver
                                    .query(
                                        uri,
                                        arrayOf(OpenableColumns.DISPLAY_NAME),
                                        null,
                                        null,
                                        null,
                                    )
                                    ?.use { !it.moveToFirst() } == true
                        } catch (_: SecurityException) {
                            true
                        } catch (_: Exception) {
                            // A provider can be temporarily unavailable.
                            false
                        }
                    }
                    .toSet()
            if (missing.isNotEmpty())
                synchronized(downloadLock) {
                    // The robot service may have saved more logs while the provider was responding.
                    store("downloads", references("downloads").filterNot { it in missing })
                }
        }

    suspend fun deletePrivate(file: LogSource) =
        withContext(Dispatchers.IO) {
            val uri = checkNotNull(file.uri)
            require(uri.scheme == "content" && uri.authority == context.packageName + ".logs")
            check(resolver.delete(uri, null, null) == 1) { "Couldn't delete ${file.name}." }
            store("recent", references("recent").filterNot { it.uri == uri })
        }

    fun remember(file: LogSource, replace: Uri? = null) {
        val uri = file.uri ?: return
        if (uri.scheme == "content")
            try {
                resolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            } catch (_: SecurityException) {
                // Other apps can grant read access for just this session.
            }
        val recent = references("recent")
        val downloads =
            synchronized(downloadLock) {
                val saved = references("downloads")
                if (
                    replace != null &&
                        (saved.any { it.uri == replace } ||
                            recent.any { it.uri == replace && it.downloaded })
                ) {
                    val updated =
                        listOf(file.copy(downloaded = true)) +
                            saved.filterNot { it.uri == replace || it.uri == uri }
                    store("downloads", updated)
                    updated
                } else saved
            }
        val current = file.copy(downloaded = downloads.any { it.uri == uri })
        val kept =
            (listOf(current) + recent.filterNot { it.uri == uri || it.uri == replace }).take(10)
        store("recent", kept)
        for (old in recent) {
            if (kept.any { it.uri == old.uri } || downloads.any { it.uri == old.uri }) continue
            try {
                resolver.releasePersistableUriPermission(
                    old.uri!!,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION,
                )
            } catch (_: SecurityException) {}
        }
    }

    suspend fun import(uri: Uri): LogSource =
        withContext(Dispatchers.IO) {
            require(uri.scheme == "content")
            val columns = arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
            val file =
                resolver.query(uri, columns, null, null, null)?.use {
                    if (it.moveToFirst())
                        LogSource(logName(it.getString(0)), uri, size = it.getLong(1))
                    else null
                } ?: LogSource(logName(uri.lastPathSegment.orEmpty()), uri)
            file
        }

    /** A video's name and contents */
    fun video(uri: Uri): Pair<String, InputStream> {
        val name =
            resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                if (it.moveToFirst()) it.getString(0) else null
            } ?: uri.lastPathSegment.orEmpty()
        return name to checkNotNull(resolver.openInputStream(uri))
    }

    suspend fun upload(page: Renderer, files: List<LogSource>): String {
        val dir = File(synced, UUID.randomUUID().toString())
        try {
            val selected =
                withContext(Dispatchers.IO) {
                    JSONArray(
                        files.mapIndexed { index, source ->
                            val target = File(dir, "$index/${source.name}")
                            check(target.parentFile!!.mkdirs())
                            val digest = MessageDigest.getInstance("SHA-256")
                            DigestInputStream(source.input(context), digest).use { input ->
                                target.outputStream().use(input::copyTo)
                            }
                            json(
                                "name" to source.name,
                                "size" to target.length(),
                                "fingerprint" to digest.digest().toHexString(),
                                "localPath" to target.relativeTo(synced).path,
                            )
                        }
                    )
                }
            return page.call("uploadLogs", selected) as String
        } finally {
            withContext(NonCancellable + Dispatchers.IO) { dir.deleteRecursively() }
        }
    }

    @Suppress("DEPRECATION")
    suspend fun saveDownload(name: String, file: File): Uri =
        withContext(Dispatchers.IO) {
            val displayName = logName(name)
            val uri =
                if (Build.VERSION.SDK_INT >= 29) {
                    val values =
                        ContentValues().apply {
                            put(MediaStore.Downloads.DISPLAY_NAME, displayName)
                            put(MediaStore.Downloads.MIME_TYPE, "application/octet-stream")
                            put(MediaStore.Downloads.IS_PENDING, 1)
                        }
                    val output =
                        resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                            ?: error("Couldn't create $displayName in Downloads.")
                    try {
                        resolver.openOutputStream(output)!!.use { out ->
                            file.inputStream().use { it.copyTo(out) }
                        }
                        values.clear()
                        values.put(MediaStore.Downloads.IS_PENDING, 0)
                        check(resolver.update(output, values, null, null) == 1)
                        output
                    } catch (e: Exception) {
                        resolver.delete(output, null, null)
                        throw e
                    }
                } else {
                    val folder =
                        Environment.getExternalStoragePublicDirectory(
                            Environment.DIRECTORY_DOWNLOADS
                        )
                    folder.mkdirs()
                    val original = File(folder, displayName)
                    var target = original
                    val ext = compressedSuffix.find(original.name)?.value?.drop(1) ?: original.extension
                    val stem = original.name.dropLast(ext.length + 1)
                    var index = 2
                    while (!target.createNewFile()) target =
                        File(
                            folder,
                            "$stem ${index++}.$ext",
                        )
                    try {
                        file.inputStream().use { input -> target.outputStream().use(input::copyTo) }
                        MediaScannerConnection.scanFile(context, arrayOf(target.path), null, null)
                        Uri.fromFile(target)
                    } catch (e: Exception) {
                        target.delete()
                        throw e
                    }
                }
            synchronized(downloadLock) {
                val saved = LogSource(displayName, uri, size = file.length(), downloaded = true)
                store(
                    "downloads",
                    listOf(saved) + references("downloads").filterNot { it.uri == uri },
                )
            }
            uri
        }

    private suspend fun save(name: String, write: suspend (File) -> Unit): LogSource =
        withContext(Dispatchers.IO) {
            // Its own folder lets the file keep the log's name for sharing.
            val folder = File(context.cacheDir, "logs/${UUID.randomUUID()}")
            val temp = File(folder, logName(name))
            try {
                check(folder.mkdirs())
                write(temp)
                require(temp.length() > 0) { "This log is empty." }
                LogSource(temp.name, temporary = temp, size = temp.length())
            } catch (e: Exception) {
                folder.deleteRecursively()
                throw e
            }
        }

    suspend fun download(raw: String): LogSource =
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
                            n >= 4 && header.take(4) == listOf<Byte>(40, -75, 47, -3) -> "wpilog.zst"
                            n >= 81 && (header[70].toInt() == 19 || header[70].toInt() == 21) ->
                                "hoot"
                            n >= 3 && header[0].toInt() in 0..15 -> "revlog"
                            else -> error("This URL didn't return a supported log.")
                        }
                    save(downloadName(name, ext)) { file ->
                        file.outputStream().use(stream::copyTo)
                    }
                }
        }

    suspend fun receive(page: Renderer, log: JSONObject? = null, compressed: Boolean = true): LogSource {
        val recording = log == null
        try {
            val info = log ?: page.call("exportRecording", compressed) as JSONObject
            val size =
                if (recording) info.getLong("size")
                else (page.call("download", info.getString("id")) as Number).toLong()
            val source = save(info.getString("name")) { file ->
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
            return source.copy(
                teamLog = log?.getString("id"),
                teamPath = log?.opt("path") as? String,
            )
        } finally {
            page.send(if (recording) "endExport" else "endDownload")
        }
    }
}
