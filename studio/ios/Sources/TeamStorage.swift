import CryptoKit
import WebKit

@MainActor
final class TeamTransferBackground {
  private var identifier = UIBackgroundTaskIdentifier.invalid

  init(_ name: String) {
    identifier = UIApplication.shared.beginBackgroundTask(withName: name) { [weak self] in self?.end() }
  }

  func end() {
    guard identifier != .invalid else { return }
    UIApplication.shared.endBackgroundTask(identifier)
    identifier = .invalid
  }
}

/// Only the bundled Cloud page can read selected logs or send signed storage requests.
@MainActor
final class TeamStorage: NSObject, WKScriptMessageHandlerWithReply {
  private var requests: [String: Task<Void, Never>] = [:]

  let resources: Resources
  private var selected: [String: LocalLog] = [:]

  func upload(_ urls: [URL], view: WKWebView) async throws -> String {
    let background = TeamTransferBackground("Uploading team logs")
    defer { background.end() }
    let files = try await Task.detached(priority: .userInitiated) {
      try urls.map { url in
        let file = try LocalLog(url)
        return (file, try Self.fingerprint(file.url))
      }
    }.value
    var logs: [[String: Any]] = []
    defer { selected.removeAll() }
    for (file, fingerprint) in files {
      let name = file.url.lastPathComponent
      let token = UUID().uuidString + "/" + name
      selected[token] = file
      logs.append(["localPath": token, "name": name, "size": file.size, "fingerprint": fingerprint])
    }
    let result = try await view.callAsyncJavaScript(
      "return await window.studioCloud.uploadLogs(logs)", arguments: ["logs": logs], in: nil, contentWorld: .page)
    guard let message = result as? String else { throw URLError(.cannotParseResponse) }
    return message
  }

  private nonisolated static func fingerprint(_ url: URL) throws -> String {
    let handle = try FileHandle(forReadingFrom: url)
    defer { try? handle.close() }
    var hash = SHA256()
    while let chunk = try handle.read(upToCount: 1024 * 1024), !chunk.isEmpty {
      hash.update(data: chunk)
    }
    return hash.finalize().map { String(format: "%02x", $0) }.joined()
  }

  private func selectedFile(_ token: String) throws -> LocalLog {
    guard let file = selected[token] else { throw URLError(.noPermissionsToReadFile) }
    return file
  }

  init(resources: Resources) {
    self.resources = resources
  }

  func userContentController(
    _ controller: WKUserContentController, didReceive message: WKScriptMessage,
    replyHandler: @escaping @MainActor (Any?, String?) -> Void
  ) {
    guard message.frameInfo.isMainFrame,
      message.frameInfo.request.url == Cloud.url,
      let input = message.body as? [String: Any], let action = input["action"] as? String,
      let id = input["id"] as? String
    else {
      replyHandler(nil, "Invalid request")
      return
    }
    if action == "cancel" {
      requests[id]?.cancel()
      if input["sftp"] as? Bool == true { storage_cancel() }
      replyHandler(nil, nil)
      return
    }
    let work = Task {
      defer { requests[id] = nil }
      do { replyHandler(try await self.perform(action, input), nil) } catch {
        replyHandler(nil, error.localizedDescription)
      }
    }
    requests[id] = work
  }

  nonisolated static func localLog(_ path: String, folder: URL = RobotDownloads.folder) throws -> URL {
    let root = folder.resolvingSymlinksInPath().standardizedFileURL
    let file = root.appending(path: path).resolvingSymlinksInPath().standardizedFileURL
    guard LogFile.supports(file), file.path.hasPrefix(root.path + "/"),
      try file.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile == true
    else { throw URLError(.badURL) }
    return file
  }

  private func perform(_ action: String, _ input: [String: Any]) async throws -> Any? {
    if action == "http" {
      guard let raw = input["url"] as? String, let url = URL(string: raw), ["http", "https"].contains(url.scheme),
        url.user == nil, url.password == nil, let method = input["method"] as? String,
        let headers = input["headers"] as? [String: String]
      else { throw URLError(.badURL) }
      var request = URLRequest(url: url)
      request.httpMethod = method
      request.allHTTPHeaderFields = headers
      if let body = input["body"] as? String { request.httpBody = Data(base64Encoded: body) }
      let session = URLSession(configuration: .ephemeral, delegate: NoRedirect(), delegateQueue: nil)
      defer { session.invalidateAndCancel() }
      let (file, response) = try await session.download(for: request)
      defer { try? FileManager.default.removeItem(at: file) }
      guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
      return ["body": try resources.download(file), "status": http.statusCode, "headers": http.allHeaderFields]
    }
    if action == "range", let path = input["localPath"] as? String, let offset = input["offset"] as? UInt64,
      let length = input["length"] as? Int, (0...8_388_608).contains(length)
    {
      let selected = try selectedFile(path)
      return try await Task.detached { () throws -> String in
        let file = try FileHandle(forReadingFrom: selected.url)
        defer { try? file.close() }
        try file.seek(toOffset: offset)
        let bytes = try file.read(upToCount: length) ?? Data()
        guard bytes.count == length else { throw URLError(.cannotDecodeContentData) }
        return bytes.base64EncodedString()
      }.value
    }
    let request = String(decoding: try JSONSerialization.data(withJSONObject: input), as: UTF8.self)
    let path = input["localPath"] as? String ?? ""
    let temporary = URL.temporaryDirectory.appending(component: UUID().uuidString)
    defer {
      try? FileManager.default.removeItem(at: temporary)
      try? FileManager.default.removeItem(at: temporary.appendingPathExtension("part"))
    }
    let selected = try action == "upload" ? selectedFile(path) : nil
    let result = try await Task.detached {
      let local = selected?.url ?? temporary
      guard let raw = storage_request(request, local.path) else { throw URLError(.unknown) }
      defer { studio_free(raw) }
      let json = Data(String(cString: raw).utf8)
      if let failure = try? JSONDecoder().decode([String: String].self, from: json), let error = failure["error"] {
        throw NSError(domain: "SFTP", code: 1, userInfo: [NSLocalizedDescriptionKey: error])
      }
      return json
    }.value
    if action == "download" { return try resources.download(temporary) }
    return try JSONSerialization.jsonObject(with: result, options: .fragmentsAllowed)
  }
}

final class NoRedirect: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest, completionHandler: @escaping @Sendable (URLRequest?) -> Void
  ) {
    completionHandler(nil)
  }
}
