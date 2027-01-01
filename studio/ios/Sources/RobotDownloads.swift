import BackgroundTasks
import CryptoKit
import SwiftUI
import WebKit

@MainActor @Observable
final class RobotDownloads: NSObject, WKScriptMessageHandler {
  struct Log: Decodable, Identifiable, Equatable {
    let name: String
    let label: String
    let dir: String
    let run: String
    let size: UInt64
    let path: String
    var id: String { path }
  }

  struct Run: Identifiable {
    let id: String
    let dir: String
    let logs: [Log]
    static func group(_ logs: [Log]) -> [Run] {
      let groups = Dictionary(grouping: logs, by: \.run)
      var seen = Set<String>()
      return logs.compactMap { log in
        guard seen.insert(log.run).inserted else { return nil }
        return Run(id: log.run, dir: log.dir, logs: groups[log.run]!)
      }
    }
  }

  nonisolated static let folder = URL.documentsDirectory.resolvingSymlinksInPath().appending(
    path: "DogLog/Logs", directoryHint: .isDirectory)
  private(set) var logs: [Log] = []
  struct RobotState {
    var paused = false
    var lastUpdate: ContinuousClock.Instant?

    func stale(at now: ContinuousClock.Instant = .now) -> Bool {
      guard let lastUpdate else { return true }
      return now - lastUpdate >= .seconds(3)
    }
  }

  private var robot = RobotState()
  private var interrupted = false

  private func interrupt() {
    interrupted = true
    robot_cancel()
  }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    guard message.frameInfo.isMainFrame, let enabled = message.body as? Bool else { return }
    robot.lastUpdate = .now
    robot.paused = enabled
    if enabled { interrupt() }
  }

  private(set) var completed = 0
  private(set) var host: String?
  private(set) var saved = Set<String>()
  private(set) var partial = Set<String>()
  var selection = Set<String>()
  private(set) var status: String?
  private(set) var progress: Double?
  private var worker: Task<Void, Never>?
  var busy: Bool { worker != nil }
  private let background = DownloadBackground.shared

  nonisolated static func address(_ target: String) -> String? {
    let text = target.trimmingCharacters(in: .whitespacesAndNewlines)
    if text.wholeMatch(of: /[0-9]{1,5}/) != nil, let number = Int(text), (1...25_599).contains(number) {
      return "10.\(number / 100).\(number % 100).2"
    }
    // IPv4Address also accepts shorthand, like a lone number.
    let bytes = text.split(separator: ".", omittingEmptySubsequences: false)
    return bytes.count == 4 && bytes.allSatisfy { byte in UInt8(byte).map(String.init) == String(byte) } ? text : nil
  }

  private struct Failure: LocalizedError, Decodable {
    let error: String
    var errorDescription: String? { error }
  }

  struct Plan: Decodable {
    let logs: [Log]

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

  struct Transfer {
    let destination: URL
    let staging: URL
    let size: UInt64

    init(_ log: Log, host: String) throws {
      destination = try RobotDownloads.destination(log.dir, log.name)
      let key = SHA256.hash(data: Data(log.path.utf8)).map { String(format: "%02x", $0) }.joined()
      staging = URL.applicationSupportDirectory.appending(path: "Robot downloads").appending(component: host)
        .appending(component: key)
      size = log.size
    }

    var saved: Bool {
      guard let count = try? destination.resourceValues(forKeys: [.fileSizeKey]).fileSize else { return false }
      return UInt64(count) >= size
    }

    var offset: UInt64 {
      let attributes = try? FileManager.default.attributesOfItem(atPath: staging.path)
      return (attributes?[.size] as? NSNumber)?.uint64Value ?? 0
    }

    func finish() throws {
      guard offset >= size else { throw CocoaError(.fileReadCorruptFile) }
      let fm = FileManager.default
      try fm.createDirectory(at: destination.deletingLastPathComponent(), withIntermediateDirectories: true)
      if fm.fileExists(atPath: destination.path) {
        guard !saved else { throw CocoaError(.fileWriteFileExists) }
        _ = try fm.replaceItemAt(destination, withItemAt: staging)
      } else {
        try fm.moveItem(at: staging, to: destination)
      }
    }
  }

  func cancel() {
    worker?.cancel()
    robot_cancel()
  }

  func start(host: String, view: WKWebView, download: Bool) {
    guard !busy else { return }
    if self.host != host {
      saved = []
      partial = []
      logs = []
      selection = []
      self.host = host
    }
    let requested = download ? selection : []
    if download {
      progress = 0
      background.begin { [weak self] in self?.cancel() }
    }
    status = "Looking for logs…"
    worker = Task {
      let preferences = view.configuration.preferences
      let policy = preferences.inactiveSchedulingPolicy
      preferences.inactiveSchedulingPolicy = .none
      var success = false
      do {
        robot = RobotState()
        _ = try await view.callAsyncJavaScript(
          "await window.studio.robotDownloads.watch(host)", arguments: ["host": host], in: nil, contentWorld: .page)
        // Give the initial NetworkTables subscription time to deliver the control word.
        try await Task.sleep(for: .seconds(1))
        try await waitUntilDisabled()
        let remote = try await Task.detached { try Self.result(robot_list(host)) }.value
        try Task.checkCancellation()
        let result = try await view.callAsyncJavaScript(
          "return window.studio.robotDownloads.plan(remote)",
          arguments: ["remote": try JSONSerialization.jsonObject(with: remote)], in: nil, contentWorld: .page)
        guard let result else { throw CocoaError(.coderReadCorrupt) }
        let plan = try JSONDecoder().decode(Plan.self, from: JSONSerialization.data(withJSONObject: result))
        try Task.checkCancellation()
        logs = plan.logs
        saved = []
        partial = []
        for log in logs {
          let transfer = try Transfer(log, host: host)
          if transfer.saved { saved.insert(log.id) } else if transfer.offset > 0 { partial.insert(log.id) }
        }
        selection.formIntersection(logs.map(\.id))
        selection.subtract(saved)
        if download {
          try await copyLogs(host: host)
          success = requested.isSubset(of: saved)
          status = success ? "Saved to Files" : "Some selected logs are no longer on the robot."
        } else {
          status = logs.isEmpty ? "No logs on this robot" : nil
        }
      } catch {
        status = Task.isCancelled ? (download ? "Download canceled" : nil) : error.localizedDescription
      }
      await Task.detached { robot_disconnect() }.value
      if download { background.end(success: success) }
      // A suspended WebView may not run the teardown until the app returns to the foreground.
      view.evaluateJavaScript("void window.studio.robotDownloads.watch('')", completionHandler: nil)
      preferences.inactiveSchedulingPolicy = policy
      progress = nil
      worker = nil
    }
  }

  private func waitUntilDisabled() async throws {
    try Task.checkCancellation()
    while robot.paused || robot.stale() {
      status = robot.stale() ? "Waiting for robot status" : "Waiting for the robot to be disabled"
      try await Task.sleep(for: .milliseconds(250))
    }
  }

  private func copyLogs(host: String) async throws {
    let queue = logs.filter { selection.contains($0.id) }
    let total = queue.reduce(0.0) { $0 + Double($1.size) }
    var done = 0.0
    for log in queue {
      let transfer = try Transfer(log, host: host)
      try FileManager.default.createDirectory(
        at: transfer.staging.deletingLastPathComponent(), withIntermediateDirectories: true)
      defer { if transfer.offset > 0 { partial.insert(log.id) } }
      repeat {
        try await waitUntilDisabled()
        if transfer.offset > log.size {
          // The robot replaced or truncated this file since the previous attempt.
          try FileHandle(forWritingTo: transfer.staging).truncate(atOffset: 0)
        }
        let offset = transfer.offset
        if offset == log.size && offset > 0 { break }
        interrupted = false
        robot_reset()
        status = "Downloading \(log.label)"
        let before = done + Double(offset)
        let timer = Task {
          while !Task.isCancelled {
            if robot.stale() {
              interrupt()
              return
            }
            let fraction = min(1, (before + Double(robot_progress())) / max(total, 1))
            progress = fraction
            background.update(fraction)
            try await Task.sleep(for: .milliseconds(250))
          }
        }
        defer { timer.cancel() }
        _ = try await Task.detached {
          try Self.result(robot_download(log.path, transfer.staging.path, offset))
        }.value
        try Task.checkCancellation()
      } while interrupted
      try transfer.finish()
      done += Double(log.size)
      saved.insert(log.id)
      partial.remove(log.id)
      selection.remove(log.id)
      completed += 1
    }
  }
}

@MainActor
private final class DownloadBackground {
  static let shared = DownloadBackground()
  private let identifier = Bundle.main.bundleIdentifier! + ".robot.download"
  private var registered = false
  private var task: BGTask?
  private var assertion = UIBackgroundTaskIdentifier.invalid
  private var cancel: (() -> Void)?

  func begin(cancel: @escaping () -> Void) {
    self.cancel = cancel
    if #available(iOS 26, *) {
      let scheduler = BGTaskScheduler.shared
      if !registered {
        registered = scheduler.register(forTaskWithIdentifier: identifier, using: .main) { [weak self] task in
          MainActor.assumeIsolated {
            guard let self, self.cancel != nil else {
              task.setTaskCompleted(success: false)
              return
            }
            self.task = task
            task.expirationHandler = { [weak self] in
              Task { @MainActor in self?.expire() }
            }
          }
        }
      }
      if registered {
        let request = BGContinuedProcessingTaskRequest(
          identifier: identifier, title: "Downloading robot logs", subtitle: "Saving to Files")
        request.strategy = .fail
        if (try? scheduler.submit(request)) != nil { return }
      }
    }
    assertion = UIApplication.shared.beginBackgroundTask(withName: "Downloading logs") { [weak self] in
      self?.expire()
    }
  }

  private func expire() {
    cancel?()
    end(success: false)
  }

  func update(_ fraction: Double) {
    if #available(iOS 26, *), let task = task as? BGContinuedProcessingTask {
      task.progress.totalUnitCount = 1000
      task.progress.completedUnitCount = Int64(fraction * 1000)
    }
  }

  func end(success: Bool) {
    cancel = nil
    if success { update(1) }
    task?.setTaskCompleted(success: success)
    task = nil
    if assertion != .invalid {
      UIApplication.shared.endBackgroundTask(assertion)
      assertion = .invalid
    }
  }
}

struct DownloadLogs: View {
  let renderer: Renderer
  private var downloads: RobotDownloads { renderer.downloads }
  @Environment(Cloud.self) private var cloud
  @Environment(\.openURL) private var openURL
  @AppStorage("lastTarget") private var target = ""
  @State private var editing = ""
  @State private var files = false
  @State private var folderError = false
  @FocusState private var focused: Bool

  var body: some View {
    let entered = RobotTarget(editing, team: cloud.state?.teamNumber)
    let host = entered.host
    let listed = host == downloads.host && !downloads.logs.isEmpty
    List {
      Section {
        TextField("Team number or IPv4 address", text: $editing, prompt: Text(entered.placeholder))
          .keyboardType(.decimalPad).focused($focused).disabled(downloads.busy)
        if downloads.busy {
          if let progress = downloads.progress { ProgressView(value: progress) } else { ProgressView() }
          Button("Cancel", role: .cancel) { downloads.cancel() }
        } else {
          Button(listed ? "Refresh logs" : "Find logs", systemImage: listed ? "arrow.clockwise" : "magnifyingglass") {
            guard let host else { return }
            focused = false
            target = entered.saved
            downloads.start(host: host, view: renderer.view, download: false)
          }.disabled(host == nil || !renderer.ready)
        }
      } header: {
        Text("Robot")
      } footer: {
        if !entered.valid {
          Text(entered.description)
        } else if host == downloads.host, let status = downloads.status {
          Text(status)
        }
      }
      if listed {
        Section {
          Picker("Group by", selection: $files) {
            Text("Runs").tag(false)
            Text("Files").tag(true)
          }.pickerStyle(.segmented)
          if files {
            ForEach(downloads.logs) { log in row(log.name, logs: [log]) }
          } else {
            ForEach(RobotDownloads.Run.group(downloads.logs)) { run in
              row(run.dir, logs: run.logs)
            }
          }
        }
      }
    }
    .navigationTitle("Download logs")
    .navigationBarTitleDisplayMode(.inline)
    .scrollDismissesKeyboard(.immediately)
    .onAppear {
      editing = target
      if downloads.busy, let host = downloads.host,
        RobotTarget(editing, team: cloud.state?.teamNumber).host != host
      {
        editing = host
      }
    }
    .safeAreaInset(edge: .bottom) {
      if listed && !downloads.selection.isEmpty && !downloads.busy {
        let resume = !downloads.selection.isDisjoint(with: downloads.partial)
        Button(resume ? "Resume download" : "Download", systemImage: "arrow.down.circle") {
          guard let host else { return }
          focused = false
          downloads.start(host: host, view: renderer.view, download: true)
        }
        .disabled(!renderer.ready)
        .buttonStyle(.borderedProminent).controlSize(.large)
        .padding(.bottom)
      }
    }
    .toolbar {
      if FileManager.default.fileExists(atPath: RobotDownloads.folder.path) {
        Button("Show in Files", systemImage: "folder") {
          var url = URLComponents(url: RobotDownloads.folder, resolvingAgainstBaseURL: false)
          url?.scheme = "shareddocuments"
          if let folder = url?.url { openURL(folder) { success in folderError = !success } }
        }
      }
    }
    .alert("Couldn’t open Files", isPresented: $folderError) {
      Button("OK") {}
    } message: {
      Text("Open DogLog/Logs in the app’s folder in Files.")
    }
  }

  private func row(_ title: String, logs: [RobotDownloads.Log]) -> some View {
    let ids = Set(logs.map(\.id)).subtracting(downloads.saved)
    let selected = ids.isSubset(of: downloads.selection)
    let mixed = !ids.isDisjoint(with: downloads.selection)
    let size = Int64(clamping: logs.reduce(UInt64.zero) { $0 + $1.size })
    return Button {
      if selected { downloads.selection.subtract(ids) } else { downloads.selection.formUnion(ids) }
    } label: {
      HStack {
        Image(
          systemName: ids.isEmpty
            ? "checkmark.circle" : selected ? "checkmark.circle.fill" : mixed ? "minus.circle.fill" : "circle"
        )
        .accessibilityHidden(true)
        VStack(alignment: .leading) {
          Text(title).foregroundStyle(.primary)
          HStack {
            Text(size, format: .byteCount(style: .file))
            if ids.isEmpty {
              Text("Saved")
            } else if !ids.isDisjoint(with: downloads.partial) {
              Text("Partial download")
            }
          }.font(.caption).foregroundStyle(.secondary)
        }
      }.frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
    }
    .accessibilityAddTraits(selected && !ids.isEmpty ? .isSelected : [])
    .disabled(ids.isEmpty || downloads.busy)
  }
}
