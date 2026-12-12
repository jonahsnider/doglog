import SwiftUI
import UniformTypeIdentifiers
import WebKit

/// Only the active import is exposed to WebKit, under an opaque identifier.
@MainActor
final class Resources: NSObject, WKURLSchemeHandler {
  var importing: LogSource?
  // Device bundle paths can use either /private/var or /var. Normalize both sides of the containment check.
  let root = Bundle.main.resourceURL!.appending(path: "Renderer", directoryHint: .isDirectory).standardizedFileURL

  func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
    guard let url = task.request.url, url.host == "localhost" else {
      task.didFailWithError(URLError(.badURL))
      return
    }
    let file: URL
    if let importing, let local = importing.file, url.path == "/log/" + importing.id {
      file = local
    } else {
      file = root.appending(path: url.path).standardizedFileURL
      guard file.path.hasPrefix(root.path + "/") else {
        task.didFailWithError(URLError(.noPermissionsToReadFile))
        return
      }
    }
    let mime: String
    switch file.pathExtension {
    case "js": mime = "text/javascript"
    case "wasm": mime = "application/wasm"
    case "css": mime = "text/css"
    default: mime = UTType(filenameExtension: file.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
    }
    do {
      let data = try Data(contentsOf: file, options: .mappedIfSafe)
      let response = HTTPURLResponse(
        url: url, statusCode: 200, httpVersion: nil,
        headerFields: ["Content-Type": mime, "Content-Length": String(data.count)])!
      task.didReceive(response)
      task.didReceive(data)
      task.didFinish()
    } catch {
      task.didFailWithError(error)
    }
  }

  func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

struct Entry: Hashable, Identifiable, Codable {
  let name: String
  let widget: String
  var id: String { name }
  var title: String { name.split(separator: "/").last.map(String.init) ?? name }
}

/// The renderer uses binding indexes. Save connections by path so they survive changes in visible entries.
struct RenderedWidget: Decodable, Hashable {
  struct Binding: Decodable, Hashable {
    let entry: String
    let role: String?
    let color: Int?
    let hidden: Bool?
    let robot: String?
    let connectedFrom: [Int]?
  }

  let type: String
  let options: [String: String]?
  let bindings: [Binding]?
}

struct Panel: Hashable, Identifiable, Codable {
  let id: UUID
  var entries: [Entry]
  var widget: String
  private struct Style: Hashable, Codable {
    let role: String?
    let color: Int?
    let hidden: Bool?
    let robot: String?
    var sources: [String]
  }

  private var styles: [String: Style]?
  private var options: [String: String] = [:]

  init(entries: [Entry], widget: String? = nil) {
    self.widget = widget ?? entries[0].widget
    self.id = UUID()
    self.entries = entries
  }

  mutating func setEntries(_ selection: [Entry], widget: String) {
    if self.widget != widget {
      self.widget = widget
      options = [:]
      styles = nil
    } else if let styles {
      let kept = Set(selection.map(\.name))
      self.styles = styles.filter { kept.contains($0.key) }.mapValues { style in
        var updated = style
        updated.sources.removeAll { !kept.contains($0) }
        return updated
      }
    }
    entries = selection
  }

  mutating func update(from rendered: RenderedWidget) {
    guard rendered.type == widget else { return }
    options = rendered.options ?? [:]
    let bindings = rendered.bindings ?? []
    var updated = styles ?? [:]
    let visible = Set(bindings.map(\.entry))
    for binding in bindings where entries.contains(where: { $0.name == binding.entry }) {
      let absent = updated[binding.entry]?.sources.filter { !visible.contains($0) } ?? []
      let sources = (binding.connectedFrom ?? []).compactMap { index in
        bindings.indices.contains(index) ? bindings[index].entry : nil
      }
      updated[binding.entry] = Style(
        role: binding.role, color: binding.color, hidden: binding.hidden, robot: binding.robot,
        sources: absent + sources)
    }
    styles = updated
  }

  var layout: [String: Any] {
    let bindings = entries.map { entry -> [String: Any] in
      var binding: [String: Any] = ["entry": entry.name]
      guard let style = styles?[entry.name] else { return binding }
      binding["role"] = style.role
      binding["color"] = style.color
      binding["hidden"] = style.hidden
      binding["robot"] = style.robot
      let indexes = style.sources.compactMap { source in entries.firstIndex { $0.name == source } }
      if !indexes.isEmpty { binding["connectedFrom"] = indexes }
      return binding
    }
    var widget: [String: Any] = ["type": self.widget, "bindings": bindings]
    if !options.isEmpty { widget["options"] = options }
    return ["kind": "pane", "widget": widget]
  }
}

struct Dashboard: Hashable, Identifiable, Codable {
  let id: UUID
  var title: String
  var panels: [Panel]

  init(title: String = "", panels: [Panel] = []) {
    id = UUID()
    self.title = title
    self.panels = panels
  }
}

struct LogSource: Identifiable, Hashable {
  let id: String
  let file: URL?
  let hidden: Bool
  var host: String?
  var status: String?
  var title: String { file?.lastPathComponent ?? host ?? "Live" }
  var statusLabel: String {
    switch status {
    case "connected": "Connected"
    case "reconnecting": "Reconnecting…"
    case "no-robot-code": "No robot code"
    case "disconnected": "Disconnected"
    default: "Connecting…"
    }
  }
}

@MainActor @Observable
final class Renderer: NSObject, WKNavigationDelegate {
  private(set) var tree: EntryTree?
  var error: String?
  private(set) var recordingError: String?
  private(set) var sources: [LogSource] = []
  var live: LogSource? { sources.first { $0.id == "live" } }
  let transport = NTTransport()
  private var pendingTarget: String?
  private var restoring = false
  private static let sessionKey = "hasLiveSession"

  let playback = Playback()
  private let resources = Resources()
  private var pending: [URL] = []
  private enum Startup { case idle, loading, ready }
  private var startup = Startup.idle
  private(set) var busy = false
  private var changingVisibility = false
  var loading: Bool { busy && !changingVisibility }
  private var options: [String: Any] = [:]

  @ObservationIgnored lazy var view: WKWebView = {
    let config = WKWebViewConfiguration()
    config.setURLSchemeHandler(resources, forURLScheme: "studio")
    config.userContentController.add(transport, name: "ntSocket")
    let view = WKWebView(frame: .zero, configuration: config)
    transport.view = view
    view.scrollView.contentInsetAdjustmentBehavior = .never
    view.navigationDelegate = self
    #if DEBUG
      view.isInspectable = true
    #endif
    return view
  }()

  @ObservationIgnored lazy var values = EntryValues(view)

  /// Start WebKit while the user chooses a log. Only a pending operation should disable the list.
  func prepare(options: [String: Any]) {
    guard startup == .idle else { return }
    restoring = UserDefaults.standard.bool(forKey: Self.sessionKey)
    self.options = options
    start()
  }

  func open(_ file: URL, options: [String: Any]) {
    if let source = sources.first(where: { $0.file == file }) {
      updateOptions(options)
      if source.hidden { sourceAction(.toggle, source) }
      return
    }
    guard !pending.contains(file), resources.importing?.file != file else { return }
    self.options = options
    pending.append(file)
    start()
  }

  func connect(_ target: String, options: [String: Any]) {
    guard live == nil, !busy else { return }
    pendingTarget = target
    self.options = options
    start()
  }

  private func start() {
    if startup == .ready {
      openNext()
      return
    }
    busy = restoring || !pending.isEmpty || pendingTarget != nil
    if startup == .idle {
      startup = .loading
      view.load(URLRequest(url: URL(string: "studio://localhost/embed/index.html")!))
    }
  }

  func updateOptions(_ options: [String: Any]) {
    guard !NSDictionary(dictionary: self.options).isEqual(to: options) else { return }
    self.options = options
    guard startup == .ready, tree != nil else { return }
    Task {
      do {
        _ = try await view.callAsyncJavaScript(
          "window.studio.updateOptions(options)",
          arguments: ["options": options], in: nil, contentWorld: .page)
        playback.watch()
      } catch { report(error) }
    }
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    Task {
      do {
        _ = try await view.callAsyncJavaScript(
          """
          if (!window.studio) {
            await new Promise((resolve, reject) => {
              const timer = setTimeout(() => reject(new Error("Renderer startup timed out")), 15000);
              window.addEventListener("studio-ready", () => {
                clearTimeout(timer);
                resolve();
              }, {once: true});
            });
          }
          """, arguments: [:], in: nil, contentWorld: .page)
        startup = .ready
        busy = false
        playback.attach(self)
        openNext()
      } catch { failed(error) }
    }
  }

  private func openNext() {
    guard !busy else { return }
    if restoring {
      restoring = false
      perform("return await window.studio.restore(options)", arguments: ["options": options])
      return
    }
    if let target = pendingTarget {
      pendingTarget = nil
      perform("return await window.studio.connect(target, options)", arguments: ["target": target, "options": options])
      return
    }
    guard !pending.isEmpty else { return }
    let file = pending.removeFirst()
    let source = LogSource(id: UUID().uuidString, file: file, hidden: false)
    resources.importing = source
    perform(
      "return await window.studio.open(id, name, options)",
      arguments: ["id": source.id, "name": file.lastPathComponent, "options": options])
  }

  enum SourceAction: String { case toggle, solo, close, move, disconnect, reconnect }

  func sourceAction(_ action: SourceAction, _ source: LogSource, index: Int = 0) {
    guard !busy else { return }
    changingVisibility = action == .toggle || action == .solo
    perform(
      "return await window.studio.sourceAction(action, id, index)",
      arguments: ["action": action.rawValue, "id": source.id, "index": index])
  }

  private func perform(_ command: String, arguments: [String: Any]) {
    busy = true
    Task {
      defer {
        resources.importing = nil
        busy = false
        changingVisibility = false
        openNext()
      }
      do {
        let result = try await view.callAsyncJavaScript(command, arguments: arguments, in: nil, contentWorld: .page)
        try apply(result)
        playback.watch()
        values.refresh()
      } catch { report(error) }
    }
  }

  var monitoredHost: String? { live?.status == "disconnected" ? nil : live?.host }

  func monitorLive() async {
    while monitoredHost != nil, !Task.isCancelled {
      do {
        try await Task.sleep(for: .milliseconds(250))
        guard !busy else { continue }
        let result = try await view.callAsyncJavaScript(
          "return window.studio.liveChanges()", arguments: [:], in: nil, contentWorld: .page)
        guard !Task.isCancelled, !busy, result is [String: Any] else { continue }
        let status = live?.status
        try apply(result)
        if status != live?.status { playback.watch() }
        values.refresh()
      } catch {
        if !Task.isCancelled { report(error) }
        return
      }
    }
  }

  private func apply(_ result: Any?) throws {
    guard let data = result as? [String: Any], let metadata = data["entries"] as? [[String: Any]],
      let rows = data["sources"] as? [[String: Any]], let limit = data["maxWidgetEntries"] as? Int
    else { throw URLError(.cannotParseResponse) }
    let known = sources + [resources.importing].compactMap { $0 }
    var next = try rows.map { row in
      guard let id = row["id"] as? String, let hidden = row["hidden"] as? Bool,
        let source = known.first(where: { $0.id == id })
      else { throw URLError(.cannotParseResponse) }
      return LogSource(id: id, file: source.file, hidden: hidden)
    }
    if let live = data["live"] as? [String: Any], let host = live["host"] as? String,
      let status = live["status"] as? String
    {
      next.insert(
        LogSource(id: "live", file: nil, hidden: live["hidden"] as? Bool ?? false, host: host, status: status), at: 0)
    }
    if sources != next { sources = next }
    recordingError = data["recordingError"] as? String
    UserDefaults.standard.set(live != nil, forKey: Self.sessionKey)
    var fieldRoots: [String: String] = [:]
    var compatible: [String: [String]] = [:]
    var searchTypes: [String: String] = [:]
    let entries = metadata.compactMap { item -> Entry? in
      guard let name = item["name"] as? String, let widget = item["widget"] as? String,
        let types = item["compatible"] as? [String]
      else { return nil }
      fieldRoots[name] = item["fieldRoot"] as? String
      compatible[name] = types
      searchTypes[name] = item["searchType"] as? String
      return Entry(name: name, widget: widget)
    }
    tree = EntryTree(
      entries, searchTypes: searchTypes, compatible: compatible, fieldRoots: fieldRoots, limit: limit)
  }

  func saveRecording() async throws -> URL {
    // Read an immutable snapshot in chunks so WebKit doesn't bridge the entire recording in one message.
    defer { view.evaluateJavaScript("window.studio.endExport()", completionHandler: nil) }
    let result = try await view.callAsyncJavaScript(
      "return await window.studio.exportRecording()", arguments: [:], in: nil, contentWorld: .page)
    guard let info = result as? [String: Any], let name = info["name"] as? String,
      name.wholeMatch(of: /WPILIB_[0-9]{8}_[0-9]{6}\.wpilog/) != nil, let size = info["size"] as? Int, size > 0
    else { throw URLError(.cannotParseResponse) }
    return try await LogFile.receive(
      name: name, size: size, view: view, command: "return await window.studio.recordingChunk(offset, length)")
  }

  private func report(_ error: Error) {
    self.error = (error as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String ?? error.localizedDescription
  }

  private func failed(_ error: Error) {
    startup = .idle
    guard busy || tree != nil else { return }
    busy = false
    transport.stop()
    restoring = false
    pendingTarget = nil
    pending.removeAll()
    sources = []
    tree = nil
    report(error)
  }

  func show(_ panel: Panel, options: [String: Any]) async throws {
    _ = try await view.callAsyncJavaScript(
      "await window.studio.show(layout, options, widget => window.webkit.messageHandlers.widgetOptions?.postMessage({ id, widget }))",
      arguments: ["layout": panel.layout, "id": panel.id.uuidString, "options": options], in: nil, contentWorld: .page)
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    failed(error)
  }

  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
    failed(error)
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    let wasOpen = tree != nil
    failed(URLError(.networkConnectionLost))
    if wasOpen { error = "The dashboard closed. Reopen your logs to continue." }
  }

  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
    action.request.url?.absoluteString == "studio://localhost/embed/index.html"
      && action.targetFrame?.isMainFrame == true ? .allow : .cancel
  }
}

struct Canvas: UIViewRepresentable {
  let renderer: Renderer
  func makeUIView(context: Context) -> WKWebView { renderer.view }
  func updateUIView(_ view: WKWebView, context: Context) {}
}

extension LogFile {
  @MainActor static func receive(name: String, size: Int, view: WKWebView, command: String) async throws -> URL {
    let folder = URL.temporaryDirectory.appending(component: UUID().uuidString)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: folder) }
    let file = folder.appending(component: name)
    try Data().write(to: file)
    let handle = try FileHandle(forWritingTo: file)
    defer { try? handle.close() }
    let chunk = 512 * 1024
    for offset in stride(from: 0, to: size, by: chunk) {
      try Task.checkCancellation()
      let length = min(size - offset, chunk)
      let part = try await view.callAsyncJavaScript(
        command, arguments: ["offset": offset, "length": length],
        in: nil, contentWorld: .page)
      guard let encoded = part as? String, let data = Data(base64Encoded: encoded), data.count == length
      else { throw URLError(.cannotDecodeContentData) }
      try handle.write(contentsOf: data)
    }
    try handle.synchronize()
    return try await Task.detached(priority: .userInitiated) { try LogFile.importCopy(of: file) }.value
  }
}
