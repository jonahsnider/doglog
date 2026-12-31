package studio.doglog

import android.annotation.SuppressLint
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.webkit.*
import androidx.core.graphics.createBitmap
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.util.UUID
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeout
import org.json.JSONArray
import org.json.JSONObject

private const val origin = "https://appassets.androidplatform.net"

fun JSONArray.objects() = List(length()) { getJSONObject(it) }

fun JSONObject.rows(key: String) = optJSONArray(key)?.objects().orEmpty()

fun json(vararg fields: Pair<String, Any?>) =
    JSONObject().apply { fields.forEach { put(it.first, it.second) } }

@SuppressLint("SetJavaScriptEnabled")
class Renderer(context: Context, val cloud: Boolean, val event: (String, JSONObject) -> Unit) {
    private val webView = lazy { WebView(context) }
    private val view by webView
    val textZoom get() = view.settings.textZoom
    val ready = CompletableDeferred<Unit>()
    @Volatile var importing: Pair<String, InputStream>? = null
    private val pending = mutableMapOf<Int, CompletableDeferred<Any?>>()
    private val downloads = mutableMapOf<String, InputStream>()
    private val cleanup = Handler(Looper.getMainLooper())
    private var destroyed = false

    private var sequence = 0
    private val api = if (cloud) "studioCloud" else "studio"
    private val sockets =
        RobotSockets(context) { batch ->
            view.evaluateJavascript("window.$api.socketEvents($batch)", null)
        }

    // Keep only an open descriptor. The transfer deletes its temporary file after this returns.
    fun download(file: File) = json("token" to serve(file.inputStream()), "size" to file.length())

    /** Lets the page fetch a file once, from `/storage/` and the token this returns */
    fun serve(input: InputStream): String {
        val token = UUID.randomUUID().toString()
        synchronized(downloads) {
            check(!destroyed)
            downloads[token] = input
            // A cancelled request may never fetch its body.
            cleanup.postDelayed({ takeDownload(token)?.close() }, 120000)
        }
        return token
    }

    private fun takeDownload(token: String) = synchronized(downloads) { downloads.remove(token) }

    fun attach() = view.also { (it.parent as? android.view.ViewGroup)?.removeView(it) }

    fun start() {
        // A wrap-content WebView gives viewport units a zero height on first layout.
        view.layoutParams =
            android.view.ViewGroup.LayoutParams(
                android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                android.view.ViewGroup.LayoutParams.MATCH_PARENT,
            )
        view.settings.apply {
            if (BuildConfig.DEBUG) userAgentString += " StudioDev"
            javaScriptEnabled = true
            domStorageEnabled = true
            if (!cloud) mediaPlaybackRequiresUserGesture = false
            allowContentAccess = false
            allowFileAccess = false
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(view, "Android", setOf(origin)) {
                _,
                message,
                _,
                main,
                _ ->
                if (!main) return@addWebMessageListener
                val payload = JSONObject(message.data!!)
                val type = payload.getString("type")
                val id = payload.optInt("id")
                when (type) {
                    "result" ->
                        pending
                            .remove(id)
                            ?.complete(payload.opt("data").takeUnless { it == JSONObject.NULL })
                    "error" ->
                        pending
                            .remove(id)
                            ?.completeExceptionally(Exception(payload.getString("data")))
                            ?: event(type, payload)
                    "nt" -> sockets.handle(payload.getJSONObject("data"))
                    else -> {
                        if (type == "library" || type == "ready") ready.complete(Unit)
                        event(type, payload)
                    }
                }
            }
        } else {
            throw IllegalStateException("Update Android System WebView to use Studio.")
        }
        view.webChromeClient =
            object : WebChromeClient() {
                // Until a video's first frame loads, Android covers it with a large play icon.
                override fun getDefaultVideoPoster() = createBitmap(1, 1)
            }
        view.webViewClient =
            object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest,
                ): Boolean {
                    if (
                        request.hasGesture() &&
                            request.url.scheme == "https" &&
                            request.url.host != "appassets.androidplatform.net"
                    )
                        event("link", json("data" to request.url.toString()))
                    return true
                }

                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest,
                ): WebResourceResponse? {
                    val uri = request.url
                    if (uri.scheme != "https" || uri.authority != "appassets.androidplatform.net")
                        return null
                    val path = uri.path.orEmpty().removePrefix("/")
                    val file = importing
                    val mime =
                        when (path.substringAfterLast('.')) {
                            "js",
                            "mjs" -> "text/javascript"
                            "html" -> "text/html"
                            "css" -> "text/css"
                            "wasm" -> "application/wasm"
                            "svg" -> "image/svg+xml"
                            else ->
                                MimeTypeMap.getSingleton()
                                    .getMimeTypeFromExtension(path.substringAfterLast('.'))
                                    ?: "application/octet-stream"
                        }
                    try {
                        val stream =
                            when {
                                path.startsWith("storage/") ->
                                    takeDownload(path.removePrefix("storage/"))
                                file != null && path == "log/${file.first}" -> file.second
                                ".." !in path.split('/') &&
                                    (path.startsWith("embed/") ||
                                        path == "logo.svg" ||
                                        path == "favicon.svg") -> view.context.assets.open(path)
                                else -> null
                            }
                        if (stream != null) return WebResourceResponse(mime, null, stream)
                    } catch (_: IOException) {}
                    return WebResourceResponse(
                        "text/plain",
                        "utf-8",
                        404,
                        "Not found",
                        emptyMap(),
                        null,
                    )
                }
            }
        view.loadUrl("$origin/embed/index.html" + if (cloud) "?cloud" else "")
    }

    fun send(method: String, vararg args: Any?) {
        if (ready.isCompleted)
            view.evaluateJavascript("invokeStudio(0,'$method',${JSONArray(args.toList())})", null)
    }

    suspend fun call(method: String, vararg args: Any?): Any? {
        withTimeout(30000) { ready.await() }
        val id = ++sequence
        val result = CompletableDeferred<Any?>()
        pending[id] = result
        try {
            view.evaluateJavascript("invokeStudio($id,'$method',${JSONArray(args.toList())})", null)
            // Storage providers handle timeouts. Large transfers can take more than two minutes.
            if (cloud && (method == "uploadLogs" || method == "download")) return result.await()
            return withTimeout(120000) { result.await() }
        } finally {
            pending.remove(id)
        }
    }

    fun reply(id: Int, value: Any? = null, error: String? = null) {
        view.evaluateJavascript("reply(...${JSONArray(listOf(id, value, error))})", null)
    }

    fun destroy() {
        synchronized(downloads) {
            destroyed = true
            cleanup.removeCallbacksAndMessages(null)
            downloads.values.forEach { it.close() }
            downloads.clear()
        }
        sockets.close()
        if (webView.isInitialized()) view.destroy()
    }
}
