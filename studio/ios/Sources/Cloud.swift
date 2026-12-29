import Sentry
import SwiftUI
import WebKit

/// A separate page owns Cloud authentication and team documents. Rendering a widget replaces
/// the viewer's document, so it must never run in the same window as team sync.
@MainActor @Observable
final class Cloud: NSObject, WKNavigationDelegate {
  struct Log: Decodable, Identifiable, Equatable {
    let id: String
    let name: String
    let size: Int64
    let path: String?
    let localPath: String?
  }

  struct Run: Decodable, Identifiable, Equatable {
    let id: String
    let date: String?
    let section: String
    let match: String?
    let event: String?
    let time: String?
    let matchCode: String?
    let shortDate: String
    let files: String
    let length: String?
    let logs: [Log]
    // Only team runs have these
    var kind: String?
    var link: URL?
    var defaultLogs: [String]?

    var title: String { matchCode ?? time ?? logs.first?.name ?? "Run" }
    var logsToOpen: [Log] { defaultLogs.map { ids in logs.filter { ids.contains($0.id) } } ?? logs }
  }

  struct Day: Decodable, Identifiable, Equatable {
    let date: String
    let runs: [Run]
    var id: String { date }

    var events: String {
      Set(runs.compactMap(\.event)).sorted().joined(separator: ", ")
    }

    func matching(_ search: String, event: String? = nil, kind: String? = nil) -> Day? {
      let runs = runs.filter { (event == nil || $0.event == event) && (kind == nil || $0.kind == kind) }
      if runs.isEmpty { return nil }
      if search.isEmpty || date.localizedCaseInsensitiveContains(search) { return Day(date: date, runs: runs) }
      let hits = runs.filter { run in
        [
          run.match, run.event, run.time, run.date,
          [run.matchCode, run.event].compactMap { $0 }.joined(separator: " "),
        ].contains { $0?.localizedCaseInsensitiveContains(search) == true }
          || run.logs.contains { $0.name.localizedCaseInsensitiveContains(search) }
      }
      return hits.isEmpty ? nil : Day(date: date, runs: hits)
    }
  }

  struct RunKind: Decodable, Identifiable {
    let value: String
    let label: String
    var id: String { value }
  }

  /// Logs from an opened run that aren't open, shown below the run's last open log.
  struct MoreLogs: Decodable {
    let source: String
    let run: String
    let title: String
    let detail: String
    let logs: [Log]
  }

  struct UnitChoice: Decodable {
    let key: String
    let label: String
    let automatic: String
    let values: [String]
  }

  /// A robot project the team keeps in Cloud.
  struct RobotProject: Decodable, Identifiable {
    let id: String
    let name: String
    let robots: [String]
  }

  struct CrashIdentity: Decodable, Equatable {
    let userId: String
    let teamId: String?
  }

  struct Snapshot: Decodable {
    let crashIdentity: CrashIdentity?
    let units: [String: String]
    let unitChoices: [UnitChoice]
    let unitsReadOnly: Bool
    let sharingName: String
    let signedIn: Bool
    let relaySupported: Bool
    let robots: [Relay.Robot]?
    let robotProjects: [RobotProject]
    let cloudRobots: String?
    let account: String?
    let team: String?
    let teamNumber: Int?
    let ready: Bool
    let shareScope: String?
    var dashboards: [DashboardRow]
    let dashboardPreview: String
    let widgets: [WidgetChoice]
    let reopen: Bool
    let storageReady: Bool
    let upload: UploadState?
    let today: String
    let runKinds: [RunKind]
    let days: [Day]
    let hasOlder: Bool
  }

  static let url = URL(string: "studio://localhost/embed/index.html?cloud")!
  var dashboardError: String?
  private var previewFocus: [String: String] = [:]
  private(set) var dashboardPreview: [DashboardRow] = {
    guard let data = UserDefaults.standard.data(forKey: "dashboardPreview") else { return [] }
    return (try? JSONDecoder().decode([DashboardRow].self, from: data)) ?? []
  }()
  private(set) var state: Snapshot? {
    didSet {
      if let preview = state?.dashboardPreview, preview != oldValue?.dashboardPreview {
        let data = Data(preview.utf8)
        UserDefaults.standard.set(data, forKey: "dashboardPreview")
        dashboardPreview = []
      }
      let identity = state?.crashIdentity
      guard oldValue == nil || identity != oldValue?.crashIdentity else { return }
      SentrySDK.configureScope { scope in
        scope.setUser(identity.map { User(userId: $0.userId) })
        if let team = identity?.teamId {
          scope.setTag(value: team, key: "cloud.team_id")
        } else {
          scope.removeTag(key: "cloud.team_id")
        }
      }
    }
  }
  private(set) var failed = false
  private(set) var downloading: String?
  private var loading = false
  @ObservationIgnored private(set) var openedLogs: [URL: Log] = [:]

  private final class Messages: NSObject, WKScriptMessageHandler {
    weak var cloud: Cloud?

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
      guard message.frameInfo.isMainFrame, message.frameInfo.request.url == Cloud.url, let cloud else { return }
      do {
        let data = try JSONSerialization.data(withJSONObject: message.body)
        var next = try JSONDecoder().decode(Snapshot.self, from: data)
        for row in cloud.dashboardPreview {
          guard let pane = cloud.previewFocus[row.id],
            let i = next.dashboards.firstIndex(where: { $0.id == row.id && $0.scope == row.scope }),
            next.dashboards[i].panes?.contains(where: { $0.id == pane }) == true
          else { continue }
          next.dashboards[i].focus = pane
          cloud.change("focus", next.dashboards[i], pane: pane)
        }
        cloud.previewFocus.removeAll()
        cloud.state = next
        cloud.relay.ready(cloud.view)
        cloud.loading = false
        cloud.importDashboards()
      } catch { cloud.fail() }
    }
  }

  let storage = TeamStorage(resources: Resources())
  var recentRuns: [Run]?
  private(set) var moreLogs: [MoreLogs] = []
  var uploading = false
  var uploadMessage: String?
  let relay = Relay()
  let transport = NTTransport()
  @ObservationIgnored lazy var view: WKWebView = {
    let config = WKWebViewConfiguration()
    #if DEBUG
      config.applicationNameForUserAgent = "StudioDev"
    #endif
    let resources = storage.resources
    config.setURLSchemeHandler(resources, forURLScheme: "studio")
    let messages = Messages()
    messages.cloud = self
    config.userContentController.add(messages, name: "cloudState")
    config.userContentController.add(relay, name: "relay")
    config.userContentController.addScriptMessageHandler(CloudSignIn(), contentWorld: .page, name: "cloudSignIn")
    config.userContentController.addScriptMessageHandler(
      storage, contentWorld: .page, name: "storage")
    config.preferences.inactiveSchedulingPolicy = .throttle
    let view = WKWebView(frame: .zero, configuration: config)
    config.userContentController.add(transport, name: "ntSocket")
    transport.view = view
    view.navigationDelegate = self
    view.scrollView.contentInsetAdjustmentBehavior = .never
    view.scrollView.bounces = false
    view.scrollView.pinchGestureRecognizer?.isEnabled = false
    #if DEBUG
      view.isInspectable = true
    #endif
    return view
  }()

  private var attemptedImport = false
  private func importDashboards() {
    guard !attemptedImport, let data = UserDefaults.standard.data(forKey: "dashboards") else { return }
    attemptedImport = true
    Task {
      do {
        let saved = try JSONDecoder().decode([LegacyDashboard].self, from: data)
        let items: [[String: Any]] = saved.map {
          ["id": $0.id.uuidString, "title": $0.title, "panels": $0.panels.map(\.layout)]
        }
        _ = try await view.callAsyncJavaScript(
          "window.studioCloud.importNativeDashboards(items)", arguments: ["items": items], in: nil, contentWorld: .page)
      } catch { report(error) }
    }
  }

  func report(_ error: Error) {
    dashboardError =
      (error as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String ?? error.localizedDescription
  }

  func focus(_ row: DashboardRow, pane: String) {
    if state != nil {
      change("focus", row, pane: pane)
    } else if let i = dashboardPreview.firstIndex(where: { $0.id == row.id && $0.scope == row.scope }) {
      previewFocus[row.id] = pane
      dashboardPreview[i].focus = pane
    }
  }

  func change(
    _ action: String, _ row: DashboardRow? = nil, pane: String = "", value: String = "", entries: [String] = [],
    extra: [String: Any] = [:], open: ((String) -> Void)? = nil, completion: ((Bool) -> Void)? = nil
  ) {
    var input: [String: Any] = [
      "action": action, "id": row?.id ?? "", "pane": pane, "value": value, "entries": entries,
    ]
    input["scope"] = row?.scope
    input.merge(extra) { _, new in new }
    Task {
      do {
        let result = try await view.callAsyncJavaScript(
          "return window.studioCloud.change(input)", arguments: ["input": input], in: nil, contentWorld: .page)
        if let id = result as? String { open?(id) }
        completion?(true)
      } catch {
        completion?(false)
        report(error)
      }
    }
  }

  func setUnit(_ key: String, value: String) {
    Task {
      do {
        _ = try await view.callAsyncJavaScript(
          "await window.studioCloud.setUnit(key, value)", arguments: ["key": key, "value": value], in: nil,
          contentWorld: .page)
      } catch { report(error) }
    }
  }

  func setSharingName(_ name: String) {
    Task {
      do {
        _ = try await view.callAsyncJavaScript(
          "window.studioCloud.setSharingName(name)", arguments: ["name": name], in: nil, contentWorld: .page)
      } catch { report(error) }
    }
  }

  func followRobot(_ host: String?) async {
    guard state != nil else { return }
    do {
      _ = try await view.callAsyncJavaScript(
        "await window.studioCloud.robot(host)", arguments: ["host": host ?? ""], in: nil, contentWorld: .page)
    } catch { report(error) }
  }
  func start() {
    guard !loading, state == nil else { return }
    failed = false
    loading = true
    view.load(URLRequest(url: Self.url))
  }

  private func fail() {
    relay.unavailable()
    state = nil
    loading = false
    failed = true
  }

  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
    action.targetFrame?.isMainFrame == true && action.request.url == Self.url ? .allow : .cancel
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { fail() }
  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { fail() }
  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
    fail()
  }

  struct LinkedLogs: Decodable, Hashable {
    let ids: [String]
    let folder: String?

    func logs(in state: Snapshot?) -> [Log] {
      let available = (state?.days ?? []).flatMap(\.runs).flatMap(\.logs)
      let byID = Dictionary(available.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
      return ids.compactMap { byID[$0] }
    }
  }

  func openCloudLink(_ url: URL) async throws {
    _ = try await view.callAsyncJavaScript(
      "await window.studioCloud.openCloudLink(url)", arguments: ["url": url.absoluteString], in: nil,
      contentWorld: .page)
  }

  func linked(_ path: String) async throws -> LinkedLogs {
    let result = try await view.callAsyncJavaScript(
      "return await window.studioCloud.linked(path)", arguments: ["path": path], in: nil, contentWorld: .page)
    guard let result else { throw URLError(.resourceUnavailable) }
    return try JSONDecoder().decode(LinkedLogs.self, from: JSONSerialization.data(withJSONObject: result))
  }

  /// Remembers which team log an opened file came from, since two runs can have logs with the same name.
  func opened(_ file: URL, from log: Log) { openedLogs[file] = log }

  func refreshMoreLogs(_ sources: [LogSource]) async {
    let more = await moreLogs(for: sources)
    if !Task.isCancelled { moreLogs = more }
  }

  private func moreLogs(for sources: [LogSource]) async -> [MoreLogs] {
    let logs = sources.compactMap { source -> [String: String]? in
      guard let file = source.file else { return nil }
      var log = ["id": source.id, "fileName": file.lastPathComponent]
      log["fileId"] = openedLogs[file]?.id
      return log
    }
    guard state?.storageReady == true, !logs.isEmpty else { return [] }
    do {
      let result = try await view.callAsyncJavaScript(
        "return window.studioCloud.moreLogs(sources)", arguments: ["sources": logs], in: nil, contentWorld: .page)
      guard let result else { return [] }
      return try JSONDecoder().decode([MoreLogs].self, from: JSONSerialization.data(withJSONObject: result))
    } catch {
      return []
    }
  }

  func loadOlder(search: String) async throws {
    _ = try await view.callAsyncJavaScript(
      "await window.studioCloud.older(search)", arguments: ["search": search], in: nil, contentWorld: .page)
  }

  func download(_ log: Log, save: Bool = false) async throws -> URL {
    guard downloading == nil,
      state?.days.contains(where: { day in day.runs.contains { run in run.logs.contains { $0.id == log.id } } })
        == true,
      !log.name.contains("/"), !log.name.contains("\\"), !log.name.contains("\0"),
      LogFile.supports(URL(filePath: log.name))
    else { throw URLError(.badURL) }
    let background = TeamTransferBackground("Downloading team log")
    defer { background.end() }
    downloading = log.id
    defer {
      downloading = nil
      view.evaluateJavaScript("window.studioCloud.endDownload()", completionHandler: nil)
    }
    let result = try await view.callAsyncJavaScript(
      "return await window.studioCloud.download(id)", arguments: ["id": log.id], in: nil, contentWorld: .page)
    guard let size = result as? Int, size > 0 else { throw URLError(.zeroByteResource) }
    let file = try await LogFile.receive(
      name: log.name, size: size, view: view, command: "return window.studioCloud.chunk(offset)", save: save)
    opened(file, from: log)
    return file
  }
}

struct CloudPage: View {
  @Environment(Cloud.self) private var cloud

  var body: some View {
    Group {
      if cloud.failed {
        ContentUnavailableView {
          Label("Cloud unavailable", systemImage: "icloud.slash")
        } actions: {
          Button("Try again") { cloud.start() }
        }
      } else {
        CloudContent(view: cloud.view)
          .opacity(cloud.state == nil ? 0 : 1)
          .overlay { if cloud.state == nil { ProgressView("Opening Cloud…") } }
      }
    }
    .navigationTitle("DogLog Cloud")
    .navigationBarTitleDisplayMode(.inline)
    .onAppear { cloud.start() }
  }

  private struct CloudContent: UIViewRepresentable {
    let view: WKWebView
    func makeUIView(context: Context) -> WKWebView { view }
    func updateUIView(_ view: WKWebView, context: Context) {}
  }
}
