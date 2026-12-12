import SwiftUI
import WebKit

/// A separate page owns Cloud authentication and team documents. Rendering a widget replaces
/// the viewer's document, so it must never run in the same window as team sync.
@MainActor @Observable
final class Cloud: NSObject, WKNavigationDelegate {
  struct Log: Decodable, Identifiable {
    let id: String
    let name: String
    let size: Int64
  }

  struct Run: Decodable, Identifiable {
    let id: String
    let match: String?
    let event: String?
    let time: String?
    let kind: String
    let duration: Double?
    let logs: [Log]

    var title: String { match ?? time ?? logs.first?.name ?? "Run" }

    var symbol: String {
      switch kind {
      case "practice": "dumbbell"
      case "qualification": "flag"
      case "elimination": "trophy"
      default: "waveform.path.ecg"
      }
    }
  }

  struct Day: Decodable, Identifiable {
    let date: String
    let runs: [Run]
    var id: String { date }

    var events: String {
      Set(runs.compactMap(\.event)).sorted().joined(separator: ", ")
    }

    func matching(_ search: String) -> Day? {
      if search.isEmpty || date.localizedCaseInsensitiveContains(search) { return self }
      let hits = runs.filter { run in
        [run.match, run.event, run.time].contains { $0?.localizedCaseInsensitiveContains(search) == true }
          || run.logs.contains { $0.name.localizedCaseInsensitiveContains(search) }
      }
      return hits.isEmpty ? nil : Day(date: date, runs: hits)
    }
  }

  struct SharedDashboard: Decodable, Identifiable {
    let id: String
    let title: String
    let panels: [RenderedWidget]

    var dashboard: Dashboard {
      let items = panels.compactMap { widget -> Panel? in
        guard let bindings = widget.bindings, !bindings.isEmpty else { return nil }
        var panel = Panel(entries: bindings.map { Entry(name: $0.entry, widget: widget.type) }, widget: widget.type)
        panel.update(from: widget)
        return panel
      }
      return Dashboard(title: title, panels: items)
    }
  }

  struct Snapshot: Decodable {
    let signedIn: Bool
    let account: String?
    let team: String?
    let teamNumber: Int?
    let ready: Bool
    let dashboards: [SharedDashboard]
    let days: [Day]
    let hasOlder: Bool
  }

  private static let url = URL(string: "studio://localhost/embed/index.html?cloud")!
  private static let resumeKey = "resumeCloud"
  private(set) var state: Snapshot?
  private(set) var failed = false
  private(set) var downloading: String?
  private var loading = false

  private final class Messages: NSObject, WKScriptMessageHandler {
    weak var cloud: Cloud?

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
      guard message.frameInfo.isMainFrame, message.frameInfo.request.url == Cloud.url, let cloud else { return }
      do {
        let data = try JSONSerialization.data(withJSONObject: message.body)
        let next = try JSONDecoder().decode(Snapshot.self, from: data)
        cloud.state = next
        cloud.loading = false
        UserDefaults.standard.set(next.signedIn, forKey: Cloud.resumeKey)
      } catch { cloud.fail() }
    }
  }

  @ObservationIgnored lazy var view: WKWebView = {
    let config = WKWebViewConfiguration()
    config.setURLSchemeHandler(Resources(), forURLScheme: "studio")
    let messages = Messages()
    messages.cloud = self
    config.userContentController.add(messages, name: "cloudState")
    config.userContentController.addScriptMessageHandler(CloudSignIn(), contentWorld: .page, name: "cloudSignIn")
    config.preferences.inactiveSchedulingPolicy = .throttle
    let view = WKWebView(frame: .zero, configuration: config)
    view.navigationDelegate = self
    view.scrollView.contentInsetAdjustmentBehavior = .never
    view.scrollView.bounces = false
    view.scrollView.pinchGestureRecognizer?.isEnabled = false
    #if DEBUG
      view.isInspectable = true
    #endif
    return view
  }()

  func resume() {
    if UserDefaults.standard.bool(forKey: Self.resumeKey) { start() }
  }

  func start() {
    guard !loading, state == nil else { return }
    failed = false
    loading = true
    view.load(URLRequest(url: Self.url))
  }

  private func fail() {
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

  func loadOlder(search: String) async throws {
    _ = try await view.callAsyncJavaScript(
      "await window.studioCloud.older(search)", arguments: ["search": search], in: nil, contentWorld: .page)
  }

  func download(_ log: Log) async throws -> URL {
    guard downloading == nil,
      state?.days.contains(where: { day in day.runs.contains { run in run.logs.contains { $0.id == log.id } } })
        == true,
      !log.name.contains("/"), !log.name.contains("\\"), !log.name.contains("\0"),
      LogFile.supports(URL(filePath: log.name))
    else { throw URLError(.badURL) }
    downloading = log.id
    defer {
      downloading = nil
      view.evaluateJavaScript("window.studioCloud.endDownload()", completionHandler: nil)
    }
    let result = try await view.callAsyncJavaScript(
      "return await window.studioCloud.download(id)", arguments: ["id": log.id], in: nil, contentWorld: .page)
    guard let size = result as? Int, size > 0 else { throw URLError(.zeroByteResource) }
    return try await LogFile.receive(
      name: log.name, size: size, view: view, command: "return window.studioCloud.chunk(offset)")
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
