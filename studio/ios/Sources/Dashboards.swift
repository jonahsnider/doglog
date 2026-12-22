import SwiftUI

struct WidgetChoice: Decodable, Identifiable {
  let id: String
  let name: String
  let entries: Bool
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
  var label: String { type?.capitalized ?? "Empty pane" }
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

struct Dashboards<Welcome: View, Actions: View>: View {
  @Environment(Cloud.self) private var cloud
  let renderer: Renderer
  @Binding var path: [String]
  @ViewBuilder let welcome: () -> Welcome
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
    searching = false
    search = ""
    path = [id]
  }

  @State private var wide = false
  var body: some View {
    Group {
      if wide {
        NavigationSplitView {
          sidebar.navigationSplitViewColumnWidth(min: 270, ideal: 310, max: 380)
        } detail: {
          if let id = path.last {
            viewer(id)
          } else if renderer.sources.isEmpty {
            welcome()
          } else {
            ContentUnavailableView("Select a dashboard or entry", systemImage: "rectangle.grid.2x2")
          }
        }.navigationSplitViewStyle(.balanced)
      } else {
        NavigationStack(path: $path) {
          sidebar.navigationDestination(for: String.self) { id in viewer(id) }
        }
      }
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
    Group {
      if !wide, renderer.sources.isEmpty, !renderer.busy,
        let state = cloud.state, !state.signedIn || state.ready, state.dashboards.isEmpty
      {
        welcome()
      } else {
        browser
      }
    }
    .overlay {
      if renderer.loading {
        ProgressView().padding().background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12))
      }
    }
    .toolbar {
      ToolbarItem(placement: .topBarTrailing) {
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
    .onAppear { renderer.updateOptions(preferences.options) }
    .onChange(of: renderer.sources.count) { before, after in
      if after > before {
        searching = false
        search = ""
      }
    }
    .onChange(of: rows.map(\.id)) { _, ids in
      if let id = path.last, id != "preview", !ids.contains(id) { path = [] }
    }
    .onChange(of: path) { _, next in if next.isEmpty { preview = nil } }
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
    return List {
      if search.isEmpty {
        if !renderer.sources.isEmpty {
          SourceList(renderer: renderer)
          if renderer.tree?.entries.isEmpty == true {
            if let live = renderer.live, !live.hidden, live.status != "disconnected" {
              ContentUnavailableView {
                Label("Waiting for data", systemImage: "antenna.radiowaves.left.and.right")
              } description: {
                if live.remote {
                  Text("A teammate needs to connect directly to this robot and share live data.")
                } else {
                  Text("Check the server address and local network access in Settings.")
                }
              } actions: {
                Button("Disconnect") { renderer.sourceAction(.disconnect, live) }
              }
            } else {
              Text(renderer.sources.allSatisfy(\.hidden) ? "All sources hidden" : "No entries yet.").foregroundStyle(
                .secondary)
            }
          }
        } else {
          Section("Sources") { sourceActions() }
        }
      }
      section(visible.filter(\.shared), title: "Shared")
      section(visible.filter { !$0.shared }, title: "Dashboards")
      if let tree = renderer.tree {
        EntryRows(
          tree: tree, sections: tree.matching(search), defaults: tree.defaults, search: search, openDashboard: open
        ) { entry, title in
          Button {
            cloud.change("preview", value: entry.widget, entries: [entry.name]) { widget in
              let pane = DashboardPane(
                id: "preview", type: entry.widget, widget: widget, entries: [entry.name], right: false, down: false)
              preview = DashboardRow(
                id: "preview", scope: nil, title: entry.title, folder: false, depth: 0, panes: [pane])
              open("preview")
            }
          } label: {
            HStack {
              Label {
                title.foregroundStyle(.primary)
              } icon: {
                entry.symbol.foregroundStyle(.tint)
              }
              Spacer(minLength: 4)
              EntryValue(name: entry.name)
            }.contentShape(Rectangle())
          }.buttonStyle(.plain)
        }
      }
    }
    .listStyle(.plain).listSectionSpacing(0).environment(\.defaultMinListHeaderHeight, 28).font(.subheadline)
    .safeAreaInset(edge: .bottom, spacing: 0) {
      if !renderer.sources.isEmpty && (!wide || path.isEmpty) { EntryCursor(renderer: renderer) }
    }
    .searchable(
      text: $search, isPresented: $searching, placement: .navigationBarDrawer(displayMode: .always),
      prompt: wide ? "Search" : "Search dashboards and entries"
    )
    .overlay {
      if !search.isEmpty && visible.isEmpty && renderer.tree?.matching(search).isEmpty != false {
        ContentUnavailableView.search(text: search)
      }
    }
    .navigationTitle("DogLog Studio").navigationBarTitleDisplayMode(.inline)
    .allowsHitTesting(!renderer.busy)
  }

  @ViewBuilder private func section(_ items: [DashboardRow], title: String) -> some View {
    if !items.isEmpty {
      Section(title) {
        ForEach(items) { row in
          DashboardMenu(
            row: row, open: open, collapsed: collapsed.contains(row.id),
            activate: {
              if row.folder {
                if !collapsed.insert(row.id).inserted { collapsed.remove(row.id) }
              } else {
                open(row.id)
              }
            }
          ).padding(.leading, search.isEmpty ? CGFloat(min(7, row.depth) * 16) : 0)
            .listRowBackground(wide && path.last == row.id ? Color.accentColor.opacity(0.12) : Color.clear)
        }
      }
    }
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
  @State private var rename = false
  @State private var name = ""
  @State private var confirm = false
  @State private var sharing = false
  @State private var team = ""
  @State private var showCloud = false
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
      Button("Share with team", systemImage: "person.2") { showCloud = true }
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
      let siblings = rows.filter { $0.parent == row.parent }
      if let index = siblings.firstIndex(where: { $0.id == row.id }) {
        Divider()
        if index > 0 {
          Button("Move up", systemImage: "arrow.up") { move(after: index > 1 ? siblings[index - 2].id : nil) }
        }
        if index + 1 < siblings.count {
          Button("Move down", systemImage: "arrow.down") { move(after: siblings[index + 1].id) }
        }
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
                Image(systemName: row.locked == true ? "lock" : "rectangle.grid.2x2").foregroundStyle(.tint)
              }
            }
            Spacer()
          }.contentShape(Rectangle())
        }.buttonStyle(.plain)
          .contextMenu { actions }
      }
      Menu {
        actions
      } label: {
        Image(systemName: "ellipsis").frame(width: 44, height: 44).contentShape(Rectangle())
      }.accessibilityLabel("Actions for \(row.title)")
    }
    .sheet(isPresented: $showCloud) {
      NavigationStack {
        CloudPage().toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { showCloud = false } } }
      }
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

  private func move(after: String?) {
    var data: [String: Any] = [:]
    data["parent"] = row.parent
    data["after"] = after
    cloud.change("move", row, extra: data)
  }
}
