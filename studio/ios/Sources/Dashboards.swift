import SwiftUI

struct WidgetChoice: Decodable, Identifiable {
  let id: String
  let name: String
  let entries: Bool
  let options: Bool
}

struct DashboardPane: Decodable, Identifiable, Hashable {
  let id: String
  let type: String?
  var widget: String?
  let entries: [String]
  let right: Bool
  let down: Bool
  var needsEntries: Bool {
    entries.isEmpty && ["graph", "swerve", "histogram", "value", "console", "table"].contains(type ?? "")
  }
  var label: String { type.map(Entry.label) ?? "Empty pane" }
}

struct PaneRect: Decodable {
  let paneId: String
  let x, y, width, height: CGFloat
}

struct Formula: Codable, Hashable, Identifiable {
  var name: String
  var formula: String
  var unit: String?
  var id: String { name }
}

// A view of the sidebar, never written back as a replacement for a dashboard document.
struct DashboardRow: Decodable, Identifiable {
  let id: String
  let scope: String?
  let title: String
  var name: String? = nil
  let folder: Bool
  var parent: String? = nil
  let depth: Int
  var color: Int? = nil
  var locked: Bool? = nil
  var mainWidget: String? = nil
  var hasDashboards: Bool? = nil
  var layout: String? = nil
  var rects: [PaneRect]? = nil
  var undo: Bool? = nil
  var redo: Bool? = nil
  var notes: String? = nil
  var computed: [Formula]? = nil
  var focus: String? = nil
  var panes: [DashboardPane]? = nil
  var shared: Bool { scope != nil }
  var folderKey: [String?] { [scope, parent] }
  static func linkID(_ url: URL) -> String? {
    guard url.scheme == "https", url.host == "doglog.studio", url.user == nil, url.password == nil, url.port == nil,
      let match = url.path(percentEncoded: true).wholeMatch(of: /\/shared\/([a-zA-Z0-9]{16})/)
    else { return nil }
    return String(match.1)
  }
  static func canOpen(_ id: String, in rows: [Self], scope: String?) -> Bool {
    guard let scope, scope.hasPrefix("cloud:") else { return false }
    return rows.contains { !$0.folder && $0.id == id && $0.scope == scope }
  }
}

struct Dashboards<Actions: View>: View {
  @Environment(Cloud.self) private var cloud
  let renderer: Renderer
  @Environment(\.horizontalSizeClass) private var sizeClass
  @Binding var selection: String?
  @Binding var compactColumn: NavigationSplitViewColumn
  @Binding var showingCommands: Bool
  @State private var browsingEntries = false
  @ViewBuilder let sourceActions: () -> Actions
  @State private var search = ""
  @State private var searching = false
  @State private var collapsed = Set<String>()
  @State private var preview: DashboardRow?
  @State private var folderName = ""
  @State private var newFolder = false
  @State private var folderScope: String?
  private var preferences = Preferences()

  private var rows: [DashboardRow] { cloud.state?.dashboards ?? [] }
  private func open(_ id: String) {
    browsingEntries = false
    searching = false
    search = ""
    selection = id
    compactColumn = .detail
  }

  private var showingList: Bool { sizeClass == .compact && compactColumn != .detail }

  /// Selecting a dashboard in a compact window also opens it, so the list keeps its place without one.
  private func selectAvailable() {
    selection = showingList ? nil : rows.first { !$0.folder }?.id
  }

  @State private var wide = false
  @Environment(\.studioPage) private var page

  @FocusedValue(\.noteFocus) private var noteFocus

  private var detail: some View {
    Group {
      if let selection {
        viewer(selection)
      } else if cloud.state == nil && !cloud.failed {
        ProgressView()
      } else {
        ContentUnavailableView {
          Label("No dashboards", systemImage: "rectangle.grid.2x2")
        } actions: {
          if cloud.failed {
            Button("Reload dashboards") { cloud.start() }
          } else {
            Button("New dashboard") { cloud.change("create", open: open) }
          }
        }
      }
    }
    .toolbar {
      if noteFocus == nil {
        ToolbarItem(placement: sizeClass == .compact ? .topBarLeading : .topBarTrailing) {
          if renderer.sources.isEmpty {
            Menu("Add a source", systemImage: "folder.badge.plus") { sourceActions() }
          } else {
            Button("Browse entries", systemImage: "magnifyingglass") { browsingEntries.toggle() }
          }
        }
      }
    }
  }

  var body: some View {
    NavigationSplitView(preferredCompactColumn: $compactColumn) {
      sidebar
    } detail: {
      NavigationStack { detail }
    }
    .navigationSplitViewStyle(.balanced)
    .toolbar(sizeClass == .compact && compactColumn == .detail ? .hidden : .automatic, for: .tabBar)
    .onChange(of: page.wrappedValue) { _, _ in browsingEntries = false }
    .sheet(isPresented: $browsingEntries) {
      NavigationStack {
        EntryBrowser(renderer: renderer, open: open) { entry in
          cloud.change("preview", value: entry.widget, entries: [entry.name]) { widget in
            let pane = DashboardPane(
              id: "preview", type: entry.widget, widget: widget, entries: [entry.name], right: false, down: false)
            preview = DashboardRow(
              id: "preview", scope: nil, title: entry.title, folder: false, depth: 0, panes: [pane])
            open("preview")
          }
        }
        .toolbar {
          ToolbarItem(placement: .confirmationAction) {
            Button("Done") { browsingEntries = false }
          }
        }
      }
    }
    .onChange(of: renderer.sources.isEmpty) { _, empty in
      if empty {
        browsingEntries = false
        if selection == "preview" { selectAvailable() }
      }
    }
    .onChange(of: rows.filter { !$0.folder }.map(\.id), initial: true) { _, ids in
      if selection != "preview", !ids.contains(selection ?? "") { selectAvailable() }
    }
    .onChange(of: showingList) { _, showing in
      if !showing && selection == nil { selectAvailable() }
    }
    .onChange(of: selection) { _, next in
      browsingEntries = false
      if next != "preview" { preview = nil }
    }
    // Match mobileLayoutQuery in the renderer, using the whole window before allocating sidebar space.
    .onGeometryChange(for: Bool.self) { geometry in
      geometry.size.width >= 800 && geometry.size.height >= 480
    } action: {
      wide = $0

    }
  }

  @ViewBuilder private func viewer(_ id: String) -> some View {
    if let dashboard = rows.first(where: { $0.id == id }) ?? (preview?.id == id ? preview : nil) {
      DashboardViewer(dashboard: dashboard, open: open, wide: wide)
        .id(id == "preview" ? dashboard.panes?.first?.widget ?? id : id)
    } else {
      ContentUnavailableView("Dashboard unavailable", systemImage: "rectangle.grid.2x2")
    }
  }

  private var sidebar: some View {
    browser
      .overlay {
        if renderer.loading {
          ProgressView().padding().background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12))
        }
      }
      .toolbar {
        ToolbarItemGroup(placement: .topBarTrailing) {
          if wide { Button("Command palette", systemImage: "command") { showingCommands = true } }
          Menu("Add", systemImage: "plus") {
            Button("New dashboard", systemImage: "rectangle.grid.2x2") { cloud.change("create", open: open) }
            Button("New folder…", systemImage: "folder.badge.plus") {
              folderScope = nil
              folderName = ""
              newFolder = true
            }
            if let team = cloud.state?.shareScope {
              Button("New shared folder…", systemImage: "person.2") {
                folderScope = team
                folderName = ""
                newFolder = true
              }
            }
            if cloud.state?.reopen == true {
              Button("Reopen closed dashboard", systemImage: "arrow.uturn.backward") {
                cloud.change("reopen", open: open)
              }
            }
          }.disabled(cloud.state == nil)
        }
      }
      .alert(folderScope == nil ? "New folder" : "New shared folder", isPresented: $newFolder) {
        TextField("Folder name", text: $folderName)
        Button("Create") { cloud.change("folder", value: folderName, extra: folderScope.map { ["scope": $0] } ?? [:]) }
          .disabled(folderName.isEmpty)
        Button("Cancel", role: .cancel) {}
      }
      .onAppear { renderer.updateOptions(preferences.options(cloud)) }
      .onChange(of: renderer.sources.count) { before, after in
        if after > before {
          searching = false
          search = ""
        }
      }
      .safeAreaInset(edge: .bottom) { if cloud.failed { Button("Reload dashboards") { cloud.start() } } }
  }

  private func shown(_ rows: [DashboardRow]) -> [DashboardRow] {
    if !search.isEmpty { return rows.filter { $0.title.localizedCaseInsensitiveContains(search) } }
    var hidden = Set<String>()
    return rows.filter { row in
      let skip = row.parent.map { hidden.contains($0) } ?? false
      if skip || collapsed.contains(row.id) { hidden.insert(row.id) }
      return !skip
    }
  }

  private var browser: some View {
    let visible = shown(rows)
    let selected = Binding(get: { selection }, set: { if let id = $0 { open(id) } })
    return List(selection: selected) {
      if search.isEmpty {
        SourceList(renderer: renderer, sourceActions: sourceActions)
        if !renderer.sources.isEmpty {
          Section {
            Button("Browse entries", systemImage: "magnifyingglass") { browsingEntries = true }
            if let preview {
              Button {
                open(preview.id)
              } label: {
                Label("Preview \(preview.title)", systemImage: "eye")
              }.tag(preview.id)
            }
          }
        }
      }
      section(visible.filter(\.shared), title: "Shared")
      section(visible.filter { !$0.shared }, title: "Dashboards")
    }
    .listStyle(.sidebar)
    .searchable(text: $search, isPresented: $searching, prompt: "Search dashboards")
    .overlay {
      if !search.isEmpty && visible.isEmpty { ContentUnavailableView.search(text: search) }
    }
    .navigationTitle("Dashboards")
    .allowsHitTesting(!renderer.busy)
  }

  @ViewBuilder private func section(_ items: [DashboardRow], title: String)
    -> some View
  {
    if !items.isEmpty {
      let groups = Dictionary(grouping: items, by: \.folderKey)
      Section {
        ForEach(items) { row in
          DashboardMenu(
            row: row, open: open, collapsed: collapsed.contains(row.id),
            activate: { activate(row) }
          )
          .overlay {
            if search.isEmpty && items.count > 1 {
              target(row, shared: row.shared).padding(.trailing, 44)
            }
          }
          .padding(.leading, search.isEmpty ? CGFloat(min(7, row.depth) * 16) : 0)
          .listRowInsets(.compactRow)
          .tag(row.id)
          .selectionDisabled(row.folder)
          .accessibilityActions {
            if search.isEmpty, let siblings = groups[row.folderKey],
              let index = siblings.firstIndex(where: { $0.id == row.id })
            {
              if index > 0 {
                Button("Move up") { move(row, parent: row.parent, after: index > 1 ? siblings[index - 2].id : nil) }
              }
              if index + 1 < siblings.count {
                Button("Move down") { move(row, parent: row.parent, after: siblings[index + 1].id) }
              }
            }
          }
        }
      } header: {
        Text(title).frame(maxWidth: .infinity, alignment: .leading)
          .overlay { target(nil, shared: items[0].shared).padding(.vertical, -6) }
      }
    }
  }

  private func activate(_ row: DashboardRow) {
    if row.folder {
      if !collapsed.insert(row.id).inserted { collapsed.remove(row.id) }
    } else {
      open(row.id)
    }
  }

  private func move(_ row: DashboardRow, parent: String?, after: String?) {
    var data: [String: Any] = [:]
    data["parent"] = parent
    data["after"] = after
    cloud.change("move", row, extra: data)
  }

  private func target(_ row: DashboardRow?, shared: Bool) -> some View {
    DashboardTarget(
      row: row, shared: shared, rows: rows, activate: activate, expand: { collapsed.remove($0) }, move: move
    )
    .accessibilityHidden(true)
  }
}

private struct DashboardTarget: UIViewRepresentable {
  let row: DashboardRow?
  let shared: Bool
  let rows: [DashboardRow]
  let activate: (DashboardRow) -> Void
  let expand: (String) -> Void
  let move: (DashboardRow, String?, String?) -> Void

  func makeUIView(context: Context) -> TargetView { TargetView(self) }
  func updateUIView(_ view: TargetView, context: Context) { view.target = self }

  final class TargetView: UIView, UIDragInteractionDelegate, UIDropInteractionDelegate {
    var target: DashboardTarget
    private enum Position { case before, inside, after }
    private var position: Position?
    private var hover: Task<Void, Never>?
    init(_ target: DashboardTarget) {
      self.target = target
      super.init(frame: .zero)
      isOpaque = false
      contentMode = .redraw
      if target.row != nil {
        addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(tap)))
        let drag = UIDragInteraction(delegate: self)
        drag.isEnabled = true
        addInteraction(drag)
      }
      addInteraction(UIDropInteraction(delegate: self))
    }
    required init?(coder: NSCoder) { nil }

    @objc private func tap() {
      if let row = target.row { target.activate(row) }
    }

    func dragInteraction(_ interaction: UIDragInteraction, itemsForBeginning session: UIDragSession) -> [UIDragItem] {
      guard let row = target.row else { return [] }
      let item = UIDragItem(itemProvider: NSItemProvider())
      item.localObject = row
      item.previewProvider = { UIDragPreview(view: Self.preview(row)) }
      return [item]
    }

    private static func preview(_ row: DashboardRow) -> UIView {
      let label = UILabel()
      label.text = "  " + row.title + "  "
      label.backgroundColor = .secondarySystemGroupedBackground
      label.font = .preferredFont(forTextStyle: .body)
      label.sizeToFit()
      label.frame.size.height = 48
      label.frame.size.width = min(label.frame.width, 280)
      label.layer.cornerRadius = 12
      label.clipsToBounds = true
      return label
    }

    func dragInteraction(_ interaction: UIDragInteraction, previewForLifting item: UIDragItem, session: UIDragSession)
      -> UITargetedDragPreview?
    {
      guard let row = target.row else { return nil }
      return UITargetedDragPreview(
        view: Self.preview(row), parameters: UIDragPreviewParameters(),
        target: UIDragPreviewTarget(container: self, center: CGPoint(x: bounds.midX, y: bounds.midY)))
    }

    func dragInteraction(
      _ interaction: UIDragInteraction, sessionIsRestrictedToDraggingApplication session: UIDragSession
    ) -> Bool { true }

    private func source(_ session: UIDropSession) -> DashboardRow? {
      guard let row = session.items.first?.localObject as? DashboardRow, row.shared == target.shared,
        target.rows.contains(where: { $0.id == row.id && $0.scope == row.scope })
      else { return nil }
      guard let destination = target.row else { return row.parent == nil ? nil : row }
      guard destination.scope == row.scope else { return nil }
      var ancestor: DashboardRow? = destination
      while let item = ancestor {
        if item.id == row.id { return nil }
        ancestor = item.parent.flatMap { id in target.rows.first { $0.id == id } }
      }
      return row
    }

    func dropInteraction(_ interaction: UIDropInteraction, canHandle session: UIDropSession) -> Bool {
      source(session) != nil
    }

    func dropInteraction(_ interaction: UIDropInteraction, sessionDidUpdate session: UIDropSession) -> UIDropProposal {
      let y = session.location(in: self).y / max(bounds.height, 1)
      let inside = target.row == nil || (target.row?.folder == true && (0.2...0.8).contains(y))
      let sourceID = (session.items.first?.localObject as? DashboardRow)?.id
      let movingUp = target.rows.first { $0.id == target.row?.id || $0.id == sourceID }?.id == target.row?.id
      let before = (0.4...0.6).contains(y) ? movingUp : y < 0.5
      highlight(inside ? .inside : before ? .before : .after)
      return UIDropProposal(operation: .move)
    }

    private func highlight(_ next: Position?) {
      guard next != position else { return }
      position = next
      setNeedsDisplay()
      hover?.cancel()
      if next == .inside, let row = target.row {
        hover = Task {
          try? await Task.sleep(for: .milliseconds(650))
          if !Task.isCancelled { target.expand(row.id) }
        }
      }
    }

    override func draw(_ rect: CGRect) {
      guard let position else { return }
      if position == .inside {
        tintColor.withAlphaComponent(0.2).setFill()
        UIBezierPath(roundedRect: bounds, cornerRadius: 10).fill()
      } else {
        tintColor.setFill()
        UIRectFill(CGRect(x: 0, y: position == .before ? 0 : bounds.height - 3, width: bounds.width, height: 3))
      }
    }

    func dropInteraction(_ interaction: UIDropInteraction, sessionDidExit session: UIDropSession) { highlight(nil) }
    func dropInteraction(_ interaction: UIDropInteraction, sessionDidEnd session: UIDropSession) { highlight(nil) }

    func dropInteraction(_ interaction: UIDropInteraction, performDrop session: UIDropSession) {
      defer { highlight(nil) }
      guard let row = source(session), let position else { return }
      if let destination = target.row, position != .inside {
        let previous = target.rows.prefix(while: { $0.id != destination.id }).last {
          $0.folderKey == destination.folderKey && $0.id != row.id
        }
        target.move(row, destination.parent, position == .before ? previous?.id : destination.id)
      } else {
        if let folder = target.row { target.expand(folder.id) }
        target.move(row, target.row?.id, nil)
      }
    }
  }
}

private struct EntryBrowser: View {
  let renderer: Renderer
  let open: (String) -> Void
  let inspect: (Entry) -> Void
  @State private var search = ""
  @State private var details: Entry?

  var body: some View {
    List {
      if let tree = renderer.tree {
        EntryRows(
          tree: tree, sections: tree.matching(search), defaults: tree.defaults, search: search, openDashboard: open,
          details: $details
        ) { entry, title in
          Button {
            inspect(entry)
          } label: {
            HStack {
              Label {
                title.foregroundStyle(.primary)
              } icon: {
                WidgetIcon(widget: entry.widget).foregroundStyle(.tint)
              }
              Spacer(minLength: 4)
              EntryValue(name: entry.name)
            }.contentShape(Rectangle())
          }.buttonStyle(.plain)
        }
      }
    }
    .listStyle(.plain)
    .font(.subheadline)
    .scrollDismissesKeyboard(.immediately)
    .searchable(text: $search, prompt: "Search entries")
    .sheet(item: $details) { entry in EntryDetails(path: entry.name) }
    .overlay {
      if renderer.loading {
        ProgressView()
      } else if !search.isEmpty && renderer.tree?.matching(search).isEmpty != false {
        ContentUnavailableView.search(text: search)
      } else if renderer.tree?.entries.isEmpty != false {
        if let live = renderer.live, !live.hidden, live.status != "disconnected" {
          ContentUnavailableView {
            Label("Waiting for data", systemImage: "antenna.radiowaves.left.and.right")
          } description: {
            Text(
              live.remote
                ? "A teammate needs to connect directly to this robot and share live data."
                : "Check the server address and local network access in Settings.")
          } actions: {
            Button("Disconnect") { renderer.sourceAction(.disconnect, live) }
          }
        } else {
          ContentUnavailableView(
            renderer.sources.allSatisfy(\.hidden) ? "All sources hidden" : "No entries yet", systemImage: "list.bullet")
        }
      }
    }
    .safeAreaInset(edge: .bottom, spacing: 0) { EntryCursor(renderer: renderer) }
    .navigationTitle("Entries").navigationBarTitleDisplayMode(.inline)
  }
}

private let folderColors: [Color] = [.blue, .orange, .green, .red, .purple, .brown, .pink, .gray, .yellow, .cyan]
private func folderColor(_ index: Int?) -> Color {
  guard let index, folderColors.indices.contains(index) else { return .accentColor }
  return folderColors[index]
}

struct DashboardMenu: View {
  @Environment(Cloud.self) private var cloud
  let row: DashboardRow
  let open: (String) -> Void
  var edit: (() -> Void)? = nil
  var editEntries: (() -> Void)? = nil
  @State private var rename = false
  @State private var name = ""
  @State private var confirm = false
  @State private var sharing = false
  @State private var team = ""
  @Environment(\.studioPage) private var page
  private var rows: [DashboardRow] { (cloud.state?.dashboards ?? []).filter { $0.scope == row.scope } }

  @Environment(Renderer.self) private var renderer
  private var missing: Int {
    guard let tree = renderer.tree else { return 0 }
    let computed = Set((row.computed ?? []).map(\.name))
    return Set(
      (row.panes ?? []).flatMap { panel in
        panel.entries.filter {
          !computed.contains($0) && !tree.accepts(Entry(name: $0, widget: panel.type ?? ""), widget: panel.type ?? "")
        }
      }
    ).count
  }
  var collapsed = false
  var activate: (() -> Void)?
  @ViewBuilder private var actions: some View {
    if let editEntries { Button("Edit entries", systemImage: "list.bullet.indent", action: editEntries) }
    if let edit { Button("Edit dashboard", systemImage: "rectangle.split.2x1", action: edit) }
    if !row.folder || row.hasDashboards == true {
      Button(
        row.folder
          ? (row.locked == true ? "Unlock dashboards" : "Lock dashboards")
          : (row.locked == true ? "Unlock dashboard" : "Lock dashboard"),
        systemImage: row.locked == true ? "lock.open" : "lock"
      ) {
        cloud.change("lock", row, value: row.locked == true ? "false" : "true")
      }
    }
    if !row.folder {
      Button("Duplicate", systemImage: "plus.square.on.square") { cloud.change("duplicate", row, open: open) }
    }
    if row.shared {
      if !row.folder, row.scope?.hasPrefix("cloud:") == true,
        let url = URL(string: "https://doglog.studio/shared/" + row.id)
      {
        ShareLink(item: url) { Label("Share link", systemImage: "square.and.arrow.up") }
      }
      Button("Stop sharing", systemImage: "person.crop.circle.badge.minus", role: .destructive) { sharing = true }
    } else if let id = cloud.state?.shareScope {
      Button(id.hasPrefix("robot:") ? "Share on robot" : "Share with team", systemImage: "person.2") {
        team = id
        sharing = true
      }
    } else {
      Button("Share with team", systemImage: "person.2") { page.wrappedValue = .cloud }
    }
    if row.folder {
      Menu("Color", systemImage: "paintpalette") {
        Button("Default") { cloud.change("color", row) }
        ForEach(folderColors.indices, id: \.self) { index in
          Button {
            cloud.change("color", row, extra: ["color": index])
          } label: {
            Label("Color \(index+1)", systemImage: "circle.fill").tint(folderColors[index])
          }
        }
      }
    }
    if row.folder || row.locked != true {
      Button("Rename…", systemImage: "pencil") {
        name = row.folder ? row.title : row.name ?? ""
        rename = true
      }
    }
    Menu("Move to", systemImage: "folder") {
      Button(row.shared ? "Shared" : "Dashboards") { cloud.change("move", row) }
      ForEach(rows.filter { $0.folder && $0.id != row.id }) { folder in
        Button(folder.title) { cloud.change("move", row, extra: ["parent": folder.id]) }
      }
    }
    Button(row.folder ? "Close folder" : "Close", systemImage: "xmark", role: .destructive) {
      confirm = true
    }

  }
  var body: some View {
    HStack {
      if let activate {
        Button {
          activate()
        } label: {
          HStack {
            Label {
              VStack(alignment: .leading) {
                Text(row.title).lineLimit(1)
                let count = missing
                if count > 0 {
                  Text(count == 1 ? "1 missing entry" : "\(count) missing entries").font(.caption).foregroundStyle(
                    .secondary)
                }
              }
            } icon: {
              if row.folder {
                Image(systemName: collapsed ? "folder" : "folder.fill").foregroundStyle(
                  folderColor(row.color))
              } else {
                WidgetIcon(widget: row.mainWidget)
              }
            }
            Spacer()
            if !row.folder && row.locked == true { Image(systemName: "lock") }
          }.contentShape(Rectangle())
        }.buttonStyle(.plain)
      }
      Menu {
        actions
      } label: {
        Image(systemName: "ellipsis").frame(width: 44, height: 44).contentShape(Rectangle())
      }.buttonStyle(.plain).accessibilityLabel("Actions for \(row.title)")
    }
    .alert("Rename", isPresented: $rename) {
      TextField(row.folder ? "Folder name" : "Dashboard name", text: $name)
      Button("Save") { cloud.change("rename", row, value: name) }.disabled(row.folder && name.isEmpty)
      Button("Cancel", role: .cancel) {}
    }
    .confirmationDialog("Close \(row.title)?", isPresented: $confirm, titleVisibility: .visible) {
      Button("Close", role: .destructive) { cloud.change("close", row) }
    } message: {
      if row.folder { Text("This closes all dashboards in the folder.") }
      if row.shared { Text("This removes it for everyone with access.") }
    }
    .confirmationDialog(
      row.shared
        ? "Stop sharing \(row.title)?"
        : "Share \(row.title) with \(team.hasPrefix("robot:") ? "everyone on the robot" : cloud.state?.team ?? "your team")?",
      isPresented: $sharing, titleVisibility: .visible
    ) {
      if row.shared {
        Button("Stop sharing", role: .destructive) { cloud.change("unshare", row, open: open) }
      } else {
        Button("Share") { cloud.change("share", row, extra: ["target": team]) }
      }
    } message: {
      Text(
        row.shared
          ? "This removes the shared item for everyone and keeps a local copy."
          : "Everyone with access will see all contents, including notes. Changes sync automatically.")
    }
  }
}
