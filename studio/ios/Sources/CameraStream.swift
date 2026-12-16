import WebKit

/// Foundation separates multipart responses into individual JPEGs. Keep only the latest
/// complete frame when the renderer falls behind.
@MainActor
final class CameraStream: NSObject, WKScriptMessageHandlerWithReply, @preconcurrency URLSessionDataDelegate {
  typealias Reply = @MainActor (Any?, String?) -> Void

  @MainActor private final class Feed {
    let task: URLSessionDataTask
    var accepted = false
    var bytes: Data?
    var latest: Data?
    var reader: Reply?

    init(_ task: URLSessionDataTask) { self.task = task }

    func deliver() {
      guard let latest, let reader else { return }
      self.latest = nil
      self.reader = nil
      reader(latest.base64EncodedString(), nil)
    }
  }

  private var streams: [String: Feed] = [:]
  private lazy var session: URLSession = {
    let config = URLSessionConfiguration.ephemeral
    config.httpCookieStorage = nil
    config.urlCredentialStorage = nil
    config.urlCache = nil
    return URLSession(configuration: config, delegate: self, delegateQueue: .main)
  }()

  func userContentController(
    _ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping Reply
  ) {
    guard message.frameInfo.isMainFrame, let source = message.frameInfo.request.url, source.scheme == "studio",
      source.host == "localhost",
      let input = message.body as? [String: String], let id = input["id"]
    else {
      replyHandler(nil, "Invalid camera request.")
      return
    }
    if input["action"] == "close" {
      if let stream = streams.removeValue(forKey: id) {
        stream.task.cancel()
        stream.reader?(nil, "Camera closed.")
      }
      replyHandler(nil, nil)
      return
    }
    if let raw = input["url"], let url = URL(string: raw), ["http", "https"].contains(url.scheme),
      url.host != nil, url.user == nil, url.password == nil, streams[id] == nil
    {
      let task = session.dataTask(with: url)
      streams[id] = Feed(task)
      task.resume()
    }
    guard let stream = streams[id], stream.reader == nil else {
      replyHandler(nil, "Camera unavailable.")
      return
    }
    stream.reader = replyHandler
    stream.deliver()
  }

  func urlSession(
    _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void
  ) {
    completionHandler(nil)
  }

  func urlSession(
    _ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
    completionHandler: @escaping @Sendable (URLSession.ResponseDisposition) -> Void
  ) {
    guard let stream = streams.values.first(where: { $0.task === dataTask }), let http = response as? HTTPURLResponse,
      http.statusCode == 200
    else {
      completionHandler(.cancel)
      return
    }
    switch http.mimeType {
    case "multipart/x-mixed-replace": stream.accepted = true
    case "image/jpeg" where stream.accepted:
      if let bytes = stream.bytes, !bytes.isEmpty {
        stream.latest = bytes
        stream.deliver()
      }
      stream.bytes = Data()
    default:
      completionHandler(.cancel)
      return
    }
    completionHandler(.allow)
  }

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
    guard let stream = streams.values.first(where: { $0.task === dataTask }), let count = stream.bytes?.count,
      count + data.count <= 8 * 1024 * 1024
    else {
      dataTask.cancel()
      return
    }
    stream.bytes?.append(data)
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    guard let id = streams.first(where: { $0.value.task === task })?.key else { return }
    streams.removeValue(forKey: id)?.reader?(nil, error?.localizedDescription ?? "Camera stream ended.")
  }
}
