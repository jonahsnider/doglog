import GameController
import Network
import Sentry
import SwiftUI
import UniformTypeIdentifiers

private final class StudioDelegate: UIResponder, UIApplicationDelegate, ObservableObject {
  var logPicker: (window: Namespace.ID, presented: Binding<Bool>)?

  func clearLogPicker(for window: Namespace.ID) {
    if logPicker?.window == window { logPicker = nil }
  }

  @objc private func openLogFile() { logPicker?.presented.wrappedValue = true }

  override func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
    if action == #selector(openLogFile) { return logPicker != nil }
    return super.canPerformAction(action, withSender: sender)
  }

  override func buildMenu(with builder: UIMenuBuilder) {
    super.buildMenu(with: builder)
    guard builder.system == .main else { return }
    // SwiftUI drops duplicate shortcuts before the menu reaches the app delegate.
    builder.replaceChildren(ofMenu: .open) { _ in
      [UIKeyCommand(title: "Open log", action: #selector(self.openLogFile), input: "o", modifierFlags: .command)]
    }
  }
}

@main
struct Studio: App {
  @UIApplicationDelegateAdaptor(StudioDelegate.self) private var delegate
  private var preferences = Preferences()

  init() {
    #if !DEBUG
      SentrySDK.start { options in
        options.dsn = "https://cc0e3a691d3ee00a449b2ee4ea3d55f3@o141130.ingest.us.sentry.io/4512455446495232"
        options.environment = "production"
        options.enableSwizzling = false
        options.enableAutoBreadcrumbTracking = false
        options.enableCaptureFailedRequests = false
        options.beforeSend = { event in
          event.request = nil
          event.breadcrumbs = nil
          for exception in event.exceptions ?? [] {
            exception.value = ""
            exception.mechanism?.data = nil
          }
          return event
        }
      }
      SentrySDK.configureScope { $0.setTag(value: "ios", key: "platform") }
    #endif
  }

  var body: some Scene {
    WindowGroup {
      StudioWindow()
        .preferredColorScheme(preferences.colorScheme)
    }.commands { StudioCommands() }
  }
}

extension FocusedValues {
  @Entry fileprivate var studioCommands: [CommandPalette.Item]?
}

private struct StudioCommands: Commands {
  @FocusedValue(\.studioCommands) private var items

  private func buttons(_ group: CommandPalette.Group) -> some View {
    ForEach((items ?? []).filter { $0.group == group }) { item in
      Button(item.title, systemImage: item.icon, action: item.run).keyboardShortcut(item.shortcut)
    }
  }

  var body: some Commands {
    CommandGroup(after: .newItem) {
      buttons(.file)
      if items?.contains(where: { $0.group == .recent }) == true {
        Menu("Open recent", systemImage: "clock") { buttons(.recent) }
      }
    }
    CommandGroup(after: .toolbar) { buttons(.palette) }
    CommandMenu("Dashboard") { buttons(.dashboard) }
    CommandMenu("Go") {
      buttons(.page)
      Divider()
      buttons(.switchDashboard)
    }
    CommandGroup(replacing: .appSettings) { buttons(.settings) }
  }
}

enum StudioPage { case dashboards, logs, cloud, settings }

struct RecentActions {
  var pending: Set<String> = []
  var reopen: @MainActor (RecentLog) -> Void = { _ in }
  /// Open logs from the run with this ID.
  var open: @MainActor (String, [Cloud.Log]) -> Void = { _, _ in }
}

extension EnvironmentValues {
  @Entry var recentActions = RecentActions()
  @Entry var studioPage: Binding<StudioPage> = .constant(.dashboards)
}

private struct StudioWindow: View {
  @Namespace private var window
  @EnvironmentObject private var delegate: StudioDelegate
  @Environment(\.appearsActive) private var active
  @State private var showingCommands = false
  @State private var pendingCommand: CommandPalette.Item?
  @State private var wide = false
  @State private var dashboardSharesRow = false
  @State private var compactColumn = NavigationSplitViewColumn.sidebar
  @State private var page = StudioPage.dashboards
  @State private var cloud = Cloud()
  private let documents = URL.documentsDirectory
  @State private var files: [URL] = []
  @State private var renderer = Renderer()
  @State private var keyboardConnected = GCKeyboard.coalesced != nil
  private var showShortcuts: Bool { keyboardConnected && UIDevice.current.userInterfaceIdiom == .pad }
  @State private var dashboard: String?
  private var preferences = Preferences()
  @State private var connecting = false
  @State private var importing = false
  @State private var link: StudioLink?
  @State private var folder: String?
  @State private var enteringURL = false
  @State private var pending = Set<String>()
  @State private var runs: [(id: String, logs: [Cloud.Log])] = []
  @State private var locate: RecentLog?
  @State private var replacing: RecentLog?
  @State private var error: String?
  @State private var formula: Formula?
  @State private var closing: DashboardRow?
  @State private var grouping: DashboardRow?
  @State private var browsingEntries = false
  @State private var savedRecording: URL?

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
      renderer.connect(target, options: preferences.options(cloud))
    }
    compactColumn = .detail
    page = .dashboards
  }

  private var tabs: some View {
    TabView(selection: $page) {
      Tab("Dashboards", systemImage: "rectangle.grid.2x2", value: .dashboards) {
        Dashboards(
          renderer: renderer, selection: $dashboard, compactColumn: $compactColumn, showingCommands: $showingCommands,
          wide: wide, sharingToolbar: $dashboardSharesRow, browsingEntries: $browsingEntries,
          openLog: { importing = true }, connect: { connecting = true }
        ) { primary in
          if primary {
            Button("Open log", systemImage: "folder") {
              importing = true
            }
          }
          if !renderer.recent.items.isEmpty {
            Menu("Open recent", systemImage: "clock") {
              ForEach(renderer.recent.items.prefix(5)) { log in
                Button(log.name) { reopen(log) }.disabled(pending.contains(log.id))
              }
            }
          }
          if primary && renderer.live == nil {
            Button("Connect to robot", systemImage: "antenna.radiowaves.left.and.right") {
              connecting = true
            }
          }
          openURLButton
        }
      }
      Tab("Logs", systemImage: "folder", value: .logs) {
        NavigationStack {
          logs.navigationDestination(item: $folder) { selection in
            CloudLogs(folder: selection, open: show)
          }
        }
      }
      Tab("Cloud", systemImage: "icloud", value: .cloud) {
        NavigationStack { CloudPage() }
      }
      Tab("Settings", systemImage: "gearshape", value: .settings) {
        NavigationStack { PreferencesView() }
      }
    }
    .tabViewStyle(.tabBarOnly)
    .focusedSceneValue(\.studioCommands, menuCommands)
    .onChange(
      of: active && !renderer.busy && !showingCommands && !importing && !connecting && !enteringURL, initial: true
    ) { _, available in
      if available {
        delegate.logPicker = (window, $importing)
      } else {
        delegate.clearLogPicker(for: window)
      }
    }
    // A small gap below the safe area makes iPadOS give the tabs the same top margin as the toolbar buttons.
    .padding(.top, page == .dashboards && dashboardSharesRow ? 1 : 0)
    .sheet(
      isPresented: $showingCommands,
      onDismiss: {
        let command = pendingCommand
        pendingCommand = nil
        command?.run()
      }
    ) {
      CommandPalette(
        items: commands
          + (recentCommands.isEmpty
            ? [] : [.init(group: .file, title: "Open recent", icon: "clock", items: recentCommands)]),
        recent: recentCommands, showShortcuts: showShortcuts, widgetItems: widgetCommands, selection: $pendingCommand)
    }
    .sheet(item: $formula) { formula in
      if let row = openDashboard { FormulaEditor(dashboard: row, initial: formula) }
    }
    .modifier(CloseConfirmation(closing: $closing))
    .modifier(NewFolderPrompt(dashboard: $grouping))
    .onReceive(NotificationCenter.default.publisher(for: .GCKeyboardDidConnect)) { _ in
      keyboardConnected = true
    }
    .onReceive(NotificationCenter.default.publisher(for: .GCKeyboardDidDisconnect)) { _ in
      keyboardConnected = false
    }
    .onReceive(NotificationCenter.default.publisher(for: UIApplication.didBecomeActiveNotification)) { _ in
      keyboardConnected = GCKeyboard.coalesced != nil
    }
    .onChange(of: renderer.ready && showShortcuts) {
      if renderer.ready {
        renderer.view.evaluateJavaScript("window.studio.setKeyboardConnected(\(showShortcuts))", completionHandler: nil)
      }
    }
    .onChange(of: preferences.options(cloud) as NSDictionary) {
      renderer.updateOptions(preferences.options(cloud))
    }
    .transaction { if preferences.reduceMotion || preferences.systemReduceMotion { $0.disablesAnimations = true } }
    .environment(\.recentActions, RecentActions(pending: pending, reopen: reopen, open: openRun))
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
      renderer.relay = cloud.relay
      cloud.relay.attach(renderer.view)
      renderer.prepare(options: preferences.options(cloud))
      cloud.start()
    }
    .task(id: OpenLogs(sources: renderer.sources.compactMap(\.file), days: cloud.state?.days)) {
      await cloud.refreshMoreLogs(renderer.sources)
    }
    .task(
      id: RunList(
        today: cloud.state?.today, days: cloud.state?.days, storageReachable: cloud.state?.storageReachable,
        completed: renderer.downloads.completed, page: page)
    ) {
      await cloud.refreshRuns()
    }
    .task(id: renderer.monitoredHost) { await renderer.monitorLive() }
    .task(id: cloud.state == nil ? nil : renderer.monitoredHost) { await cloud.followRobot(renderer.monitoredHost) }
    .onDisappear {
      delegate.clearLogPicker(for: window)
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
        case .cloud: self.error = "Couldn’t open the link. Try opening it again."
        case .team: self.error = "Log unavailable. Check your team account and storage in Cloud."
        case .dashboard: self.error = "Dashboard unavailable. Check your team account in Cloud."
        case .remote:
          self.error =
            "Couldn’t download the log. Check the link points directly to a WPILOG, WPILOG.ZST, WPILOGXZ, HOOT, or REVLOG file."
        case .unsupported: self.error = "This link is invalid or unsupported."
        }
      }
    }
    // A session restored at launch opens straight to its dashboard.
    .onChange(of: renderer.live == nil) { _, closed in
      if !closed { compactColumn = .detail }
    }
    .onChange(of: renderer.recordingError) { _, message in
      if let message { error = "Live recording stopped. \(message)" }
    }
    .onChange(of: renderer.error) { _, message in
      guard let message else { return }
      error = message
      renderer.error = nil
    }
  }

  var body: some View {
    tabs.fileImporter(
      isPresented: $importing, allowedContentTypes: LogFile.types, allowsMultipleSelection: replacing == nil
    ) {
      result in
      defer { replacing = nil }
      do { openLocal(try result.get(), recent: replacing) } catch {
        self.error = error.localizedDescription
      }
    } onCancellation: {
      replacing = nil
    }
    .alert(
      "Can’t access “\(locate?.name ?? "")”", isPresented: Binding(get: { locate != nil }, set: { _ in locate = nil }),
      presenting: locate
    ) { log in
      Button("Choose file") {
        replacing = log
        importing = true
      }
      Button("Cancel", role: .cancel) {}
    }
    .sheet(isPresented: $enteringURL) {
      OpenLogURLSheet { link = .remote($0) }
    }
    .alert(
      "Saved to Files",
      isPresented: Binding(get: { savedRecording != nil }, set: { _ in savedRecording = nil })
    ) {
      Button("OK") {}
    } message: {
      Text(savedRecording?.lastPathComponent ?? "")
    }
    .alert(
      "Team upload", isPresented: Binding(get: { cloud.uploadMessage != nil }, set: { _ in cloud.uploadMessage = nil })
    ) {
      Button("OK") {}
    } message: {
      Text(cloud.uploadMessage ?? "")
    }
    .alert("Studio error", isPresented: Binding(get: { error != nil }, set: { _ in error = nil })) {
      Button("OK") {}
    } message: {
      Text(error ?? "")
    }
    // Match mobileLayoutQuery in the renderer, using the whole window before allocating sidebar space.
    .onGeometryChange(for: Bool.self) { geometry in
      geometry.size.width >= 800 && geometry.size.height >= 480
    } action: {
      wide = $0
    }
    .environment(\.studioPage, $page)
  }

  private var menuCommands: [CommandPalette.Item] {
    let palette = CommandPalette.Item(group: .palette, title: "Command palette", icon: "command", shortcut: .init("p"))
    {
      showingCommands.toggle()
    }
    if showingCommands { return [palette] }
    if importing || connecting || enteringURL { return [] }
    return [palette] + commands + recentCommands
  }

  private var recentCommands: [CommandPalette.Item] {
    guard !renderer.busy else { return [] }
    return renderer.recent.items.map { log in
      CommandPalette.Item(group: .recent, title: log.name, icon: "doc.text") { reopen(log) }
    }
  }

  private var openDashboard: DashboardRow? {
    page == .dashboards ? cloud.state?.dashboards.first { $0.id == dashboard && !$0.folder } : nil
  }

  private func widgetCommands() async -> [CommandPalette.Item] {
    guard let row = openDashboard, let pane = row.activePane else { return [] }
    var items: [CommandPalette.Item] = []
    if row.locked != true {
      let choices = (cloud.state?.widgets ?? []).map { choice in
        CommandPalette.Item(
          group: .widget, title: choice.name, icon: "rectangle.grid.2x2", checked: choice.id == pane.type
        ) {
          if choice.id != pane.type { cloud.changeWidget(to: choice, in: pane, of: row, renderer: renderer) }
        }
      }
      items.append(
        .init(
          group: .widget, title: pane.type == nil ? "Add widget" : "Change widget", icon: "rectangle.grid.2x2",
          detail: pane.type == nil ? nil : pane.label, items: choices))
    }
    return items + (await renderer.widgetCommands(pane.id))
  }

  private var commands: [CommandPalette.Item] {
    var items: [CommandPalette.Item] = []
    func add(
      _ group: CommandPalette.Group, _ title: String, _ icon: String, _ shortcut: KeyboardShortcut? = nil,
      keywords: [String] = [], _ run: @escaping () -> Void
    ) {
      items.append(.init(group: group, title: title, icon: icon, shortcut: shortcut, keywords: keywords, run: run))
    }
    func select(_ id: String) {
      dashboard = id
      compactColumn = .detail
      page = .dashboards
    }
    if !renderer.busy {
      add(.openLog, "Open log", "folder", .init("o"), keywords: ["wpilog", "file"]) { importing = true }
      if renderer.live == nil {
        add(
          .file, "Connect to robot", "antenna.radiowaves.left.and.right", .init("k"),
          keywords: ["live", "networktables"]
        ) { connecting = true }
        for robot in cloud.state?.robots ?? [] where robot.available {
          add(.file, "Connect to \(robot.name)", "globe", keywords: ["relay", "remotely", "live"]) {
            connect(robot.host)
          }
        }
      } else if renderer.live?.status != "connecting" && !renderer.savingRecording {
        add(.file, "Save compressed WPILOG", "square.and.arrow.down", .init("s"), keywords: ["export"]) {
          saveRecording(compressed: true)
        }
        add(.file, "Save uncompressed WPILOG", "square.and.arrow.down", keywords: ["export"]) {
          saveRecording(compressed: false)
        }
      }
      add(.file, "Open from URL…", "link", .init("o", modifiers: [.command, .shift]), keywords: ["log"]) {
        enteringURL = true
      }
    }
    add(.page, "Dashboards", "rectangle.grid.2x2") { page = .dashboards }
    add(.page, "Logs", "folder", .init("l")) { page = .logs }
    add(.page, "Cloud", "icloud") { page = .cloud }
    add(.settings, "Settings", "gearshape", .init(","), keywords: ["preferences"]) { page = .settings }
    items.append(
      .init(
        group: .appearance, title: "Theme", icon: "circle.lefthalf.filled", keywords: ["appearance", "color scheme"],
        detail: Preferences.themes.first { $0.id == preferences.theme }?.label,
        items: Preferences.themes.map { theme in
          .init(
            group: .appearance, title: theme.label, icon: "circle.lefthalf.filled",
            checked: theme.id == preferences.theme
          ) { preferences.theme = theme.id }
        }))
    if let state = cloud.state {
      add(.dashboard, "New dashboard", "plus", .init("t")) { cloud.change("create", open: select) }
      if state.reopen {
        add(.dashboard, "Reopen closed dashboard", "arrow.uturn.backward", .init("t", modifiers: [.command, .shift])) {
          cloud.change("reopen", open: select)
        }
      }
      if let row = openDashboard {
        let locked = row.locked == true
        if !renderer.sources.isEmpty {
          add(
            .dashboard, "Browse entries", "magnifyingglass",
            keywords: ["search entries", "edit entries", "entry browser"]
          ) {
            compactColumn = .detail
            browsingEntries = true
          }
        }
        if !locked {
          add(.dashboard, "New computed entry", "function", keywords: ["formula", "calculated", "derived"]) {
            formula = Formula(name: "", formula: "")
          }
          if let pane = row.activePane, pane.type != nil || row.layout != nil {
            add(.dashboard, "Close pane", "xmark") { cloud.change("remove", row, pane: pane.id) }
          }
        }
        add(.dashboard, "Close dashboard", "xmark.square") {
          if row.shared { closing = row } else { cloud.change("close", row) }
        }
        add(.dashboard, "New folder with dashboard", "folder.badge.plus", keywords: ["group"]) { grouping = row }
        if row.scope?.hasPrefix("cloud:") == true {
          add(.dashboard, "Copy dashboard link", "link", keywords: ["share", "url"]) {
            UIPasteboard.general.url = URL(string: "https://doglog.studio/shared/" + row.id)
          }
        }
        add(
          .dashboard, locked ? "Unlock dashboard" : "Lock dashboard", locked ? "lock.open" : "lock",
          keywords: locked ? ["edit"] : ["freeze", "read-only"]
        ) {
          cloud.change("lock", row, value: locked ? "false" : "true")
        }
        add(.dashboard, "Duplicate dashboard", "plus.square.on.square") { cloud.change("duplicate", row, open: select) }
        if !locked, row.undo == true { add(.dashboard, "Undo", "arrow.uturn.backward") { cloud.change("undo", row) } }
        if !locked, row.redo == true { add(.dashboard, "Redo", "arrow.uturn.forward") { cloud.change("redo", row) } }
        if wide, !locked, row.balanced == false {
          add(
            .dashboard, "Balance splits", "rectangle.split.3x1",
            keywords: ["equalize", "evenly", "reset", "resize", "sizes"]
          ) { cloud.change("balance", row) }
        }
        let activePane = row.activePane?.id
        for (index, pane) in (row.panes ?? []).enumerated() where wide && !locked {
          let target = row.layout == nil ? "" : " (pane \(index + 1), \(pane.label))"
          if pane.right {
            add(.dashboard, "Split right" + target, "rectangle.split.2x1", pane.id == activePane ? .init("d") : nil) {
              cloud.change("split", row, pane: pane.id, extra: ["direction": "row"])
            }
          }
          if pane.down {
            add(
              .dashboard, "Split down" + target, "rectangle.split.1x2",
              pane.id == activePane ? .init("d", modifiers: [.command, .shift]) : nil
            ) {
              cloud.change("split", row, pane: pane.id, extra: ["direction": "column"])
            }
          }
          guard pane.id == activePane else { continue }
          if pane.right {
            add(
              .dashboard, "Split left" + target, "rectangle.split.2x1",
              .init(.leftArrow, modifiers: [.command, .shift])
            ) {
              cloud.change("split", row, pane: pane.id, extra: ["direction": "row", "before": true])
            }
          }
          if pane.down {
            add(
              .dashboard, "Split up" + target, "rectangle.split.1x2", .init(.upArrow, modifiers: [.command, .shift])
            ) {
              cloud.change("split", row, pane: pane.id, extra: ["direction": "column", "before": true])
            }
          }
          if pane.right || pane.down {
            add(
              .dashboard, "Split best fit" + target, "rectangle.split.2x2", .init(.return),
              keywords: ["auto", "automatic"]
            ) {
              let direction = row.bestSplit(pane, in: renderer.dashboardSize)
              cloud.change("split", row, pane: pane.id, extra: ["direction": direction])
            }
          }
        }
      }
      for row in state.dashboards where !row.folder {
        add(.switchDashboard, row.title, "rectangle.grid.2x2", keywords: ["dashboard"]) { select(row.id) }
      }
    }
    return items
  }

  private func saveRecording(compressed: Bool) {
    Task {
      do { savedRecording = try await renderer.saveRecording(compressed: compressed) } catch {
        self.error = error.localizedDescription
      }
    }
  }

  private var openURLButton: some View {
    Button("Open from URL…", systemImage: "link") {
      enteringURL = true
    }
  }

  private var logs: some View {
    List {
      Section {
        if link != nil {
          HStack {
            ProgressView()
            Text("Opening link…")
          }
        } else {
          HStack(spacing: 0) {
            Button {
              importing = true
            } label: {
              Label("Open log…", systemImage: "folder.badge.plus")
                .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
            }
            Divider().frame(height: 24)
            Menu {
              openURLButton
            } label: {
              Image(systemName: "chevron.down").frame(width: 44, height: 44).contentShape(Rectangle())
            }
            .accessibilityLabel("More ways to open a log")
          }
          .buttonStyle(.borderless)
          .listRowInsets(EdgeInsets(top: 0, leading: 20, bottom: 0, trailing: 4))
        }
        NavigationLink {
          DownloadLogs(renderer: renderer)
        } label: {
          Label("Download logs from robot", systemImage: "arrow.down.circle")
        }
        if cloud.state?.team != nil {
          NavigationLink {
            CloudLogs(open: show)
          } label: {
            Label("Team logs", systemImage: "icloud")
          }
        }
      }
      RecentSources()
      if !files.isEmpty {
        Section("On this device") {
          ForEach(files, id: \.self) { file in
            logButton(file) {
              Label {
                VStack(alignment: .leading) {
                  Text(file.deletingPathExtension().lastPathComponent)
                  HStack {
                    Text(file.pathExtension.uppercased())
                    if let size = try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize {
                      Text(size.formatted(.byteCount(style: .file)))
                    }
                  }
                  .foregroundStyle(.secondary).font(.subheadline)
                }
              } icon: {
                Image(systemName: "doc.text")
              }
            }
            .contextMenu {
              ShareLink(item: file)
              Button("Delete", systemImage: "trash", role: .destructive) { delete(file) }
            }
            .swipeActions {
              Button("Delete", role: .destructive) { delete(file) }
            }
          }
        }
      }
    }
    .disabled(renderer.busy)
    .navigationTitle("Logs")
    .onAppear(perform: refresh)
  }

  private func logButton(_ file: URL, @ViewBuilder label: () -> some View) -> some View {
    let isOpen = renderer.sources.contains { $0.file == file }
    return Button {
      open(file)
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

  private func delete(_ file: URL) {
    do {
      try FileManager.default.removeItem(at: file)
      if let source = renderer.sources.first(where: { $0.file == file }) {
        renderer.sourceAction(.close, source)
      }
      refresh()
    } catch { self.error = error.localizedDescription }
  }

  private func show(_ file: URL) {
    compactColumn = .detail
    renderer.open(file, options: preferences.options(cloud), from: cloud.openedLogs[file])
    page = .dashboards
  }

  private func follow(_ link: StudioLink) async throws {
    switch link {
    case .cloud(let url):
      for _ in 0..<150 where cloud.state == nil {
        try await Task.sleep(for: .milliseconds(100))
      }
      try Task.checkCancellation()
      try await cloud.openCloudLink(url)
    case .unsupported: throw URLError(.unsupportedURL)
    case .remote(let url):
      let file = try await LogFile.download(url)
      try Task.checkCancellation()
      show(file)
    case .dashboard(let id):
      for _ in 0..<150 {
        if let state = cloud.state, DashboardRow.canOpen(id, in: state.dashboards, scope: state.shareScope) {
          compactColumn = .detail
          dashboard = id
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
      if let path = target.folder {
        folder = path
        return
      }
      for log in logs {
        if let file = renderer.openFile(log.id) {
          show(file)
          continue
        }
        let file = try await cloud.download(log)
        try Task.checkCancellation()
        show(file)
      }
    }
  }

  private func open(_ source: URL) {
    if !source.isFileURL {
      if let target = StudioLink(source) {
        if case .team = target { folder = nil }
        compactColumn = .detail
        if case .cloud = target { page = .cloud } else { page = .logs }
        link = target
      } else if source.scheme == "https", source.host == "doglog.studio" {
        UIApplication.shared.open(source)
      }
      return
    }
    guard LogFile.supports(source) else {
      error = "Choose a WPILOG, WPILOG.ZST, WPILOGXZ, HOOT, or REVLOG file."
      return
    }
    openLocal([source])
  }

  private func reopen(_ log: RecentLog) {
    do { openLocal([try log.resolve()], recent: log) } catch { locate = log }
  }

  private struct RunList: Equatable {
    let today: String?
    let days: [Cloud.Day]?
    let storageReachable: Bool?
    let completed: Int
    let page: StudioPage
  }

  private struct OpenLogs: Equatable {
    let sources: [URL]
    let days: [Cloud.Day]?
  }

  private func openRun(_ id: String, logs: [Cloud.Log]) {
    guard pending.insert(id).inserted else { return }
    runs.append((id, logs))
    guard runs.count == 1 else { return }
    Task {
      while let next = runs.first {
        do {
          for log in next.logs {
            if let file = renderer.openFile(log.id) {
              show(file)
            } else if let path = log.localPath {
              let file = try TeamStorage.localLog(path)
              cloud.opened(file, from: log)
              open(file)
            } else {
              show(try await cloud.download(log))
            }
          }
        } catch { self.error = "Couldn’t open the run. Check your files and team storage." }
        pending.remove(next.id)
        runs.removeFirst()
      }
    }
  }

  /// Open files in the order given.
  private func openLocal(_ sources: [URL], recent: RecentLog? = nil) {
    let files = sources.map { (id: recent?.id ?? $0.standardizedFileURL.path, url: $0) }
      .filter { pending.insert($0.id).inserted }
    Task {
      for file in files {
        defer { pending.remove(file.id) }
        do {
          let log = try await Task.detached(priority: .userInitiated) { try LocalLog(file.url) }.value
          renderer.openLocal(
            log, options: preferences.options(cloud), replacing: recent?.id, from: cloud.openedLogs[file.url])
          compactColumn = .detail
          page = .dashboards
        } catch {
          if let recent { locate = recent } else { self.error = error.localizedDescription }
        }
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
  static let types = (extensions + ["zst"]).compactMap { UTType(filenameExtension: $0) }

  static func compressedSuffix(_ name: String) -> String? {
    name.lowercased().firstMatch(of: /\.wpilog(?: \([0-9]+\))?\.zst$/).map {
      String($0.output.dropFirst())
    }
  }

  static func supports(_ url: URL) -> Bool {
    url.isFileURL && !url.hasDirectoryPath
      && (extensions.contains(url.pathExtension.lowercased())
        || compressedSuffix(url.lastPathComponent) != nil)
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
        let ext = compressedSuffix(source.lastPathComponent) ?? source.pathExtension
        let stem = source.lastPathComponent.dropLast(ext.count + 1)
        var suffix = 2
        while true {
          do {
            try FileManager.default.copyItem(at: file, to: destination)
            return destination
          } catch CocoaError.fileWriteFileExists {
            destination = directory.appending(component: "\(stem) \(suffix).\(ext)")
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
  static func label(for widget: String) -> String { widget == "leds" ? "LEDs" : widget.capitalized }

  static func symbol(for widget: String?, size: CGFloat = 20) -> Image {
    let name = widget ?? "dashboard"
    let image = UIImage(named: "Renderer/icons/\(name).png") ?? UIImage(named: "Renderer/icons/dashboard.png")
    guard let icon = image?.cgImage else {
      return Image(systemName: "rectangle.grid.2x2")
    }
    return Image(decorative: icon, scale: CGFloat(icon.width) / size).renderingMode(.template)
  }
}

struct WidgetIcon: View {
  let widget: String?
  @ScaledMetric private var size = 20.0

  var body: some View { Entry.symbol(for: widget, size: size) }
}

private struct OpenLogURLSheet: View {
  @Environment(\.dismiss) private var dismiss
  @State private var address = ""
  @FocusState private var focused: Bool
  let open: (URL) -> Void

  var body: some View {
    let url = StudioLink.logURL(address)
    NavigationStack {
      Form {
        Section {
          TextField("Log URL", text: $address)
            .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
            .focused($focused)
        } footer: {
          Text("Enter the URL of a `.wpilog`, `.wpilog.zst`, `.wpilogxz`, `.hoot`, or `.revlog` file.")
        }
      }
      .navigationTitle("Open log from URL")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
        ToolbarItem(placement: .confirmationAction) {
          Button("Open") {
            guard let url else { return }
            dismiss()
            open(url)
          }.disabled(url == nil)
        }
      }
      .onAppear { focused = true }
    }
    .presentationDetents([.medium, .large])
  }
}

private struct ConnectSheet: View {
  @Environment(\.studioPage) private var page
  private func openCloud() {
    dismiss()
    page.wrappedValue = .cloud
  }
  @Environment(\.dismiss) private var dismiss
  @AppStorage("lastTarget") private var lastTarget = ""
  @State private var text = ""
  @FocusState private var focused: Bool
  @Environment(Cloud.self) private var cloud
  @AppStorage("lastRemoteRobot") private var lastRemoteRobot = ""
  let connect: (String) -> Void

  private var target: RobotTarget { RobotTarget(text, team: cloud.state?.teamNumber) }

  var body: some View {
    NavigationStack {
      Form {
        Section {
          TextField("Robot connection", text: $text, prompt: Text(target.placeholder))
            .keyboardType(.decimalPad)
            .focused($focused)
        } footer: {
          Text(target.description)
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
                  Button(action: openCloud) {
                    LabeledContent(robot.name, value: "Disabled (manage in Cloud)")
                  }
                }
              }
            } else {
              Button(action: openCloud) {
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
            guard let host = target.host else { return }
            lastTarget = target.saved
            dismiss()
            connect(host)
          }.disabled(target.host == nil)
        }
      }
      .onAppear {
        text = lastTarget
        focused = cloud.state?.robots?.isEmpty != false
      }
    }
    .presentationDetents([.medium, .large])
  }
}
