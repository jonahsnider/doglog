import Foundation
import Network
import Testing
import WebKit

@testable import Studio

@MainActor
struct TransferTests {
  @Test func onlyReadsLogsInsideTheSyncFolder() throws {
    let folder = URL.temporaryDirectory.appending(component: UUID().uuidString)
    let sync = folder.appending(component: "sync")
    try FileManager.default.createDirectory(at: sync, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: folder) }
    let original = folder.appending(component: "private.wpilog")
    try Data([0]).write(to: original)
    try Data([1]).write(to: sync.appending(component: "match.wpilog"))
    try FileManager.default.createSymbolicLink(
      at: sync.appending(component: "link.wpilog"), withDestinationURL: original)
    #expect(try TeamStorage.localLog("match.wpilog", folder: sync).lastPathComponent == "match.wpilog")
    #expect(throws: URLError.self) { try TeamStorage.localLog("../private.wpilog", folder: sync) }
    #expect(throws: URLError.self) { try TeamStorage.localLog("link.wpilog", folder: sync) }
  }

  @Test(.timeLimit(.minutes(1))) func cameraStreamsBeforeTheConnectionCloses() async throws {
    let parameters = NWParameters.tcp
    parameters.requiredInterfaceType = .loopback
    let listener = try NWListener(using: parameters)
    defer { listener.cancel() }
    let jpeg = try #require(UIImage(named: "AppIcon-60x60@3x.png")?.jpegData(compressionQuality: 0.9))
    listener.newConnectionHandler = { connection in
      connection.start(queue: .main)
      connection.receive(minimumIncompleteLength: 1, maximumLength: 4096) { _, _, _, _ in
        let frame = "--robot\r\nContent-Type: image/jpeg\r\nContent-Length: \(jpeg.count)\r\n\r\n"
        let headers = "HTTP/1.1 200 OK\r\nContent-Type: multipart/x-mixed-replace; boundary=robot\r\n\r\n"
        var data = Data(headers.utf8)
        for _ in 0..<10 {
          data.append(Data(frame.utf8))
          data.append(jpeg)
          data.append(Data("\r\n".utf8))
        }
        connection.send(
          content: data,
          completion: .contentProcessed { _ in
            connection.receive(minimumIncompleteLength: 1, maximumLength: 4096) { _, _, _, _ in connection.cancel() }
          })
      }
    }
    listener.start(queue: .main)
    while listener.port == nil || listener.port == .any { try await Task.sleep(for: .milliseconds(20)) }
    let port = try #require(listener.port)
    let renderer = Renderer()
    renderer.prepare(options: [:])
    while !renderer.ready && renderer.error == nil { try await Task.sleep(for: .milliseconds(50)) }
    let response = try await renderer.view.callAsyncJavaScript(
      """
      const url = 'http://127.0.0.1:\(port.rawValue)/stream';
      const camera = window.webkit.messageHandlers.camera;
      const id = crypto.randomUUID();
      try {
        return await camera.postMessage({id,url});
      } finally {
        await camera.postMessage({id,action:'close'});
      }
      """, arguments: [:], in: nil, contentWorld: .page)
    let encoded = try #require(response as? String)
    #expect(Data(base64Encoded: encoded) == jpeg)
  }
}
