import Testing
import WebKit

@testable import Studio

@MainActor @Test(.timeLimit(.minutes(1))) func cloudWindowSupportsEncryptedSignInAndSync() async throws {
  let cloud = Cloud()
  // Match the Cloud screen so WebKit doesn't throttle an offscreen page.
  let windows = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }
  let window = try #require(windows.first)
  cloud.view.frame = window.bounds
  window.addSubview(cloud.view)
  defer { cloud.view.removeFromSuperview() }

  cloud.start()
  while cloud.state == nil && !cloud.failed {
    try await Task.sleep(for: .milliseconds(100))
  }
  try #require(!cloud.failed)
  let supported = try await cloud.view.evaluateJavaScript(
    "isSecureContext && !!crypto.subtle && !!navigator.locks && !!indexedDB")
  #expect(supported as? Bool == true)
}
