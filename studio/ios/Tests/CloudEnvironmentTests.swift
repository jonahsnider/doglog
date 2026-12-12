import Testing
import WebKit

@testable import Studio

@MainActor @Test func cloudWindowSupportsEncryptedSignInAndSync() async throws {
  let cloud = Cloud()
  cloud.start()
  for _ in 0..<150 {
    if cloud.state != nil || cloud.failed { break }
    try await Task.sleep(for: .milliseconds(100))
  }
  #expect(cloud.state != nil)
  let supported = try await cloud.view.evaluateJavaScript(
    "isSecureContext && !!crypto.subtle && !!navigator.locks && !!indexedDB")
  #expect(supported as? Bool == true)
}
