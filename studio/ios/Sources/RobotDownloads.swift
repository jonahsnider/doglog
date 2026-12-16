import Network
import SwiftUI
import WebKit

@MainActor @Observable
final class RobotDownloads: NSObject, WKScriptMessageHandler {
  struct Log: Codable, Equatable {
    let name: String
    let label: String
    let dir: String
    let size: UInt64
    let date: Double
    var state: String
    let path: String?
    let offset: UInt64?
    var url: URL { RobotDownloads.folder.appending(path: dir).appending(component: name) }
  }
  nonisolated static let folder = URL.documentsDirectory.resolvingSymlinksInPath().appending(
    path: "DogLog/Logs", directoryHint: .isDirectory)
  private(set) var logs: [Log] = []
  private var paused = false
  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    guard message.frameInfo.isMainFrame, let enabled = message.body as? Bool else { return }
    paused = enabled
    if enabled { robot_cancel() }
  }

  var uploaded: [String: UInt64]?
  var status = "Downloads are paused"
  var details: String?
  var progress: Double?
  var current: String?
  var remaining: String?
  var check = 0
  private var worker: Task<Void, Never>?

  static func address(_ target: String) -> String? {
    let text = target.trimmingCharacters(in: .whitespacesAndNewlines)
    if text.wholeMatch(of: /[0-9]{1,5}/) != nil, let number = Int(text), number > 0 {
      guard number / 100 <= 255 else { return nil }
      return "10.\(number / 100).\(number % 100).2"
    }
    return IPv4Address(text) == nil ? nil : text
  }

  struct Options: Equatable {
    let active: Bool
    let host: String?
    let days: Int
    let official: Bool
    let limit: Int
    let protect: Bool
    let check: Int
  }

  private struct Failure: LocalizedError, Decodable {
    let error: String
    var errorDescription: String? { error }
  }

  private struct Local: Codable {
    let dir: String
    let name: String
    let size: UInt64
  }
  private struct Plan: Decodable {
    let logs: [Log]
    let deletions: [Local]
    let waiting: Bool
  }

  nonisolated private static func result(_ pointer: UnsafeMutablePointer<CChar>) throws -> Data {
    defer { studio_free(pointer) }
    let data = Data(String(cString: pointer).utf8)
    if let failure = try? JSONDecoder().decode(Failure.self, from: data) { throw failure }
    return data
  }

  nonisolated static func destination(_ dir: String, _ name: String) throws -> URL {
    guard !name.contains("/"), LogFile.supports(URL(filePath: name)),
      dir.split(separator: "/", omittingEmptySubsequences: false).allSatisfy({ !$0.isEmpty && $0 != "." && $0 != ".." })
    else { throw CocoaError(.fileWriteInvalidFileName) }
    let file = folder.appending(path: dir).appending(component: name)
    guard file.resolvingSymlinksInPath().path == file.path else { throw CocoaError(.fileWriteNoPermission) }
    return file
  }

  nonisolated private static func localFiles() throws -> Data {
    let fm = FileManager.default
    try fm.createDirectory(at: folder, withIntermediateDirectories: true)
    let keys: Set<URLResourceKey> = [.isRegularFileKey, .fileSizeKey, .isSymbolicLinkKey]
    var files: [Local] = []
    if let entries = fm.enumerator(at: folder, includingPropertiesForKeys: Array(keys), options: .skipsHiddenFiles) {
      for case let url as URL in entries {
        let values = try url.resourceValues(forKeys: keys)
        guard values.isRegularFile == true, values.isSymbolicLink != true, LogFile.supports(url) else { continue }
        let dir = url.deletingLastPathComponent().pathComponents.dropFirst(folder.pathComponents.count).joined(
          separator: "/")
        guard !dir.isEmpty else { continue }
        files.append(Local(dir: dir, name: url.lastPathComponent, size: UInt64(values.fileSize ?? 0)))
      }
    }
    return try JSONEncoder().encode(files)
  }

  // Wait for a cancelled copy to flush before another plan inspects the destination.
  func update(_ options: Options, renderer: Renderer) {
    let previous = worker
    previous?.cancel()
    robot_cancel()
    worker = Task {
      await previous?.value
      guard !Task.isCancelled else { return }
      details = nil
      status = "Downloads are paused"
      let view = renderer.view
      guard renderer.ready else { return }
      do {
        _ = try await view.callAsyncJavaScript(
          "await window.studio.robotDownloads.watch(host)",
          arguments: ["host": options.active ? options.host ?? "" : ""], in: nil, contentWorld: .page)
        guard !Task.isCancelled, UserDefaults.standard.bool(forKey: "downloadsStarted") else { return }
        if logs.isEmpty {
          logs = try await plan(Data("[]".utf8), options, view, preview: true).logs
        }
        guard options.active, let host = options.host else { return }
        status = "Looking for the robot"
        try await Task.sleep(for: .seconds(1))
        while !Task.isCancelled {
          if paused {
            status = "Waiting for the robot to be disabled"
            try await Task.sleep(for: .milliseconds(250))
            continue
          }
          do {
            let remote = try await Task.detached { try Self.result(robot_list(host)) }.value
            try Task.checkCancellation()
            let plan = try await plan(remote, options, view)
            try Task.checkCancellation()
            details = nil
            logs = plan.logs
            for file in plan.deletions {
              try FileManager.default.removeItem(at: Self.destination(file.dir, file.name))
            }
            try await copyLogs()
            status = plan.waiting ? "Waiting for uploads to free up space" : "Up to date"
          } catch let failure as Failure {
            details = failure.error
            status = renderer.monitoredHost == host ? "Can’t read logs" : "Waiting for the robot"
          }
          await Task.detached { robot_disconnect() }.value
          for _ in 0..<40 {
            if paused { break }
            try await Task.sleep(for: .milliseconds(250))
          }
        }
      } catch {
        await Task.detached { robot_disconnect() }.value
        if !Task.isCancelled {
          status = "Couldn’t download logs"
          details = error.localizedDescription
        }
      }
    }
  }

  private func plan(_ remote: Data, _ options: Options, _ view: WKWebView, preview: Bool = false) async throws -> Plan {
    let local = try await Task.detached { try Self.localFiles() }.value
    let args: [String: Any] = [
      "remote": try JSONSerialization.jsonObject(with: remote),
      "local": try JSONSerialization.jsonObject(with: local),
      "days": options.days, "official": options.official,
      "limit": preview ? 0 : options.limit * 1_000_000_000,
      "uploaded": options.protect ? (uploaded ?? [:]) as Any : NSNull(),
    ]
    let result = try await view.callAsyncJavaScript(
      "return window.studio.robotDownloads.plan(remote,local,days,official,limit,uploaded)", arguments: args, in: nil,
      contentWorld: .page)
    guard let result, JSONSerialization.isValidJSONObject(result) else { throw CocoaError(.coderReadCorrupt) }
    return try JSONDecoder().decode(Plan.self, from: JSONSerialization.data(withJSONObject: result))
  }

  private func copyLogs() async throws {
    let total = logs.reduce(UInt64.zero) { $0 + ($1.state == "queued" ? $1.size - ($1.offset ?? 0) : 0) }
    var saved: UInt64 = 0
    let start = Date()
    defer {
      current = nil
      remaining = nil
      progress = nil
    }
    for index in logs.indices {
      let log = logs[index]
      guard let path = log.path, let offset = log.offset else { continue }
      try Task.checkCancellation()
      if paused { return }
      let destination = try Self.destination(log.dir, log.name)
      try FileManager.default.createDirectory(
        at: destination.deletingLastPathComponent(), withIntermediateDirectories: true)
      robot_reset()
      current = log.name
      status = "Downloading \(log.label)"
      let before = saved
      let progressTask = Task {
        while !Task.isCancelled {
          let copied = before + robot_progress()
          progress = min(1, Double(copied) / Double(total))
          let elapsed = Date().timeIntervalSince(start)
          if elapsed > 2 && copied > 0 && copied < total {
            let seconds = elapsed * Double(total - copied) / Double(copied)
            let minutes = Int((seconds / 60).rounded())
            remaining =
              seconds < 60
              ? "less than a minute left" : minutes == 1 ? "about 1 minute left" : "about \(minutes) minutes left"
          }
          try await Task.sleep(for: .milliseconds(250))
        }
      }
      defer { progressTask.cancel() }
      let bytes = try await Task.detached {
        let data = try Self.result(robot_download(path, destination.path, offset))
        return try JSONDecoder().decode(UInt64.self, from: data)
      }.value
      saved += bytes
      if offset + bytes >= log.size { logs[index].state = "synced" }
    }
  }
}

struct DownloadMonitor: ViewModifier {
  let renderer: Renderer
  let cloud: Cloud
  @Environment(\.scenePhase) private var phase
  @AppStorage("lastTarget") private var target = ""
  @AppStorage("downloadLogs") private var enabled = false
  @AppStorage("downloadDays") private var days = 14
  @AppStorage("downloadMatches") private var matches = false
  @AppStorage("downloadLimit") private var limit = 0
  @AppStorage("protectLogs") private var protect = true

  func body(content: Content) -> some View {
    let options = RobotDownloads.Options(
      active: enabled && phase == .active && renderer.ready, host: RobotDownloads.address(target), days: days,
      official: matches, limit: limit,
      protect: protect && (cloud.state?.ready != true && cloud.state?.signedIn != false || cloud.state?.stored != nil),
      check: renderer.downloads.check)
    content.onChange(of: options, initial: true) { _, value in renderer.downloads.update(value, renderer: renderer) }
      .onChange(of: renderer.ready) { _, ready in
        if ready && !enabled { renderer.downloads.update(options, renderer: renderer) }
      }
  }
}

struct DownloadSection: View {
  let downloads: RobotDownloads
  let open: (URL) -> Void
  @Environment(Cloud.self) private var cloud
  @Environment(\.openURL) private var openURL
  @AppStorage("lastTarget") private var target = ""
  @AppStorage("downloadLogs") private var enabled = false
  @AppStorage("downloadsStarted") private var started = false
  @AppStorage("downloadDays") private var days = 14
  @AppStorage("downloadMatches") private var matches = false
  @AppStorage("downloadLimit") private var limit = 0
  @AppStorage("protectLogs") private var protect = true
  @State private var settings = false
  @State private var editing = ""
  @State private var info = false
  @State private var folderError = false

  var body: some View {
    Section {
      HStack {
        VStack(alignment: .leading) {
          Text(started ? downloads.status : "Download logs from your robot")
          if let remaining = downloads.remaining { Text(remaining).font(.caption).foregroundStyle(.secondary) }
          if let progress = downloads.progress { ProgressView(value: progress) }
        }
        Spacer()
        if downloads.details != nil {
          Button("Robot connection details", systemImage: "info.circle") { info = true }.labelStyle(.iconOnly)
        }
        if started {
          Button(
            enabled ? "Pause downloads" : "Resume downloads", systemImage: enabled ? "pause.fill" : "play.fill",
            action: toggleDownloads
          )
          .labelStyle(.iconOnly).buttonStyle(.bordered)
        }
      }
      .buttonStyle(.borderless)
      .alert("Robot connection details", isPresented: $info) {
        Button("OK") {}
      } message: {
        Text(downloads.details ?? "")
      }
      if !started {
        Button("Start downloading", systemImage: "play.fill", action: toggleDownloads)
      }
      if enabled {
        Button("Check for new logs", systemImage: "arrow.clockwise") { downloads.check += 1 }.disabled(
          downloads.current != nil)
      }
      Button("Download settings", systemImage: "slider.horizontal.3") { settings = true }
      if started {
        Button("Show in Files", systemImage: "folder") {
          var url = URLComponents(url: RobotDownloads.folder, resolvingAgainstBaseURL: false)
          url?.scheme = "shareddocuments"
          if let folder = url?.url { openURL(folder) { success in folderError = !success } }
        }.alert("Couldn’t open Files", isPresented: $folderError) {
          Button("OK") {}
        } message: {
          Text("Open DogLog/Logs in the app’s folder in Files.")
        }
      }
    }.sheet(isPresented: $settings) { panel }
    if !downloads.logs.isEmpty { runs }
  }

  private func toggleDownloads() {
    if !enabled && RobotDownloads.address(target) == nil {
      settings = true
    } else {
      started = true
      enabled.toggle()
    }
  }

  private var panel: some View {
    NavigationStack {
      Form {
        Section {
          TextField("Robot connection", text: $editing, prompt: Text("581 or 10.5.81.2")).keyboardType(.decimalPad)
        } footer: {
          Text("Team number or IP address of the robot")
        }
        Stepper(value: $days, in: 1...365) { LabeledContent("Days of logs", value: days.formatted()) }
        Toggle("Only official matches", isOn: $matches)
        Section {
          Stepper(value: $limit, in: 0...100) {
            LabeledContent("Storage limit", value: limit == 0 ? "None" : "\(limit) GB")
          }
          if limit > 0 && cloud.state?.stored != nil { Toggle("Only delete uploaded logs", isOn: $protect) }
        } footer: {
          Text(
            "With a storage limit, Studio permanently deletes the oldest logs in DogLog/Logs to stay under the limit. Files on the robot are kept."
          )
        }
      }
      .onAppear { editing = target.isEmpty ? cloud.state?.teamNumber.map(String.init) ?? "" : target }
      .navigationTitle("Download settings").navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .confirmationAction) {
          Button(started ? "Done" : "Start downloading") {
            target = editing
            if !started {
              started = true
              enabled = true
            }
            settings = false
          }.disabled(RobotDownloads.address(editing) == nil)
        }
      }
    }.presentationDetents([.medium, .large])
  }

  private var runs: some View {
    let byFolder = Dictionary(grouping: downloads.logs, by: \.dir)
    let ordered = byFolder.keys.sorted { (byFolder[$0]?.first?.date ?? 0) > (byFolder[$1]?.first?.date ?? 0) }
    return Section("Downloaded runs") {
      ForEach(ordered, id: \.self) { dir in
        let logs = byFolder[dir] ?? []
        let ready = logs.allSatisfy { $0.state == "synced" }
        let active = logs.contains { $0.name == downloads.current }
        Button {
          for log in logs { open(log.url) }
        } label: {
          Label(
            dir,
            systemImage: ready
              ? "checkmark.square.fill"
              : active ? "arrow.down.square" : logs.contains { $0.state == "over-limit" } ? "square.slash" : "square")
        }.disabled(!ready)
      }
    }
  }
}
