import Testing
import WebKit

@testable import Studio

@MainActor @Test(.timeLimit(.minutes(1))) func cloudWindowSupportsEncryptedSignInAndSync() async throws {
  let cloud = Cloud()
  cloud.start()
  // Cold simulator startup varies widely, so let the test deadline bound the wait.
  while cloud.state == nil && !cloud.failed {
    try await Task.sleep(for: .milliseconds(100))
  }
  try #require(!cloud.failed)
  let supported = try await cloud.view.evaluateJavaScript(
    "isSecureContext && !!crypto.subtle && !!navigator.locks && !!indexedDB")
  #expect(supported as? Bool == true)
}
