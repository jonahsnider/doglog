import Network
import SwiftUI
import UniformTypeIdentifiers

@main
struct Studio: App {
  private var preferences = Preferences()
  var body: some Scene {
    WindowGroup {
      StudioWindow()
        .preferredColorScheme(preferences.colorScheme)
    }
  }
}

private struct StudioWindow: View {
  private enum Page { case dashboards, logs, settings }
  @State private var page = Page.dashboards
  private let demo = Bundle.main.url(forResource: "Elimination 2", withExtension: "wpilog", subdirectory: "Renderer")!
  @State private var cloud = Cloud()
  private let documents = URL.documentsDirectory
  @State private var files: [URL] = []
  @State private var renderer = Renderer()
  @State private var dashboardPath: [String] = []
  private var preferences = Preferences()
  @State private var connecting = false
  @State private var importing = false
  @State private var link: StudioLink?
  @State private var folder: Cloud.LinkedLogs?
  @State private var enteringURL = false
  @State private var logURL = ""
  @State private var pending: [URL] = []
  @State private var error: String?

  private func connect(_ target: String) {
    if let live = renderer.live, live.host == target {
      if live.status == "disconnected" { renderer.sourceAction(.reconnect, live) }
    } else {
      guard renderer.live == nil, !renderer.busy else {
        error = "Close the current session before connecting to another robot."
        return
      }
      if let robot = cloud.state?.robots?.first(where: { $0.host == target }) {
        UserDefaults.standard.set(robot.id, forKey: "lastRemoteRobot")
      }
      renderer.connect(target, options: preferences.options)
    }
    dashboardPath = []
    page = .dashboards
  }

  var body: some View {
    TabView(selection: $page) {
      Tab("Dashboards", systemImage: "rectangle.grid.2x2", value: .dashboards) {
        Dashboards(renderer: renderer, path: $dashboardPath) {
          welcome
        } sourceActions: {
          Button("Open log", systemImage: "folder") { importing = true }
          Button("Connect to robot", systemImage: "antenna.radiowaves.left.and.right") { connecting = true }
          Button("Try sample log", systemImage: "flag.checkered") { show(demo) }
        }
      }
      Tab("Logs", systemImage: "folder", value: .logs) { logs }
      Tab("Settings", systemImage: "gearshape", value: .settings) {
        NavigationStack { PreferencesView() }
      }
    }
    .modifier(DownloadMonitor(renderer: renderer, cloud: cloud))
    .environment(cloud)
    .modifier(UploadQueue(cloud: cloud, downloads: renderer.downloads))
    .environment(renderer)
    .environment(renderer.values)
    .onChange(of: cloud.dashboardError) { _, message in
      if let message {
        error = message
        cloud.dashboardError = nil
      }
    }
    .onAppear {
      renderer.relay = cloud.relay
      cloud.relay.attach(renderer.view)
      renderer.prepare(options: preferences.options)
      cloud.start()
    }
    .task(id: renderer.monitoredHost) { await renderer.monitorLive() }
    .task(id: cloud.state == nil ? nil : renderer.monitoredHost) { await cloud.followRobot(renderer.monitoredHost) }
    .onDisappear {
      renderer.transport.stop()
      cloud.transport.stop()
    }
    .sheet(isPresented: $connecting) {
      ConnectSheet(connect: connect).environment(cloud)
    }
    .onChange(of: cloud.relay.destination) { _, destination in
      guard let destination else { return }
      cloud.relay.destination = nil
      connecting = false
      connect(destination)
    }
    .onOpenURL(perform: open)
    .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
      if let url = activity.webpageURL { open(url) }
    }
    .task(id: link) {
      guard let link else { return }
      defer { if !Task.isCancelled { self.link = nil } }
      do { try await follow(link) } catch {
        guard !Task.isCancelled else { return }
        switch link {
        case .team: self.error = "Log unavailable. Check your team account and storage in Settings."
        case .dashboard: self.error = "Dashboard unavailable. Check your team account in Settings."
        case .remote:
          self.error =
            "Couldn’t download the log. Check the link points directly to a WPILOG, WPILOGXZ, HOOT, or REVLOG file."
        case .unsupported: self.error = "This link is invalid or unsupported."
        }
      }
    }
    .sheet(item: $folder) { selection in
      NavigationStack {
        List(selection.logs(in: cloud.state)) { log in
          Button(log.name) {
            folder = nil
            Task {
              do {
                show(try await cloud.download(log))
                refresh()
              } catch { self.error = "Couldn’t download the log." }
            }
          }
        }
        .navigationTitle(selection.folder?.split(separator: "/").last.map(String.init) ?? "Team logs")
        .toolbar { Button("Done") { folder = nil } }
      }
    }
    .onChange(of: renderer.recordingError) { _, message in
      if let message { error = "Live recording stopped. \(message)" }
    }
    .onChange(of: renderer.error) { _, message in
      guard let message else { return }
      dashboardPath = []
      error = message
      renderer.error = nil
    }
    .fileImporter(isPresented: $importing, allowedContentTypes: LogFile.types) { result in
      do { open(try result.get()) } catch { self.error = error.localizedDescription }
    }
    .alert("Studio error", isPresented: Binding(get: { error != nil }, set: { _ in error = nil })) {
      Button("OK") {}
    } message: {
      Text(error ?? "")
    }
  }

  private var welcome: some View {
    ScrollView {
      VStack(spacing: 16) {
        if let path = Bundle.main.path(forResource: "AppIcon-60x60@3x", ofType: "png"),
          let logo = UIImage(contentsOfFile: path)
        {
          Image(uiImage: logo).resizable().frame(width: 80, height: 80)
            .clipShape(RoundedRectangle(cornerRadius: 18)).accessibilityHidden(true)
        }
        Text("DogLog Studio").font(.largeTitle.bold()).accessibilityAddTraits(.isHeader)
        Text("Review a match log or connect to a robot for live data.")
          .font(.subheadline).foregroundStyle(.secondary).multilineTextAlignment(.center)
          .padding(.bottom, 8)
        Button {
          importing = true
        } label: {
          Label("Open log", systemImage: "folder").frame(maxWidth: .infinity)
        }
        .buttonStyle(.borderedProminent)
        Button {
          connecting = true
        } label: {
          Label("Connect to robot", systemImage: "antenna.radiowaves.left.and.right").frame(maxWidth: .infinity)
        }
        .buttonStyle(.bordered)
        Button("Try sample log") { show(demo) }
      }
      .controlSize(.large)
      .frame(maxWidth: 320)
      .padding(24)
    }
    .defaultScrollAnchor(.center, for: .alignment)
    .frame(maxWidth: .infinity)
    .disabled(!pending.isEmpty)
  }

  private var logs: some View {
    NavigationStack {
      List {
        Section {
          if let live = renderer.live {
            Button {
              dashboardPath = []
              page = .dashboards
            } label: {
              LabeledContent {
                Text(live.statusLabel)
              } label: {
                Label(live.title, systemImage: "antenna.radiowaves.left.and.right")
              }
            }
          } else {
            Button("Connect to robot…", systemImage: "antenna.radiowaves.left.and.right") { connecting = true }
          }
          if !pending.isEmpty || link != nil {
            HStack {
              ProgressView()
              Text(link == nil ? "Importing log…" : "Opening link…")
            }
          } else {
            Button("Open log…", systemImage: "folder.badge.plus") { importing = true }
            Button("Open from URL…", systemImage: "link") {
              logURL = ""
              enteringURL = true
            }
            .alert("Open log from URL", isPresented: $enteringURL) {
              TextField("Log URL", text: $logURL)
                .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
              Button("Cancel", role: .cancel) {}
              Button("Open") {
                if let url = StudioLink.logURL(logURL) { link = .remote(url) }
              }.disabled(StudioLink.logURL(logURL) == nil)
            } message: {
              Text("Enter the URL of a .wpilog, .wpilogxz, .hoot, or .revlog file.")
            }
          }
        } footer: {
          if files.isEmpty { Text("Choose a WPILOG, WPILOGXZ, HOOT, or REVLOG file to keep a copy on this device.") }
        }
        DownloadSection(downloads: renderer.downloads, open: show)
        TeamUploads()
        if cloud.state?.team != nil {
          Section {
            NavigationLink {
              CloudLogs { file in
                refresh()
                show(file)
              }
            } label: {
              Label("Team logs", systemImage: "icloud")
            }
          }
        }
        if !files.isEmpty {
          Section("On this device") {
            ForEach(files, id: \.self) { file in
              logButton(file) {
                Label(file.lastPathComponent, systemImage: "doc.text")
              }
              .contextMenu {
                ShareLink(item: file)
              }
              .swipeActions {
                Button("Delete", role: .destructive) {
                  do {
                    try FileManager.default.removeItem(at: file)
                    if let source = renderer.sources.first(where: { $0.file == file }) {
                      renderer.sourceAction(.close, source)
                    }
                    refresh()
                  } catch { self.error = error.localizedDescription }
                }
              }
            }
          }
        }
        Section("Sample log") {
          logButton(demo) {
            Label {
              VStack(alignment: .leading) {
                Text("Elimination 2")
                HStack {
                  Text("November 9, 2025")
                  Text("Full match")
                }
                .foregroundStyle(.secondary).font(.subheadline)
              }
            } icon: {
              Image(systemName: "flag.checkered")
            }
          }
        }
      }
      .disabled(!pending.isEmpty || renderer.busy)
      .navigationTitle("Logs")
      .onAppear(perform: refresh)
    }
  }

  private func logButton(_ file: URL, @ViewBuilder label: () -> some View) -> some View {
    let isOpen = renderer.sources.contains { $0.file == file }
    return Button {
      show(file)
    } label: {
      HStack {
        label()
        Spacer()
        if isOpen { Image(systemName: "checkmark").foregroundStyle(.tint) }
      }
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityAddTraits(isOpen ? .isSelected : [])
  }

  private func show(_ file: URL) {
    dashboardPath = []
    renderer.open(file, options: preferences.options)
    page = .dashboards
  }

  private func follow(_ link: StudioLink) async throws {
    switch link {
    case .unsupported: throw URLError(.unsupportedURL)
    case .remote(let url):
      let file = try await LogFile.download(url)
      try Task.checkCancellation()
      refresh()
      show(file)
    case .dashboard(let id):
      for _ in 0..<150 {
        if let state = cloud.state, DashboardRow.canOpen(id, in: state.dashboards, scope: state.shareScope) {
          dashboardPath = [id]
          page = .dashboards
          return
        }
        try await Task.sleep(for: .milliseconds(100))
      }
      throw URLError(.timedOut)
    case .team(let path):
      for _ in 0..<150 where cloud.state?.storageReady != true {
        try await Task.sleep(for: .milliseconds(100))
      }
      let target = try await cloud.linked(path)
      try Task.checkCancellation()
      let logs = target.logs(in: cloud.state)
      guard !logs.isEmpty else { throw URLError(.resourceUnavailable) }
      if target.folder != nil {
        folder = target
        return
      }
      for log in logs {
        let file = try await cloud.download(log)
        try Task.checkCancellation()
        refresh()
        show(file)
      }
    }
  }

  private func open(_ source: URL) {
    if !source.isFileURL {
      if let target = StudioLink(source) {
        folder = nil
        page = .logs
        link = target
      } else if source.scheme == "https", source.host == "doglog.studio" {
        UIApplication.shared.open(source)
      }
      return
    }
    guard LogFile.supports(source) else {
      error = "Choose a WPILOG, WPILOGXZ, HOOT, or REVLOG file."
      return
    }
    importing = false
    page = .logs
    dashboardPath = []
    // Files can deliver several URLs while the first copy is still running.
    pending.append(source)
    guard pending.count == 1 else { return }
    Task {
      while let next = pending.first {
        do {
          let destination = try await Task.detached(priority: .userInitiated) {
            try LogFile.importCopy(of: next)
          }.value
          refresh()
          renderer.open(destination, options: preferences.options)
          if pending.count == 1 { page = .dashboards }
        } catch { self.error = error.localizedDescription }
        pending.removeFirst()
      }
    }
  }

  private func refresh() {
    do {
      files = try FileManager.default.contentsOfDirectory(
        at: documents, includingPropertiesForKeys: nil, options: .skipsHiddenFiles
      )
      .filter(LogFile.supports)
      .sorted { $0.lastPathComponent > $1.lastPathComponent }
    } catch { self.error = error.localizedDescription }
  }
}

enum LogFile {
  static let extensions = ["wpilog", "wpilogxz", "hoot", "revlog"]
  static let types = extensions.compactMap { UTType(filenameExtension: $0) }

  static func supports(_ url: URL) -> Bool {
    url.isFileURL && !url.hasDirectoryPath && extensions.contains(url.pathExtension.lowercased())
  }

  static func importCopy(of source: URL, into directory: URL = .documentsDirectory) throws -> URL {
    let access = source.startAccessingSecurityScopedResource()
    defer { if access { source.stopAccessingSecurityScopedResource() } }
    var result: Result<URL, Error>?
    var error: NSError?
    NSFileCoordinator().coordinate(readingItemAt: source, options: [], error: &error) { file in
      result = Result {
        guard try file.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile == true else {
          throw CocoaError(.fileReadUnsupportedScheme)
        }
        var destination = directory.appending(component: source.lastPathComponent)
        if file.resolvingSymlinksInPath() == destination.resolvingSymlinksInPath() { return destination }
        let stem = source.deletingPathExtension().lastPathComponent
        var suffix = 2
        while true {
          do {
            try FileManager.default.copyItem(at: file, to: destination)
            return destination
          } catch CocoaError.fileWriteFileExists {
            destination = directory.appending(component: "\(stem) \(suffix).\(source.pathExtension)")
            suffix += 1
          }
        }
      }
    }
    guard let result else { throw error ?? CocoaError(.fileReadUnknown) }
    return try result.get()
  }
}

extension Entry {
  var symbol: Image { Self.symbol(for: widget) }

  static func symbol(for widget: String) -> Image {
    switch widget {
    case "": Image(systemName: "rectangle.dashed")
    case "controller": Image(systemName: "gamecontroller")
    case "tuning": Image(systemName: "slider.horizontal.3")
    case "notepad": Image(systemName: "note.text")
    case "camera": Image(systemName: "video")
    case "video": Image(systemName: "film")
    case "histogram": Image(systemName: "chart.bar")
    case "leds": Image(systemName: "paintpalette")
    case "graph": Image(systemName: "chart.xyaxis.line")
    case "field": Image(.competitionField)
    case "value": Image(systemName: "equal.square")
    case "console": Image(systemName: "terminal")
    case "swerve": Image(.swerveDrive)
    case "robot": Image(systemName: "cube")
    default: Image(systemName: "tablecells")
    }
  }
}

private struct ConnectSheet: View {
  @Environment(\.dismiss) private var dismiss
  @AppStorage("lastTarget") private var lastTarget = ""
  @State private var target = ""
  @FocusState private var focused: Bool
  @Environment(Cloud.self) private var cloud
  @AppStorage("lastRemoteRobot") private var lastRemoteRobot = ""
  let connect: (String) -> Void

  private var address: String? { RobotDownloads.address(target) }

  var body: some View {
    NavigationStack {
      Form {
        Section {
          TextField("Robot connection", text: $target, prompt: Text("581 or 10.5.81.2"))
            .keyboardType(.decimalPad)
            .focused($focused)
        } footer: {
          if let address {
            Text("Connect uses \(address)")
          } else if !target.isEmpty {
            Text("Enter a team number or an IP address")
          } else {
            Text("Team number or IP address of the robot")
          }
        }
        if let state = cloud.state, state.relaySupported {
          Section("Connect remotely") {
            if let robots = state.robots, !robots.isEmpty {
              ForEach(robots.sorted { $0.id == lastRemoteRobot && $1.id != lastRemoteRobot }) { robot in
                if robot.enabled {
                  Button {
                    dismiss()
                    connect(robot.host)
                  } label: {
                    LabeledContent(robot.name, value: robot.status)
                  }
                } else {
                  NavigationLink {
                    CloudPage()
                  } label: {
                    LabeledContent(robot.name, value: "Disabled (manage in Cloud)")
                  }
                }
              }
            } else {
              NavigationLink {
                CloudPage()
              } label: {
                if !state.signedIn {
                  Text("Sign in to Cloud")
                } else if state.team == nil {
                  Text("Create or join a team")
                } else if state.robots == nil {
                  Text("Check Cloud access")
                } else {
                  Text("Link a robot in Cloud")
                }
              }
            }
          }
        }
      }
      .navigationTitle("Connect to robot")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          Button("Connect") {
            guard let address else { return }
            lastTarget = target
            dismiss()
            connect(address)
          }.disabled(address == nil)
        }
      }
      .onAppear {
        target = lastTarget.isEmpty ? cloud.state?.teamNumber.map(String.init) ?? "" : lastTarget
        focused = cloud.state?.robots?.isEmpty != false
      }
    }
    .presentationDetents([.medium, .large])
  }
}
