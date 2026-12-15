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
  @State private var sharedLink: String?
  @State private var pending: [URL] = []
  @State private var error: String?

  var body: some View {
    TabView(selection: $page) {
      Tab("Dashboards", systemImage: "rectangle.grid.2x2", value: .dashboards) {
        NavigationStack(path: $dashboardPath) {
          Dashboards(renderer: renderer, path: $dashboardPath) {
            welcome
          } sourceActions: {
            Button("Open log", systemImage: "folder") { importing = true }
            Button("Connect to robot", systemImage: "antenna.radiowaves.left.and.right") { connecting = true }
            Button("Try sample log", systemImage: "flag.checkered") { show(demo) }
          }
        }
      }
      Tab("Logs", systemImage: "folder", value: .logs) { logs }
      Tab("Settings", systemImage: "gearshape", value: .settings) {
        NavigationStack { PreferencesView() }
      }
    }
    .environment(cloud)
    .environment(renderer)
    .environment(renderer.values)
    .onChange(of: cloud.dashboardError) { _, message in
      if let message {
        error = message
        cloud.dashboardError = nil
      }
    }
    .onAppear {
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
      ConnectSheet(teamNumber: cloud.state?.teamNumber) { target in
        dashboardPath = []
        renderer.connect(target, options: preferences.options)
        page = .dashboards
      }
    }
    .onOpenURL(perform: open)
    .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
      guard let url = activity.webpageURL, url.scheme == "https", url.host == "doglog.studio" else { return }
      if let id = DashboardRow.linkID(url) {
        sharedLink = id
        page = .dashboards
      } else {
        // Other site links still belong in the browser.
        UIApplication.shared.open(url)
      }
    }
    .task(id: sharedLink) {
      guard let id = sharedLink else { return }
      defer { if !Task.isCancelled { sharedLink = nil } }
      for _ in 0..<150 {
        guard !Task.isCancelled else { return }
        if let state = cloud.state, DashboardRow.canOpen(id, in: state.dashboards, scope: state.shareScope) {
          dashboardPath = [id]
          return
        }
        try? await Task.sleep(for: .milliseconds(100))
      }
      if !Task.isCancelled { error = "Dashboard unavailable. Check your team account in Settings." }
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
          .padding(.bottom, 16)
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
            Button("Connect…", systemImage: "antenna.radiowaves.left.and.right") { connecting = true }
          }
          if !pending.isEmpty {
            HStack {
              ProgressView()
              Text("Importing log…")
            }
          } else {
            Button("Open log…", systemImage: "folder.badge.plus") { importing = true }
          }
        } footer: {
          if files.isEmpty { Text("Choose a WPILOG, WPILOGXZ, or HOOT file to keep a copy on this device.") }
        }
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

  private func open(_ source: URL) {
    guard LogFile.supports(source) else {
      error = "Choose a WPILOG, WPILOGXZ, or HOOT file."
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
  static let extensions = ["wpilog", "wpilogxz", "hoot"]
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
  let teamNumber: Int?
  let connect: (String) -> Void

  private var address: String? {
    let text = target.trimmingCharacters(in: .whitespacesAndNewlines)
    if text.wholeMatch(of: /[0-9]{1,5}/) != nil, let number = Int(text), number > 0 {
      guard number / 100 <= 255 else { return nil }
      return "10.\(number / 100).\(number % 100).2"
    }
    return IPv4Address(text) == nil ? nil : text
  }

  var body: some View {
    NavigationStack {
      Form {
        Section {
          TextField("Team number or IP address", text: $target)
            .keyboardType(.decimalPad)
            .focused($focused)
        } footer: {
          if let address {
            Text("Connect to \(address) on this network.")
          } else if !target.isEmpty {
            Text("Enter a team number or IPv4 address.")
          } else {
            Text("Join the same network as the robot.")
          }
        }
      }
      .navigationTitle("NetworkTables")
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
        target = lastTarget.isEmpty ? teamNumber.map(String.init) ?? "" : lastTarget
        focused = true
      }
    }
    .presentationDetents([.medium, .large])
  }
}
