import SwiftUI
import UniformTypeIdentifiers
import WebKit

/// Imports and storage downloads are exposed to WebKit under opaque identifiers.
@MainActor
final class Resources: NSObject, WKURLSchemeHandler {
  var importing: LogSource?
  private var downloads: [String: FileHandle] = [:]
  private var streams: [ObjectIdentifier: Task<Void, Never>] = [:]

  // The caller unlinks the temporary file once we have a handle to it.
  func download(_ file: URL) throws -> [String: Any] {
    try Task.checkCancellation()
    let handle = try FileHandle(forReadingFrom: file)
    let size = try handle.seekToEnd()
    try handle.seek(toOffset: 0)
    let token = UUID().uuidString
    downloads[token] = handle
    Task { [weak self] in
      try await Task.sleep(for: .seconds(120))
      self?.downloads[token] = nil
    }
    return ["token": token, "size": size]
  }

  private func stream(_ handle: FileHandle, url: URL, task: WKURLSchemeTask) {
    let id = ObjectIdentifier(task)
    streams[id] = Task {
      defer {
        streams[id] = nil
        try? handle.close()
      }
      do {
        guard !Task.isCancelled else { return }
        task.didReceive(
          HTTPURLResponse(
            url: url, statusCode: 200, httpVersion: nil,
            headerFields: ["Content-Type": "application/octet-stream"])!)
        while !Task.isCancelled {
          guard let chunk = try handle.read(upToCount: 512 * 1024), !chunk.isEmpty else {
            task.didFinish()
            return
          }
          task.didReceive(chunk)
          await Task.yield()
        }
      } catch {
        task.didFailWithError(error)
      }
    }
  }

  // Device bundle paths can use either /private/var or /var. Normalize both sides of the containment check.
  let root = Bundle.main.resourceURL!.appending(path: "Renderer", directoryHint: .isDirectory).standardizedFileURL

  func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
    guard let url = task.request.url, url.host == "localhost" else {
      task.didFailWithError(URLError(.badURL))
      return
    }
    if url.path.hasPrefix("/storage/") {
      guard let handle = downloads.removeValue(forKey: String(url.path.dropFirst("/storage/".count))) else {
        task.didFailWithError(URLError(.fileDoesNotExist))
        return
      }
      stream(handle, url: url, task: task)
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

  func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
    streams.removeValue(forKey: ObjectIdentifier(task))?.cancel()
  }
}

struct Entry: Hashable, Identifiable, Codable {
  let name: String
  let widget: String
  var id: String { name }
  var title: String { name.split(separator: "/").last.map(String.init) ?? name }
}

struct LogSource: Identifiable, Hashable {
  let id: String
  let file: URL?
  let hidden: Bool
  /// The source's readable name and the line below it, once the renderer has opened it.
  var name: String?
  var detail: String?
  var host: String?
  var status: String?
  /// Connected without any samples yet, so widgets draw it after the logs.
  var waitingForData = false
  /// Another source sets the time base, so this log has an offset from it.
  var hasOffset = false
  var remote: Bool { host?.hasPrefix("relay:") == true }
  var title: String { name ?? file?.lastPathComponent ?? "" }
}

@MainActor @Observable
final class Renderer: NSObject, WKNavigationDelegate {
  private(set) var tree: EntryTree?
  var error: String?
  private(set) var recordingError: String?
  private(set) var sources: [LogSource] = []
  private(set) var highlightedSource: String?
  private var clearHighlight: Task<Void, Never>?
  /// The visible sources in the order widgets draw them.
  var visibleSources: [LogSource] {
    let visible = sources.filter { !$0.hidden }
    return visible.filter { !$0.waitingForData } + visible.filter(\.waitingForData)
  }
  var live: LogSource? { sources.first { $0.id == "live" } }
  @ObservationIgnored var widgetOwner: UUID?
  /// The space the open dashboard's panes fill.
  @ObservationIgnored var dashboardSize = CGSize.zero
  weak var relay: Relay?
  let transport = NTTransport()
  let downloads = RobotDownloads()
  private var pendingTarget: String?
  private var restoring = false
  private static let sessionKey = "hasLiveSession"

  let playback = Playback()
  private let resources = Resources()
  private var pending: [URL] = []
  let recent = RecentLogs()
  private var local: [URL: (log: LocalLog, previous: String?)] = [:]

  /// The team logs that open and pending files came from. Logs in different runs can share a file name.
  private var teamLogs: [URL: Cloud.Log] = [:]

  /// The open copy of a team log.
  func openFile(_ teamLog: String) -> URL? {
    sources.compactMap(\.file).first { teamLogs[$0]?.id == teamLog }
  }

  func openLocal(_ log: LocalLog, options: [String: Any], replacing previous: String?, from teamLog: Cloud.Log?) {
    local[log.url] = (log, previous)
    if sources.contains(where: { $0.file == log.url }) { recent.remember(log.url, replacing: previous) }
    open(log.url, options: options, from: teamLog)
  }

  private func release(_ file: URL) {
    local[file] = nil
    teamLogs[file] = nil
    if LogFile.isTemporary(file) { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
  }
  private enum Startup { case idle, loading, ready }
  private var startup = Startup.idle
  private(set) var ready = false
  private(set) var busy = false
  private(set) var savingRecording = false
  private var changingVisibility = false
  var loading: Bool { busy && !changingVisibility }
  private var options: [String: Any] = [:]

  @ObservationIgnored lazy var view: WKWebView = {
    let config = WKWebViewConfiguration()
    #if DEBUG
      config.applicationNameForUserAgent = "StudioDev"
    #endif
    // WebKit also holds back a video's metadata and frames until it's allowed to play
    config.mediaTypesRequiringUserActionForPlayback = []
    config.allowsInlineMediaPlayback = true
    config.userContentController.addScriptMessageHandler(CameraStream(), contentWorld: .page, name: "camera")
    config.setURLSchemeHandler(resources, forURLScheme: "studio")
    config.userContentController.add(transport, name: "ntSocket")
    config.userContentController.add(downloads, name: "robotEnabled")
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

  func open(_ file: URL, options: [String: Any], from teamLog: Cloud.Log?) {
    if let teamLog { teamLogs[file] = teamLog }
    if !busy, showOpen(file) {
      updateOptions(options)
      return
    }
    guard !pending.contains(file), resources.importing?.file != file else { return }
    self.options = options
    pending.append(file)
    start()
  }

  /// The open source for a file. Team logs match only by ID, and other logs by file name like on the web.
  nonisolated static func openSource(for file: URL, in sources: [LogSource], teamLogs: [URL: String]) -> LogSource? {
    // Device paths can start with /private/var or /var
    let path = file.resolvingSymlinksInPath()
    if let source = sources.first(where: { $0.file?.resolvingSymlinksInPath() == path }) { return source }
    let teamLog = teamLogs[file]
    return sources.first { source in
      guard let other = source.file, teamLogs[other] == teamLog else { return false }
      return teamLog != nil || other.lastPathComponent == file.lastPathComponent
    }
  }

  /// Show the open log for this file, if any.
  private func showOpen(_ file: URL) -> Bool {
    guard let source = Self.openSource(for: file, in: sources, teamLogs: teamLogs.mapValues(\.id)) else {
      return false
    }
    if let open = source.file, open != file {
      if let teamLog = teamLogs[file] { teamLogs[open] = teamLog }
      release(file)
    }
    if source.hidden { sourceAction(.toggle, source) }
    clearHighlight?.cancel()
    highlightedSource = source.id
    clearHighlight = Task { [weak self] in
      try? await Task.sleep(for: .seconds(1))
      if !Task.isCancelled { self?.highlightedSource = nil }
    }
    return true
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
    guard startup == .ready else { return }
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
        ready = true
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
    if showOpen(file) {
      openNext()
      return
    }
    let source = LogSource(id: UUID().uuidString, file: file, hidden: false)
    resources.importing = source
    perform(
      "return await window.studio.open(id, name, path, options)",
      arguments: [
        "id": source.id, "name": file.lastPathComponent, "path": teamLogs[file]?.path as Any? ?? NSNull(),
        "options": options,
      ])
  }

  enum SourceAction: String { case toggle, solo, close, move, disconnect, reconnect, lineUp }

  func sourceAction(_ action: SourceAction, _ source: LogSource, index: Int = 0) {
    guard !busy else { return }
    changingVisibility = action == .toggle || action == .solo
    perform(
      "return await window.studio.sourceAction(action, id, index)",
      arguments: ["action": action.rawValue, "id": source.id, "index": index])
  }

  /// The offset the user typed, blank while the log is lined up automatically, and the automatic one.
  func offset(of source: LogSource) async throws -> (value: String, automatic: String) {
    let result = try await view.callAsyncJavaScript(
      "return window.studio.sourceOffset(id)", arguments: ["id": source.id], in: nil, contentWorld: .page)
    guard let data = result as? [String: String], let value = data["value"], let automatic = data["automatic"]
    else { throw URLError(.cannotParseResponse) }
    return (value, automatic)
  }

  /// Returns what's wrong with the typed offset, if anything.
  func setOffset(of source: LogSource, to text: String) async throws -> String? {
    let problem =
      try await view.callAsyncJavaScript(
        "return window.studio.setSourceOffset(id, text)", arguments: ["id": source.id, "text": text], in: nil,
        contentWorld: .page) as? String
    values.refresh()
    return problem
  }

  private func perform(_ command: String, arguments: [String: Any]) {
    busy = true
    Task {
      defer {
        if let file = resources.importing?.file {
          if !sources.contains(where: { $0.file == file }) {
            release(file)
          } else if let access = local[file] {
            recent.remember(file, replacing: access.previous)
          }
        }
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
        let name = row["name"] as? String, let detail = row["detail"] as? String,
        let source = known.first(where: { $0.id == id })
      else { throw URLError(.cannotParseResponse) }
      return LogSource(
        id: id, file: source.file, hidden: hidden, name: name, detail: detail,
        hasOffset: row["hasOffset"] as? Bool ?? false)
    }
    if let live = data["live"] as? [String: Any], let host = live["host"] as? String,
      let status = live["status"] as? String, let name = live["name"] as? String,
      let detail = live["detail"] as? String
    {
      next.insert(
        LogSource(
          id: "live", file: nil, hidden: live["hidden"] as? Bool ?? false, name: name, detail: detail, host: host,
          status: status, waitingForData: live["waitingForData"] as? Bool ?? false), at: 0)
    }
    if sources != next {
      for file in sources.compactMap(\.file) where !next.contains(where: { $0.file == file }) { release(file) }
      sources = next
    }
    recordingError = data["recordingError"] as? String
    UserDefaults.standard.set(live != nil, forKey: Self.sessionKey)
    tree = entryTree(metadata, limit: limit)
  }

  func pickerTree() async throws -> EntryTree? {
    guard let tree else { return nil }
    let result = try await view.callAsyncJavaScript(
      "return window.studio.pickerEntries()", arguments: [:], in: nil, contentWorld: .page)
    guard let metadata = result as? [[String: Any]] else { throw URLError(.cannotParseResponse) }
    return entryTree(metadata, limit: tree.limit)
  }

  private func entryTree(_ metadata: [[String: Any]], limit: Int) -> EntryTree {
    var fieldRoots: [String: String] = [:]
    var compatible: [String: [String]] = [:]
    var searchAliases: [String: String] = [:]
    var sources: [String: [String]] = [:]
    var tunable = Set<String>()
    let entries = metadata.compactMap { item -> Entry? in
      guard let name = item["name"] as? String, let widget = item["widget"] as? String,
        let types = item["compatible"] as? [String]
      else { return nil }
      fieldRoots[name] = item["fieldRoot"] as? String
      compatible[name] = types
      searchAliases[name] = item["searchAliases"] as? String
      sources[name] = item["sources"] as? [String]
      if item["tunable"] as? Bool == true { tunable.insert(name) }
      return Entry(name: name, widget: widget)
    }
    return EntryTree(
      entries, searchAliases: searchAliases, compatible: compatible, fieldRoots: fieldRoots, sources: sources,
      tunable: tunable, limit: limit)
  }

  func show(_ panel: DashboardPane, in dashboard: DashboardRow, wide: Bool, options: [String: Any]) async throws {
    let layout = dashboard.layout
    guard panel.widget != nil || layout != nil else { return }
    let formulas = try JSONSerialization.jsonObject(with: JSONEncoder().encode(dashboard.computed ?? []))
    _ = try await view.callAsyncJavaScript(
      """
      const tree = layout ? JSON.parse(layout) : {kind:"pane", id:key, widget:JSON.parse(widget)}
      await window.studio.show(tree,locked,computed,options,(changes) =>
        window.webkit.messageHandlers.widgetOptions?.postMessage(changes), index, zoomed, () =>
        window.webkit.messageHandlers.unlock?.postMessage(null), dashboard)
      """,
      arguments: [
        "dashboard": dashboard.id,
        "index": wide || layout == nil ? NSNull() : (dashboard.panes?.firstIndex(of: panel) ?? 0) as Any,
        "zoomed": (wide ? dashboard.zoomed : nil) ?? NSNull(), "key": panel.id, "widget": panel.widget ?? "",
        "layout": layout ?? "", "locked": dashboard.locked == true,
        "computed": formulas, "options": options,
      ], in: nil, contentWorld: .page)
  }

  func saveRecording(compressed: Bool) async throws -> URL? {
    // WebKit holds one snapshot until the last chunk has been read.
    guard !savingRecording else { return nil }
    savingRecording = true
    defer {
      view.evaluateJavaScript("window.studio.endExport()", completionHandler: nil)
      savingRecording = false
    }
    let result = try await view.callAsyncJavaScript(
      "return await window.studio.exportRecording(compressed)", arguments: ["compressed": compressed], in: nil,
      contentWorld: .page)
    guard let info = result as? [String: Any], let name = info["name"] as? String,
      name.wholeMatch(of: /WPILIB_[0-9]{8}_[0-9]{6}\.wpilog(?:\.zst)?/) != nil, let size = info["size"] as? Int,
      size > 0
    else { throw URLError(.cannotParseResponse) }
    return try await LogFile.receive(
      name: name, size: size, view: view, command: "return await window.studio.recordingChunk(offset, length)",
      save: true)
  }

  private func report(_ error: Error) {
    self.error = (error as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String ?? error.localizedDescription
  }

  private func failed(_ error: Error) {
    relay?.close()
    startup = .idle
    ready = false
    guard busy || tree != nil else { return }
    busy = false
    transport.stop()
    restoring = false
    pendingTarget = nil
    for file in pending + sources.compactMap(\.file) { release(file) }
    pending.removeAll()
    sources = []
    tree = nil
    report(error)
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
    if action.navigationType == .linkActivated, action.sourceFrame.isMainFrame, action.targetFrame == nil,
      let url = action.request.url, let scheme = url.scheme?.lowercased(), scheme == "https" || scheme == "http"
    {
      await UIApplication.shared.open(url)
      return .cancel
    }
    return action.request.url?.absoluteString == "studio://localhost/embed/index.html"
      && action.targetFrame?.isMainFrame == true ? .allow : .cancel
  }
}

struct Canvas: UIViewRepresentable {
  let renderer: Renderer
  func makeUIView(context: Context) -> WKWebView { renderer.view }
  func updateUIView(_ view: WKWebView, context: Context) {}
}

extension LogFile {
  @MainActor static func receive(name: String, size: Int, view: WKWebView, command: String, save: Bool = false)
    async throws -> URL
  {
    let folder = temporaryFolder()
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    var keep = false
    defer { if !keep { try? FileManager.default.removeItem(at: folder) } }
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
    if !save {
      keep = true
      return file
    }
    return try await Task.detached(priority: .userInitiated) { try LogFile.importCopy(of: file) }.value
  }
}
