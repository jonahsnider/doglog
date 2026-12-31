import Foundation
import Network
import Testing
import WebKit

@testable import Studio

@MainActor
struct TransferTests {
  @Test(.timeLimit(.minutes(1))) func recordingExportsCannotInterruptEachOther() async throws {
    let renderer = Renderer()
    let view = renderer.view
    _ = try await view.evaluateJavaScript(
      """
      window.reading = Promise.withResolvers();
      window.resume = Promise.withResolvers();
      window.ends = 0;
      window.studio = {
        exportRecording(compressed) {
          if (compressed) throw new Error('Export failed');
          return {name: 'WPILIB_20261231_123456.wpilog', size: 3};
        },
        async recordingChunk() {
          reading.resolve();
          await resume.promise;
          return 'AQID';
        },
        endExport() { ends++; }
      };
      true
      """)
    let first = Task { try await renderer.saveRecording(compressed: false) }
    _ = try await view.callAsyncJavaScript(
      "await reading.promise", arguments: [:], in: nil, contentWorld: .page)
    let duplicate = try await renderer.saveRecording(compressed: true)
    _ = try await view.evaluateJavaScript("resume.resolve()")
    let saved = try await first.value
    let url = try #require(saved)
    defer { try? FileManager.default.removeItem(at: url) }
    #expect(duplicate == nil)
    #expect(try Data(contentsOf: url) == Data([1, 2, 3]))
    let ends = try await view.evaluateJavaScript("ends")
    #expect(ends as? Int == 1)
    await #expect(throws: (any Error).self) { try await renderer.saveRecording(compressed: true) }
    #expect(!renderer.savingRecording)
  }

  @Test(.timeLimit(.minutes(1)), arguments: [0, 512 * 1024 + 1])
  func storageServesBinaryResponsesOnce(size: Int) async throws {
    let parameters = NWParameters.tcp
    parameters.requiredInterfaceType = .loopback
    let listener = try NWListener(using: parameters)
    defer { listener.cancel() }
    let status = size == 0 ? 204 : 200
    listener.newConnectionHandler = { connection in
      connection.start(queue: .main)
      connection.receive(minimumIncompleteLength: 1, maximumLength: 4096) { _, _, _, _ in
        let headers = "HTTP/1.1 \(status) OK\r\nContent-Length: \(size)\r\nConnection: close\r\n\r\n"
        connection.send(content: Data(headers.utf8), completion: .idempotent)
        connection.send(
          content: Data(repeating: 255, count: size), completion: .contentProcessed { _ in connection.cancel() })
      }
    }
    listener.start(queue: .main)
    while listener.port == nil || listener.port == .any { try await Task.sleep(for: .milliseconds(20)) }
    let port = try #require(listener.port)
    let cloud = Cloud()
    cloud.start()
    while cloud.state == nil && !cloud.failed { try await Task.sleep(for: .milliseconds(50)) }
    try #require(!cloud.failed)
    let result = try await cloud.view.callAsyncJavaScript(
      """
      const {body, status} = await webkit.messageHandlers.storage.postMessage({
        action: 'http', id: crypto.randomUUID(), url: 'http://127.0.0.1:\(port.rawValue)/log',
        method: 'GET', headers: {}
      });
      if (status !== \(status) || body.size !== \(size) || !body.token) return false;
      const read = () => fetch('/storage/' + body.token, {cache: 'no-store'});
      const bytes = new Uint8Array(await (await read()).arrayBuffer());
      if (bytes.length !== body.size || !bytes.every(value => value === 255)) return false;
      try { return !(await read()).ok; } catch { return true; }
      """, arguments: [:], in: nil, contentWorld: .page)
    #expect(result as? Bool == true)
  }

  @Test(.timeLimit(.minutes(1))) func teamLogsOnlyPersistOnExplicitDownload() async throws {
    let view = WKWebView()
    let name = UUID().uuidString + ".wpilog"
    let destination = URL.documentsDirectory.appending(component: name)
    defer { try? FileManager.default.removeItem(at: destination) }
    let command = "return 'AQID'"
    let preview = try await LogFile.receive(name: name, size: 3, view: view, command: command)
    try #require(LogFile.isTemporary(preview))
    defer { try? FileManager.default.removeItem(at: preview.deletingLastPathComponent()) }
    #expect(try Data(contentsOf: preview) == Data([1, 2, 3]))
    #expect(!FileManager.default.fileExists(atPath: destination.path))
    let saved = try await LogFile.receive(name: name, size: 3, view: view, command: command, save: true)
    #expect(saved == destination)
    #expect(try Data(contentsOf: saved) == Data([1, 2, 3]))
  }

  @Test(.timeLimit(.minutes(1))) func uploadOnlyReadsChosenFilesDuringTheBatch() async throws {
    let folder = URL.temporaryDirectory.appending(component: UUID().uuidString)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: folder) }
    let file = folder.appending(component: "match.wpilog")
    var bytes = Data([1, 2, 3]) + Data(repeating: 0, count: 1024 * 1024)
    try bytes.write(to: file)
    let cloud = Cloud()
    cloud.start()
    while cloud.state == nil && !cloud.failed { try await Task.sleep(for: .milliseconds(50)) }
    try #require(!cloud.failed)
    _ = try await cloud.view.callAsyncJavaScript(
      """
      window.readLog = localPath => webkit.messageHandlers.storage.postMessage({
        action: 'range', id: crypto.randomUUID(), localPath, offset: 1, length: 2
      });
      window.attempts = [];
      window.studioCloud.uploadLogs = async ([log]) => {
        attempts.push(log);
        if (log.name !== 'match.wpilog' || log.size !== 1048579 || await readLog(log.localPath) !== 'AgM=') {
          throw new Error('Wrong file');
        }
        window.chosenPath = log.localPath;
        try { await readLog(log.localPath + '/other.wpilog'); } catch { return "Complete"; }
        throw new Error('Read a file outside the selection');
      };
      """, arguments: [:], in: nil, contentWorld: .page)
    #expect(try await cloud.storage.upload([file], view: cloud.view) == "Complete")
    let revoked = try await cloud.view.callAsyncJavaScript(
      "try { await readLog(chosenPath); return false; } catch { return true; }",
      arguments: [:], in: nil, contentWorld: .page)
    #expect(revoked as? Bool == true)

    #expect(try await cloud.storage.upload([file], view: cloud.view) == "Complete")
    bytes[bytes.count - 1] = 1
    try bytes.write(to: file)
    #expect(try await cloud.storage.upload([file], view: cloud.view) == "Complete")
    let result = try await cloud.view.callAsyncJavaScript(
      "return attempts.map(({localPath, fingerprint}) => ({localPath, fingerprint}))",
      arguments: [:], in: nil, contentWorld: .page)
    let attempts = try #require(result as? [[String: String]])
    try #require(attempts.count == 3)
    #expect(attempts[0]["fingerprint"] == "1f07ce47ec6f8776b9998abaa6edb28e8870ae6ec74789d13a7862993389399e")
    #expect(attempts[0]["localPath"] != attempts[1]["localPath"])
    #expect(attempts[0]["fingerprint"] == attempts[1]["fingerprint"])
    #expect(attempts[1]["fingerprint"] != attempts[2]["fingerprint"])
  }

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
