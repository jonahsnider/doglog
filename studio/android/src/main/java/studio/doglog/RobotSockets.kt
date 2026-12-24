package studio.doglog

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Handler
import android.os.Looper
import okhttp3.*
import okio.ByteString
import okio.ByteString.Companion.decodeBase64
import org.json.JSONArray
import org.json.JSONObject

val http = OkHttpClient.Builder().followRedirects(false).build()

internal fun validSocket(url: String, protocols: List<String>) =
    Regex("ws://[a-zA-Z0-9.-]+:(5810|6810)/nt/[a-zA-Z0-9_-]+").matches(url) &&
        protocols.isNotEmpty() &&
        protocols.all {
            it == "networktables.first.wpi.edu" || it == "v4.1.networktables.first.wpi.edu"
        }

// Android can keep cellular as the default route on the robot's offline Wi-Fi.
fun Context.robotClient(): OkHttpClient {
    val manager = getSystemService(ConnectivityManager::class.java)
    @Suppress("DEPRECATION")
    val wifi =
        manager.allNetworks.firstOrNull {
            manager.getNetworkCapabilities(it)?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ==
                true
        } ?: return http
    return http.newBuilder().socketFactory(wifi.socketFactory).build()
}

class RobotSockets(val context: Context, val deliver: (JSONArray) -> Unit) {
    private val sockets = mutableMapOf<Int, WebSocket>()
    private val handler = Handler(Looper.getMainLooper())
    private var batch = JSONArray()

    private fun enqueue(id: Int, type: String, data: String = "", binary: Boolean = false) {
        if (batch.length() == 0)
            handler.postDelayed(
                {
                    val events = batch
                    batch = JSONArray()
                    deliver(events)
                },
                8,
            )
        batch.put(json("id" to id, "type" to type, "data" to data, "binary" to binary))
    }

    fun handle(input: JSONObject) {
        val id = input.getInt("id")
        when (input.getString("action")) {
            "close" -> sockets.remove(id)?.cancel()
            "send" -> {
                val socket = sockets[id] ?: return
                val data = input.getString("data")
                if (input.getBoolean("binary")) socket.send(data.decodeBase64()!!)
                else socket.send(data)
            }
            "open" -> {
                val url = input.getString("url")
                val names = input.getJSONArray("protocols")
                val protocols = List(names.length()) { names.getString(it) }
                if (!validSocket(url, protocols)) return enqueue(id, "close")
                val request =
                    Request.Builder()
                        .url(url)
                        .header("Sec-WebSocket-Protocol", protocols.joinToString())
                        .build()
                sockets[id] =
                    context
                        .robotClient()
                        .newWebSocket(
                            request,
                            object : WebSocketListener() {
                                fun emit(
                                    socket: WebSocket,
                                    type: String,
                                    data: String = "",
                                    binary: Boolean = false,
                                ) {
                                    handler.post {
                                        if (sockets[id] === socket) {
                                            if (type == "close") sockets.remove(id)
                                            enqueue(id, type, data, binary)
                                        }
                                    }
                                }

                                override fun onOpen(webSocket: WebSocket, response: Response) =
                                    emit(
                                        webSocket,
                                        "open",
                                        response.header("Sec-WebSocket-Protocol").orEmpty(),
                                    )

                                override fun onMessage(webSocket: WebSocket, text: String) =
                                    emit(webSocket, "message", text)

                                override fun onMessage(webSocket: WebSocket, bytes: ByteString) =
                                    emit(webSocket, "message", bytes.base64(), true)

                                override fun onFailure(
                                    webSocket: WebSocket,
                                    t: Throwable,
                                    response: Response?,
                                ) = emit(webSocket, "close")

                                override fun onClosing(
                                    webSocket: WebSocket,
                                    code: Int,
                                    reason: String,
                                ) {
                                    webSocket.close(1000, null)
                                    emit(webSocket, "close")
                                }
                            },
                        )
            }
        }
    }

    fun close() {
        sockets.values.forEach { it.cancel() }
        sockets.clear()
        handler.removeCallbacksAndMessages(null)
    }
}
