import WebKit

/// The renderer owns the NT protocol and reconnection. A socket ID lasts for one connection attempt.
@MainActor
final class NTTransport: NSObject, WKScriptMessageHandler, @preconcurrency URLSessionWebSocketDelegate {
  weak var view: WKWebView?
  private let session = URLSession(configuration: .ephemeral, delegate: nil, delegateQueue: .main)
  private var sockets: [Int: URLSessionWebSocketTask] = [:]
  private var batch = NTBatch()
  private var delivery: Task<Void, Never>?

  func stop() {
    delivery?.cancel()
    delivery = nil
    batch = NTBatch()
    for socket in sockets.values { socket.cancel() }
    sockets.removeAll()
  }

  static func endpoint(_ raw: String, protocols: [String]) -> URL? {
    guard let url = URL(string: raw, encodingInvalidCharacters: false),
      url.scheme == "ws", url.host?.isEmpty == false, url.port == 5810 || url.port == 6810,
      url.user == nil, url.password == nil, url.query == nil, url.fragment == nil,
      url.path(percentEncoded: true).wholeMatch(of: /\/nt\/[a-zA-Z0-9_-]+/) != nil,
      !protocols.isEmpty,
      protocols.allSatisfy({ $0 == "v4.1.networktables.first.wpi.edu" || $0 == "networktables.first.wpi.edu" })
    else { return nil }
    return url
  }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    guard message.frameInfo.isMainFrame, message.webView === view,
      let page = message.frameInfo.request.url?.absoluteString,
      page == "studio://localhost/embed/index.html" || page == "studio://localhost/embed/index.html?cloud",
      let body = message.body as? [String: Any], let id = body["id"] as? Int
    else { return }

    switch body["action"] as? String {
    case "open":
      guard sockets[id] == nil else { return }
      guard let raw = body["url"] as? String, let protocols = body["protocols"] as? [String],
        let url = Self.endpoint(raw, protocols: protocols)
      else {
        enqueue(id, "close")
        return
      }
      let socket = session.webSocketTask(with: url, protocols: protocols)
      socket.delegate = self
      sockets[id] = socket
      socket.resume()
    case "send":
      guard let socket = sockets[id], let data = body["data"] as? String, let binary = body["binary"] as? Bool else {
        return
      }
      let frame: URLSessionWebSocketTask.Message
      if binary {
        guard let bytes = Data(base64Encoded: data) else { return }
        frame = .data(bytes)
      } else {
        frame = .string(data)
      }
      socket.send(frame) { error in
        if error != nil { socket.cancel() }
      }
    case "close":
      sockets.removeValue(forKey: id)?.cancel(with: .normalClosure, reason: nil)
    default: break
    }
  }

  func urlSession(
    _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest
  ) async -> URLRequest? { nil }

  func urlSession(
    _ session: URLSession, webSocketTask socket: URLSessionWebSocketTask, didOpenWithProtocol selected: String?
  ) {
    guard let id = sockets.first(where: { $0.value === socket })?.key else { return }
    enqueue(id, "open", .string(selected ?? ""))
    Task {
      do {
        while sockets[id] === socket {
          let frame = try await socket.receive()
          guard sockets[id] === socket else { return }
          enqueue(id, "message", frame)
          // Stop reading while the renderer catches up. A dropped frame could contain a topic announcement.
          while batch.full, let delivery { await delivery.value }
        }
      } catch {
        close(socket)
      }
    }
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    close(task)
  }

  private func close(_ task: URLSessionTask) {
    guard let id = sockets.first(where: { $0.value === task })?.key else { return }
    sockets.removeValue(forKey: id)
    enqueue(id, "close")
  }

  private func enqueue(_ id: Int, _ type: String, _ message: URLSessionWebSocketTask.Message = .string("")) {
    batch.append(id, type, message)
    if delivery == nil { deliver() }
  }

  /// Allow one call in flight while subsequent frames accumulate for the next call.
  private func deliver() {
    delivery = Task {
      do {
        try await Task.sleep(for: .milliseconds(4))
        let events = batch.events
        batch = NTBatch()
        _ = try await view?.callAsyncJavaScript(
          "(window.studioCloud ?? window.studio).socketEvents(events)", arguments: ["events": events], in: nil,
          contentWorld: .page)
        guard !Task.isCancelled else { return }
        delivery = nil
        if !batch.events.isEmpty { deliver() }
      } catch {
        if !Task.isCancelled { stop() }
      }
    }
  }
}

struct NTBatch {
  private(set) var events: [[String: Any]] = []
  private var bytes = 0
  var full: Bool { events.count >= 256 || bytes >= 1024 * 1024 }

  mutating func append(_ id: Int, _ type: String, _ message: URLSessionWebSocketTask.Message) {
    let data: String
    let binary: Bool
    switch message {
    case .string(let text):
      data = text
      binary = false
    case .data(let chunk):
      data = chunk.base64EncodedString()
      binary = true
    @unknown default: return
    }
    bytes += data.utf8.count
    events.append(["id": id, "type": type, "data": data, "binary": binary])
  }
}
