import WebKit

/// Each native window pairs one Cloud page with its own widget renderer.
@MainActor @Observable
final class Relay: NSObject, WKScriptMessageHandler {
  struct Robot: Decodable, Identifiable {
    let id: String
    let name: String
    let host: String
    let enabled: Bool
    let available: Bool
    var status: String { !enabled ? "Disabled" : available ? "Available" : "Offline" }
  }

  struct Provider: Decodable {
    let name: String
    let relayed: Bool?
    let bytesPerSecond: Double?
    let rttMs: Double?
    let delayMs: Double?
    let degraded: Bool?
  }

  var destination: String?
  private(set) var provider: Provider?
  private(set) var error: String?
  private weak var cloud: WKWebView?
  private weak var renderer: WKWebView?
  private var request: [String: Any]?

  func attach(_ view: WKWebView) {
    guard renderer !== view else { return }
    renderer = view
    view.configuration.userContentController.add(self, name: "relay")
  }

  func ready(_ view: WKWebView) {
    guard cloud !== view else { return }
    cloud = view
    if request != nil { update() }
  }

  func unavailable() {
    cloud = nil
    provider = nil
    if let client = request?["client"] { forward(client, NSNull()) }
  }

  func close() {
    request = nil
    provider = nil
    error = nil
    update()
  }

  private func update() {
    cloud?.callAsyncJavaScript(
      "window.studioCloud.remote(request)", arguments: ["request": request ?? NSNull() as Any], in: nil,
      in: .page, completionHandler: nil)
  }

  private func forward(_ client: Any, _ events: Any) {
    renderer?.callAsyncJavaScript(
      "window.studio.remoteEvents(client, events)", arguments: ["client": client, "events": events], in: nil,
      in: .page, completionHandler: nil)
  }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    guard message.frameInfo.isMainFrame, let body = message.body as? [String: Any] else { return }
    if message.webView === renderer,
      message.frameInfo.request.url?.absoluteString == "studio://localhost/embed/index.html"
    {
      if let host = body["host"] as? String, host.hasPrefix("relay:") {
        request = body
        update()
      } else {
        close()
      }
    } else if message.webView === cloud, message.frameInfo.request.url == Cloud.url {
      if let host = body["connect"] as? String, host.hasPrefix("relay:") {
        destination = host
      } else if let client = body["client"] as? Int, let events = body["events"] as? String,
        client == request?["client"] as? Int
      {
        forward(client, events)
      } else if request != nil, let value = body["provider"] {
        error = body["error"] as? String
        provider = (try? JSONSerialization.data(withJSONObject: value, options: .fragmentsAllowed)).flatMap {
          try? JSONDecoder().decode(Provider.self, from: $0)
        }
      }
    }
  }
}
