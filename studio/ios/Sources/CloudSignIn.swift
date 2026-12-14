import AuthenticationServices
import WebKit

/// The system sheet returns the encrypted result only to the page that started the sign-in.
@MainActor
final class CloudSignIn: NSObject, WKScriptMessageHandlerWithReply, ASWebAuthenticationPresentationContextProviding {
  private weak var window: UIWindow?
  private var session: ASWebAuthenticationSession?

  private func accepts(_ url: URL) -> Bool {
    guard url.scheme == "https", url.user == nil, url.password == nil, url.port == nil else { return false }
    switch (url.host, url.path) {
    case ("doglog.studio", "/desktop-sign-in"), ("accounts.google.com", "/o/oauth2/v2/auth"),
      ("appleid.apple.com", "/auth/authorize"):
      return true
    default:
      return false
    }
  }

  func userContentController(
    _ controller: WKUserContentController, didReceive message: WKScriptMessage,
    replyHandler: @escaping @MainActor (Any?, String?) -> Void
  ) {
    guard session == nil, message.frameInfo.isMainFrame,
      let source = message.frameInfo.request.url, source.scheme == "studio", source.host == "localhost",
      let window = message.webView?.window, let raw = message.body as? String,
      let url = URL(string: raw, encodingInvalidCharacters: false), accepts(url)
    else {
      replyHandler(nil, "Cannot open this sign-in request.")
      return
    }
    self.window = window
    let sheet = ASWebAuthenticationSession(url: url, callback: .customScheme("doglog")) { [weak self] callback, error in
      Task { @MainActor in
        self?.session = nil
        if let callback, callback.host == "sign-in" {
          replyHandler(callback.absoluteString, nil)
        } else if (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin {
          replyHandler(nil, nil)
        } else {
          replyHandler(nil, "Sign-in failed.")
        }
      }
    }
    sheet.presentationContextProvider = self
    session = sheet
    if !sheet.start() {
      session = nil
      replyHandler(nil, "Cannot start sign-in.")
    }
  }

  func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
    window ?? ASPresentationAnchor()
  }
}
