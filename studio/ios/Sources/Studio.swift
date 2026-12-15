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
  @State private var page = Page.logs
  private let demo = Bundle.main.url(forResource: "Elimination 14", withExtension: "wpilog", subdirectory: "Renderer")!
  @State private var cloud = Cloud()
  @State private var library = DashboardLibrary()
  private let documents = URL.documentsDirectory
  @State private var files: [URL] = []
  @State private var renderer = Renderer()
  @State private var dashboardPath: [Dashboard] = []
  private var preferences = Preferences()
  @State private var connecting = false
  @State private var importing = false
  @State private var pending: [URL] = []
  @State private var error: String?

  var body: some View {
    TabView(selection: $page) {
      Tab("Dashboards", systemImage: "rectangle.grid.2x2", value: .dashboards) {
        NavigationStack(path: $dashboardPath) {
          if !renderer.sources.isEmpty || renderer.busy {
            Dashboards(renderer: renderer, library: library)
          } else {
            ContentUnavailableView {
              Label("No log open", systemImage: "rectangle.grid.2x2")
            } description: {
              Text("Open a log or connect to a robot to view dashboards and browse entries.")
            } actions: {
              Button("Go to Logs") { page = .logs }.buttonStyle(.borderedProminent)
              Button("Try sample log") { show(demo) }
            }
            .navigationTitle("Dashboards")
          }
        }
      }
      Tab("Logs", systemImage: "folder", value: .logs) { logs }
      Tab("Settings", systemImage: "gearshape", value: .settings) {
        NavigationStack { PreferencesView() }
      }
    }
    .environment(cloud)
    .onAppear {
      renderer.prepare(options: preferences.options)
      cloud.resume()
    }
    .task(id: renderer.monitoredHost) { await renderer.monitorLive() }
    .onDisappear { renderer.transport.stop() }
    .sheet(isPresented: $connecting) {
      ConnectSheet(teamNumber: cloud.state?.teamNumber) { target in
        dashboardPath = []
        renderer.connect(target, options: preferences.options)
        page = .dashboards
      }
    }
    .onOpenURL(perform: open)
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
                Text("Elimination 14")
                Text("July 27, 2025 · Match excerpt").foregroundStyle(.secondary).font(.subheadline)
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
    case "histogram": Image(systemName: "chart.bar")
    case "leds": Image(systemName: "paintpalette")
    case "graph": Image(systemName: "chart.xyaxis.line")
    case "field": Image(.competitionField)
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
