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
  /// The widget's name in its header, ex. "Controller 1".
  var title: String?
  var widget: String?
  var options: Bool?
  let entries: [String]
  let right: Bool
  let down: Bool
  var needsOverlay: Bool { type == nil || type == "notepad" }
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
  var suggestedName: String? = nil
  var destination: String? = nil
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
  /// Whether no pane was resized.
  var balanced: Bool? = nil
  var notes: String? = nil
  var computed: [Formula]? = nil
  var focus: String? = nil
  /// The pane filling the dashboard where its panes are shown together.
  var zoomed: String? = nil
  var panes: [DashboardPane]? = nil
  func paneTitle(_ panel: DashboardPane) -> String {
    "Pane \((panes?.firstIndex { $0.id == panel.id } ?? 0) + 1) (\(panel.label))"
  }
  var activePane: DashboardPane? { panes?.first { $0.id == focus } ?? panes?.first }
  var shared: Bool { scope != nil }
  /// Along the pane's longer side, or its shorter side when that row or column is full.
  func bestSplit(_ panel: DashboardPane, in size: CGSize) -> String {
    let rect = rects?.first { $0.paneId == panel.id }
    let tall = size.height * (rect?.height ?? 1) > size.width * (rect?.width ?? 1)
    return tall && panel.down || !panel.right ? "column" : "row"
  }
  var folderKey: [String?] { [scope, parent] }
  static func linkID(_ url: URL) -> String? {
    guard url.scheme == "https", url.host == "doglog.studio", url.user == nil, url.password == nil, url.port == nil,
      let match = url.path(percentEncoded: true).wholeMatch(of: /\/shared\/([a-zA-Z0-9]{16})/)
    else { return nil }
    return String(match.1)
  }
  func canMove(to target: Self, in rows: [Self]) -> Bool {
    guard scope == target.scope else { return false }
    var ancestor: Self? = target
    while let item = ancestor {
      if item.id == id { return false }
      ancestor = item.parent.flatMap { parent in rows.first { $0.id == parent && $0.scope == scope } }
    }
    return true
  }
  func destinations(in rows: [Self]) -> [Self] {
    rows.filter { $0.folder && canMove(to: $0, in: rows) }
  }
  func ancestors(in rows: [Self]) -> [String] {
    var ids: [String] = []
    var next = parent
    while let id = next, !ids.contains(id) {
      ids.append(id)
      next = rows.first { $0.id == id && $0.scope == scope }?.parent
    }
    return ids
  }
  /// The closest open dashboard below a closed one in the sidebar, or above it if it was last.
  static func neighbor(of id: String?, before: [String], after: [String]) -> String? {
    guard let id, let index = before.firstIndex(of: id) else { return after.first }
    let open = Set(after)
    return before[index...].first(where: open.contains) ?? before[..<index].last(where: open.contains) ?? after.first
  }
  static func canOpen(_ id: String, in rows: [Self], scope: String?) -> Bool {
    guard let scope, scope.hasPrefix("cloud:") else { return false }
    return rows.contains { !$0.folder && $0.id == id && $0.scope == scope }
  }
}

// The split view reserves a row for tabs above both navigation bars, even when
// the centered tabs fit between the sidebar and the trailing dashboard actions.
private struct DashboardToolbarLayout: UIViewControllerRepresentable {
  final class Controller: UIViewController {
    weak var split: UISplitViewController?

    override func viewDidLayoutSubviews() {
      super.viewDidLayoutSubviews()
      guard let split = splitViewController else { return }
      self.split = split
      for column in split.viewControllers {
        let reserved =
          column.view.safeAreaInsets.top - column.additionalSafeAreaInsets.top - split.view.safeAreaInsets.top
        let inset = -max(0, reserved)
        if column.additionalSafeAreaInsets.top != inset { column.additionalSafeAreaInsets.top = inset }
      }
    }
  }

  func makeUIViewController(context: Context) -> Controller { Controller() }
  func updateUIViewController(_ controller: Controller, context: Context) {}
  static func dismantleUIViewController(_ controller: Controller, coordinator: ()) {
    for column in controller.split?.viewControllers ?? [] { column.additionalSafeAreaInsets.top = 0 }
  }
}

struct Dashboards<Actions: View>: View {
  @Environment(Cloud.self) private var cloud
  let renderer: Renderer
  @Environment(\.horizontalSizeClass) private var sizeClass
  @Binding var selection: String?
  @Binding var compactColumn: NavigationSplitViewColumn
  @Binding var showingCommands: Bool
  let wide: Bool
  @Binding var sharingToolbar: Bool
  @Binding var browsingEntries: Bool
  let openLog: () -> Void
  let connect: () -> Void
  /// Pass false to leave out the actions that already have their own buttons.
  @ViewBuilder let sourceActions: (_ primary: Bool) -> Actions
  @State private var reveal: String?
  @Environment(\.tabBarPlacement) private var tabBarPlacement
  // Reserve space for the four centered tabs and a gap on each side.
  @ScaledMetric private var tabWidth: CGFloat = 440
  @ScaledMetric private var sidebarWidth: CGFloat = 340
  @State private var columnWidth: CGFloat = 0
  @State private var windowSize: CGSize = .zero
  private var sharesRow: Bool {
    wide && tabBarPlacement == .topBar && windowSize.width > windowSize.height
      && windowSize.width >= 2 * max(340, columnWidth) + tabWidth
  }
  @State private var collapsed = Set<String>()
  @State private var folderName = ""
  @State private var newFolder = false
  @State private var folderScope: String?
  @State private var draggingLocal = false
  @State private var share: DashboardShare?
  private var preferences = Preferences()

  private var rows: [DashboardRow] { cloud.state?.dashboards ?? (cloud.failed ? [] : cloud.dashboardPreview) }
  private func open(_ id: String) {
    browsingEntries = false
    select(id)
  }

  private func select(_ id: String) {
    selection = id
    compactColumn = .detail
  }

  private var showingList: Bool { sizeClass == .compact && compactColumn != .detail }

  /// Selecting a dashboard in a compact window also opens it, so the list keeps its place and this one is next.
  @State private var next: String?
  private func selectAvailable(_ id: String?) {
    next = id
    selection = showingList ? nil : id
  }

  private var selectedRow: DashboardRow? { rows.first { $0.id == selection } }

  @Environment(\.studioPage) private var page

  @FocusedValue(\.noteFocus) private var noteFocus

  private var detail: some View {
    Group {
      if cloud.state == nil && !cloud.failed && rows.first(where: { $0.id == selection })?.panes == nil {
        ProgressView()
      } else if !cloud.failed, !rows.isEmpty, let selection {
        viewer(selection)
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
            Menu("Add a source", systemImage: "folder.badge.plus") { sourceActions(true) }.disabled(cloud.state == nil)
          } else {
            Button("Browse entries", systemImage: "magnifyingglass") { browsingEntries.toggle() }.disabled(
              cloud.state == nil)
          }
        }
      }
    }
  }

  var body: some View {
    NavigationSplitView(preferredCompactColumn: $compactColumn) {
      sidebar
        .onGeometryChange(for: CGFloat.self) {
          $0.size.width
        } action: {
          columnWidth = $0
        }
        .navigationSplitViewColumnWidth(min: 240, ideal: min(400, sidebarWidth), max: 440)
    } detail: {
      NavigationStack {
        detail.background {
          if sharesRow {
            DashboardToolbarLayout()
          }
        }
      }
    }
    .navigationSplitViewStyle(.balanced)
    .onChange(of: sharesRow, initial: true) { sharingToolbar = sharesRow }
    .onGeometryChange(for: CGSize.self) {
      $0.size
    } action: {
      windowSize = $0
    }
    .toolbar(sizeClass == .compact && compactColumn == .detail ? .hidden : .automatic, for: .tabBar)
    .onChange(of: page.wrappedValue) { _, _ in browsingEntries = false }
    .sheet(isPresented: $browsingEntries, onDismiss: { reveal = nil }) {
      NavigationStack {
        EntryBrowser(
          renderer: renderer, dashboard: rows.first { $0.id == selection }, wide: wide, open: select, reveal: reveal
        )
        .toolbar {
          ToolbarItem(placement: .confirmationAction) {
            Button("Done") { browsingEntries = false }
          }
        }
      }
    }
    .onChange(of: renderer.sources.isEmpty) { if renderer.sources.isEmpty { browsingEntries = false } }
    .onChange(of: rows.filter { !$0.folder }.map(\.id), initial: true) { previous, ids in
      let current = selection ?? next
      if !ids.contains(current ?? "") {
        selectAvailable(DashboardRow.neighbor(of: current, before: previous, after: ids))
      }
    }
    .onChange(of: showingList) { _, showing in
      if !showing && selection == nil { selection = next }
    }
    // A new dashboard can be selected before its row arrives.
    .onChange(of: selectedRow?.id) {
      if let selectedRow { collapsed.subtract(selectedRow.ancestors(in: rows)) }
    }
  }

  @ViewBuilder private func viewer(_ id: String) -> some View {
    if let dashboard = rows.first(where: { $0.id == id }) {
      DashboardViewer(dashboard: dashboard, open: open, wide: wide, openLog: openLog) { path in
        reveal = path
        browsingEntries = true
      }.id(id)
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
      .safeAreaInset(edge: .bottom) { if cloud.failed { Button("Reload dashboards") { cloud.start() } } }
  }

  private func hiddenRows(_ rows: [DashboardRow]) -> Set<String> {
    var hidden = Set<String>()
    for row in rows {
      if let parent = row.parent, collapsed.contains(parent) || hidden.contains(parent) {
        hidden.insert(row.id)
      }
    }
    return hidden
  }

  private var browser: some View {
    let items = rows
    let selected = Binding(get: { selection }, set: { if let id = $0 { open(id) } })
    return List(selection: sizeClass == .regular ? selected : nil) {
      SourceList(renderer: renderer, openLog: openLog, connect: connect, sourceActions: sourceActions)
      section(items.filter(\.shared), shared: true)
      section(items.filter { !$0.shared }, shared: false)
    }
    .listStyle(.sidebar)
    .animation(.easeInOut(duration: 0.3), value: collapsed)
    .environment(\.defaultMinListRowHeight, 0)
    .navigationTitle("Dashboards")
    .modifier(ShareConfirmation(share: $share))
    .allowsHitTesting(!renderer.busy)
  }

  @ViewBuilder private func section(_ items: [DashboardRow], shared: Bool)
    -> some View
  {
    let sharing = draggingLocal && cloud.state?.shareScope != nil
    if !items.isEmpty || (shared && sharing) {
      let hidden = hiddenRows(items)
      let groups = Dictionary(grouping: items, by: \.folderKey)
      Section {
        if items.isEmpty {
          Text("Drop here to share")
            .foregroundStyle(.secondary)
            .frame(maxWidth: .infinity, alignment: .leading)
            .overlay { target(nil, shared: true).padding(.vertical, -10) }
        }
        ForEach(items) { row in
          let isHidden = hidden.contains(row.id)

          FolderReveal(progress: isHidden ? 0 : 1) {
            DashboardMenu(
              row: row, open: open, selection: selection, collapsed: collapsed.contains(row.id),
              expand: { collapsed.remove(row.id) }, activate: { activate(row) }
            )
            .overlay {
              if cloud.state != nil && (items.count > 1 || (!shared && cloud.state?.shareScope != nil)) {
                target(row, shared: row.shared).padding(.trailing, 44)
              }
            }
            .padding(.leading, CGFloat(min(7, row.depth) * 16))
            .padding(.compactRow)
          }
          // Keep the text baselines inside the shrinking row so List can collapse it completely.
          .alignmentGuide(.firstTextBaseline) { $0.height / 2 }
          .alignmentGuide(.lastTextBaseline) { $0.height / 2 }
          .allowsHitTesting(!isHidden)
          .clipped()
          .listRowInsets(EdgeInsets())
          .listRowSeparator(isHidden ? .hidden : .automatic)
          .tag(row.id)
          .selectionDisabled(row.folder || isHidden)
          .accessibilityHidden(isHidden)
          .accessibilityActions {
            if cloud.state != nil, let siblings = groups[row.folderKey],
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
        if shared || sharing || rows.contains(where: \.shared) {
          Text(shared ? "Shared" : "Local").frame(maxWidth: .infinity, alignment: .leading)
            .overlay {
              if cloud.state != nil { target(nil, shared: shared).padding(.vertical, -6) }
            }
        }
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
      row: row, shared: shared, rows: rows, activate: activate, expand: { collapsed.remove($0) }, move: move,
      draggingLocal: $draggingLocal, shareScope: cloud.state?.shareScope, share: { share = $0 }
    )
    .accessibilityHidden(true)
  }
}

/// Animate the space the row occupies while keeping its contents full size against the bottom edge.
private struct FolderReveal: Layout {
  var progress: CGFloat

  var animatableData: CGFloat {
    get { progress }
    set { progress = newValue }
  }

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let size = subviews[0].sizeThatFits(ProposedViewSize(width: proposal.width, height: nil))
    return CGSize(width: size.width, height: size.height * progress)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    subviews[0].place(
      at: CGPoint(x: bounds.minX, y: bounds.maxY), anchor: .bottomLeading,
      proposal: ProposedViewSize(width: bounds.width, height: nil))
  }
}

private struct DashboardTarget: UIViewRepresentable {
  let row: DashboardRow?
  let shared: Bool
  let rows: [DashboardRow]
  let activate: (DashboardRow) -> Void
  let expand: (String) -> Void
  let move: (DashboardRow, String?, String?) -> Void
  @Binding var draggingLocal: Bool
  let shareScope: String?
  let share: (DashboardShare) -> Void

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

    func dragInteraction(_ interaction: UIDragInteraction, sessionWillBegin session: UIDragSession) {
      target.draggingLocal = target.row?.shared == false
    }

    func dragInteraction(
      _ interaction: UIDragInteraction, session: UIDragSession, didEndWith operation: UIDropOperation
    ) {
      target.draggingLocal = false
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
      guard let row = session.items.first?.localObject as? DashboardRow,
        target.rows.contains(where: { $0.id == row.id && $0.scope == row.scope })
      else { return nil }
      if row.shared != target.shared {
        return target.shared && target.row == nil && target.shareScope != nil ? row : nil
      }
      guard let destination = target.row else { return row.parent == nil ? nil : row }
      return row.canMove(to: destination, in: target.rows) ? row : nil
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
      if !row.shared, target.shared, let scope = target.shareScope {
        target.share(DashboardShare(row: row, scope: scope))
      } else if let destination = target.row, position != .inside {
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

struct EntryChange: Equatable {
  let name: String
  let checked: Bool
  var dashboardID: String?

  func applied(to dashboard: DashboardRow?) -> Bool {
    guard let dashboard, dashboard.id == dashboardID, let panel = dashboard.activePane else { return false }
    return panel.entries.contains(name) == checked
  }
}

private struct EntryBrowser: View {
  @Environment(\.dynamicTypeSize) private var typeSize
  let renderer: Renderer
  let dashboard: DashboardRow?
  let wide: Bool
  let open: (String) -> Void
  @State var reveal: String?
  @Environment(Cloud.self) private var cloud
  @State private var search = ""
  @State private var metadata: EntryMetadata?
  @State private var pending: EntryChange?
  @State private var computedTree: EntryTree?
  private var tree: EntryTree? { computedTree ?? renderer.tree }
  private var panel: DashboardPane? { dashboard?.activePane }
  private var locked: Bool { dashboard?.locked == true }
  private var availableReveal: String? { reveal.flatMap { tree?.compatible[$0] == nil ? nil : $0 } }
  private var selected: [Entry] {
    (panel?.entries ?? []).map { Entry(name: $0, widget: panel?.type ?? "") }
  }

  private struct Source: Equatable {
    let tree: ObjectIdentifier?
    let dashboard: String?
    let formulas: [Formula]?
  }

  var body: some View {
    ScrollViewReader { proxy in
      List {
        if let tree {
          let folders = selected.filter { $0.name.hasSuffix("/*") }
          if !folders.isEmpty && search.isEmpty {
            Section("Tuned folders") {
              ForEach(folders) { entry in
                row(entry, title: Text(entry.name.dropLast(2)), tree: tree, available: false)
                  .listRowInsets(.compactRow)
              }
            }
          }
          let unavailable = selected.filter { tree.compatible[$0.name] == nil && !$0.name.hasSuffix("/*") }
          if !unavailable.isEmpty && search.isEmpty {
            Section("Unavailable in this log") {
              ForEach(unavailable) { entry in
                row(entry, title: Text(entry.name), tree: tree, available: false)
                  .listRowInsets(.compactRow)
              }
            }
          }
          EntryRows(
            tree: tree, sections: tree.matching(search), defaults: tree.expanded(for: selected), search: search,
            selected: selected, reveal: availableReveal, openDashboard: open, groupActions: groupActions(tree),
            metadata: $metadata
          ) { entry, title in
            row(entry, title: title, tree: tree)
              .listRowBackground(reveal == entry.name ? Color.accentColor.opacity(0.2) : nil)
          }
        }
      }
      .task(id: availableReveal) {
        guard let reveal = availableReveal else { return }
        await Task.yield()
        proxy.scrollTo("entry:" + reveal, anchor: .center)
        try? await Task.sleep(for: .milliseconds(1500))
        if !Task.isCancelled { self.reveal = nil }
      }
    }
    .task(
      id: Source(
        tree: renderer.tree.map(ObjectIdentifier.init), dashboard: dashboard?.id, formulas: dashboard?.computed)
    ) {
      computedTree = nil
      guard dashboard?.computed?.isEmpty == false else { return }
      do {
        let entries = try await renderer.pickerTree()
        if !Task.isCancelled { computedTree = entries }
      } catch { cloud.report(error) }
    }
    .onChange(of: pending?.applied(to: dashboard) == true) { _, applied in
      if applied { pending = nil }
    }
    .onChange(of: panel?.id) {
      if let dashboard, let panel {
        AccessibilityNotification.Announcement(dashboard.paneTitle(panel)).post()
      }
    }
    .listStyle(.plain)
    .font(.subheadline)
    .scrollDismissesKeyboard(.immediately)
    .searchable(text: $search, prompt: "Search entries")
    .sheet(item: $metadata) { EntryDetails(metadata: $0) }
    .safeAreaInset(edge: .top, spacing: 0) { target }
    .disabled(pending != nil)
    .overlay {
      if renderer.loading {
        ProgressView()
      } else if !search.isEmpty && tree?.matching(search).isEmpty != false {
        ContentUnavailableView.search(text: search)
      } else if tree?.entries.isEmpty != false && selected.isEmpty {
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

  private var target: some View {
    HStack {
      if let dashboard, let panel {
        VStack(alignment: .leading) {
          Text(dashboard.title).font(.headline).lineLimit(1)
          if let panels = dashboard.panes, panels.count > 1 {
            Menu {
              ForEach(panels) { item in
                Button(dashboard.paneTitle(item)) { cloud.change(wide ? "select" : "focus", dashboard, pane: item.id) }
                  .disabled(item.id == panel.id)
              }
            } label: {
              HStack(spacing: 6) {
                Text(dashboard.paneTitle(panel))
                Image(systemName: "chevron.up.chevron.down").font(.caption.bold())
              }
            }.accessibilityHint("Select a pane")
          } else {
            Text(dashboard.paneTitle(panel)).foregroundStyle(.secondary)
          }
        }
        Spacer()
        if locked {
          Button("Unlock", systemImage: "lock.open") { cloud.change("lock", dashboard, value: "false") }
        } else {
          Button("Undo", systemImage: "arrow.uturn.backward") { cloud.change("undo", dashboard) }
            .labelStyle(.iconOnly).frame(minWidth: 44, minHeight: 44).disabled(dashboard.undo != true)
        }
      } else {
        Label("New dashboard", systemImage: "plus.rectangle")
        Spacer()
      }
    }.font(.subheadline).padding(.horizontal).padding(.vertical, 4).background(.bar)
  }

  private func groupActions(_ tree: EntryTree) -> EntryGroupActions? {
    guard !locked else { return nil }
    return EntryGroupActions(
      type: panel?.type, bound: Set(panel?.entries ?? []),
      toggle: { entries, checked in
        let group = entries.map {
          ["name": $0.name, "widget": $0.widget, "compatible": tree.compatible[$0.name] ?? []] as [String: Any]
        }
        cloud.change(
          "toggleGroup", dashboard, pane: panel?.id ?? "", extra: ["group": group, "checked": checked], open: open)
      },
      tune: { path in cloud.change("tuneFolder", dashboard, pane: panel?.id ?? "", value: path, open: open) })
  }

  private func row(_ entry: Entry, title: Text, tree: EntryTree, available: Bool = true) -> some View {
    let checked = panel?.entries.contains(entry.name) == true
    let label = VStack(alignment: .leading, spacing: 2) {
      title.foregroundStyle(.primary)
      if let sources = tree.sources[entry.name] {
        Text("Only in \(sources.joined(separator: ", "))").font(.caption).foregroundStyle(.secondary).lineLimit(1)
      }
    }
    return Button {
      guard pending == nil else { return }
      pending = EntryChange(name: entry.name, checked: !checked)
      cloud.change(
        "toggleEntry", dashboard, pane: panel?.id ?? "", value: entry.widget, entries: [entry.name],
        extra: ["compatible": tree.compatible[entry.name] ?? [], "checked": !checked],
        open: { id in
          pending?.dashboardID = id
          open(id)
        },
        completion: { success in if !success { pending = nil } })
    } label: {
      HStack {
        Image(systemName: checked ? "checkmark.circle.fill" : "circle")
          .foregroundStyle(checked ? Color.accentColor : .secondary)
        if typeSize.isAccessibilitySize {
          VStack(alignment: .leading, spacing: 2) {
            label
            if available { EntryValue(name: entry.name) }
          }.padding(.vertical, 4)
          Spacer(minLength: 0)
        } else {
          label
          Spacer(minLength: 4)
          if available { EntryValue(name: entry.name) }
        }
      }.frame(minHeight: 44).contentShape(Rectangle())
    }.buttonStyle(.plain).disabled(locked).accessibilityAddTraits(checked ? .isSelected : [])
  }
}

private let folderColors: [(name: String, color: Color)] = [
  ("Blue", .blue), ("Orange", .orange), ("Green", .green), ("Red", .red), ("Purple", .purple),
  ("Brown", .brown), ("Pink", .pink), ("Gray", .gray), ("Yellow", .yellow), ("Cyan", .cyan),
]
private func folderColor(_ index: Int?) -> Color {
  guard let index, folderColors.indices.contains(index) else { return .accentColor }
  return folderColors[index].color
}

private struct DashboardShare {
  let row: DashboardRow
  let scope: String
}

private struct ShareConfirmation: ViewModifier {
  @Environment(Cloud.self) private var cloud
  @Binding var share: DashboardShare?

  func body(content: Content) -> some View {
    let recipient =
      share?.scope.hasPrefix("robot:") == true ? "everyone on the robot" : cloud.state?.team ?? "your team"
    content.confirmationDialog(
      "Share \(share?.row.title ?? "") with \(recipient)?",
      isPresented: Binding(get: { share != nil }, set: { if !$0 { share = nil } }),
      titleVisibility: .visible, presenting: share
    ) { request in
      Button("Share") { cloud.change("share", request.row, extra: ["target": request.scope]) }
    } message: { _ in
      Text("All contents, including notes, sync automatically.")
    }
    .onChange(of: cloud.state?.shareScope) { share = nil }
  }
}

struct CloseConfirmation: ViewModifier {
  @Environment(Cloud.self) private var cloud
  @Binding var closing: DashboardRow?

  func body(content: Content) -> some View {
    content.confirmationDialog(
      "Close \(closing?.title ?? "")?",
      isPresented: Binding(get: { closing != nil }, set: { if !$0 { closing = nil } }),
      titleVisibility: .visible, presenting: closing
    ) { row in
      Button("Close", role: .destructive) { cloud.change("close", row) }
    } message: { row in
      if row.folder { Text("This closes all dashboards in the folder.") }
      if row.shared { Text("This removes it for everyone with access.") }
    }
  }
}

struct NewFolderPrompt: ViewModifier {
  @Environment(Cloud.self) private var cloud
  /// The dashboard to put in the folder
  @Binding var dashboard: DashboardRow?
  @State private var name = ""

  func body(content: Content) -> some View {
    content.alert(
      "New folder with dashboard",
      isPresented: Binding(get: { dashboard != nil }, set: { if !$0 { dashboard = nil } }), presenting: dashboard
    ) { row in
      TextField("Folder name", text: $name)
      Button("Create") { cloud.change("folderWith", row, value: name) }.disabled(name.isEmpty)
      Button("Cancel", role: .cancel) {}
    }
    .onChange(of: dashboard?.id) { if dashboard != nil { name = "" } }
  }
}

struct DashboardMenu: View {
  @Environment(Cloud.self) private var cloud
  let row: DashboardRow
  let open: (String) -> Void
  /// The dashboard that's shown
  let selection: String?
  var splitLayout = false
  var resize: (() -> Void)?
  @State private var formula: Formula?
  var editEntries: (() -> Void)? = nil
  @State private var rename = false
  @State private var name = ""
  @State private var closing: DashboardRow?
  @State private var grouping: DashboardRow?
  @State private var stopSharing = false
  @State private var newFolder = false
  @State private var share: DashboardShare?
  @Environment(\.studioPage) private var page
  @Environment(\.dynamicTypeSize) private var typeSize

  var collapsed = false
  var expand: () -> Void = {}
  var activate: (() -> Void)?
  @ViewBuilder private var actions: some View {
    if let editEntries, let panel = row.activePane, row.locked != true || splitLayout && row.panes?.count ?? 0 > 1 {
      Section(row.paneTitle(panel)) {
        if splitLayout, let panels = row.panes, panels.count > 1 {
          Menu("Select pane", systemImage: "rectangle.split.2x1") {
            ForEach(panels) { item in
              Button(row.paneTitle(item)) { cloud.change("select", row, pane: item.id) }
                .disabled(item.id == panel.id)
            }
          }
          let zoomed = row.zoomed == panel.id
          Button(
            zoomed ? "Restore pane" : "Zoom pane",
            systemImage: zoomed ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right"
          ) { cloud.change("zoom", row, pane: panel.id) }
        }
        if row.locked != true {
          PaneActions(row: row, panel: panel, splitLayout: splitLayout, editEntries: editEntries)
        }
      }
    }
    if editEntries != nil, row.locked != true {
      if let resize { Button("Resize panes", systemImage: "arrow.left.and.right", action: resize) }
      ControlGroup {
        Button("Undo", systemImage: "arrow.uturn.backward") { cloud.change("undo", row) }.disabled(row.undo != true)
        Button("Redo", systemImage: "arrow.uturn.forward") { cloud.change("redo", row) }.disabled(row.redo != true)
      }
    }
    if editEntries != nil {
      if row.locked == true { lockAction }
      Menu("Dashboard", systemImage: "square.grid.2x2") {
        if row.locked != true {
          Menu("Computed entries", systemImage: "function") {
            ForEach(row.computed ?? []) { entry in Button(entry.name) { formula = entry } }
            Button("New computed entry…", systemImage: "plus") { formula = Formula(name: "", formula: "") }
          }
          lockAction
        }
        managementActions
      }
    } else {
      lockAction
      managementActions
    }
  }

  @ViewBuilder private var lockAction: some View {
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
  }

  @ViewBuilder private var managementActions: some View {
    if !row.folder {
      Button("Duplicate", systemImage: "plus.square.on.square") { cloud.change("duplicate", row, open: open) }
    }
    if row.shared {
      if !row.folder, row.scope?.hasPrefix("cloud:") == true,
        let url = URL(string: "https://doglog.studio/shared/" + row.id)
      {
        ShareLink(item: url) { Label("Share link", systemImage: "square.and.arrow.up") }
      }
      Button("Stop sharing", systemImage: "person.crop.circle.badge.minus", role: .destructive) { stopSharing = true }
    } else if let id = cloud.state?.shareScope {
      Button(id.hasPrefix("robot:") ? "Share on robot" : "Share with team", systemImage: "person.2") {
        share = DashboardShare(row: row, scope: id)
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
            Label(folderColors[index].name, systemImage: "circle.fill").tint(folderColors[index].color)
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
    if row.folder {
      if row.scope?.hasPrefix("guest:") != true {
        Button("New dashboard", systemImage: "rectangle.grid.2x2") {
          cloud.change("create", row, extra: ["parent": row.id], open: open)
        }
      }
      Button("New folder…", systemImage: "folder.badge.plus") {
        name = ""
        newFolder = true
      }
    }
    if !row.folder {
      Button("New folder with dashboard…", systemImage: "folder.badge.plus") { grouping = row }
    }
    Menu("Move to", systemImage: "folder") {
      Button("Top level") { cloud.change("move", row) }.disabled(row.parent == nil)
      ForEach(row.destinations(in: cloud.state?.dashboards ?? [])) { folder in
        Button(folder.destination ?? folder.title, systemImage: "folder") {
          cloud.change("move", row, extra: ["parent": folder.id])
        }.disabled(folder.id == row.parent)
      }
    }
    if row.folder {
      Button("Ungroup dashboards", systemImage: "folder.badge.minus") { cloud.change("ungroup", row) }
    }
    Button(row.folder ? "Close folder" : "Close dashboard", systemImage: "xmark", role: .destructive) {
      if row.shared { closing = row } else { cloud.change("close", row) }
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
              Text(row.title).lineLimit(typeSize.isAccessibilitySize ? nil : 1)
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
          }.frame(minHeight: 44).contentShape(Rectangle())
        }.buttonStyle(.plain)
      }
      Menu {
        actions
      } label: {
        Image(systemName: "ellipsis").frame(width: 44, height: 44).contentShape(Rectangle())
      }.buttonStyle(.plain).accessibilityLabel("Actions for \(row.title)")
        .disabled(cloud.state == nil)
    }
    .contextMenu { if activate != nil && cloud.state != nil { actions } }
    .sheet(item: $formula) { item in FormulaEditor(dashboard: row, initial: item) }
    .alert("Rename", isPresented: $rename) {
      TextField(row.folder ? "Folder name" : row.suggestedName ?? "Dashboard name", text: $name)
      Button("Save") { cloud.change("rename", row, value: name) }.disabled(row.folder && name.isEmpty)
      Button("Cancel", role: .cancel) {}
    }
    .alert("New folder", isPresented: $newFolder) {
      TextField("Folder name", text: $name)
      Button("Create") {
        cloud.change("folder", row, value: name, extra: ["parent": row.id], open: { _ in expand() })
      }.disabled(name.isEmpty)
      Button("Cancel", role: .cancel) {}
    }
    .modifier(NewFolderPrompt(dashboard: $grouping))
    .modifier(CloseConfirmation(closing: $closing))
    .modifier(ShareConfirmation(share: $share))
    .confirmationDialog("Stop sharing \(row.title)?", isPresented: $stopSharing, titleVisibility: .visible) {
      Button("Stop sharing", role: .destructive) {
        // A private copy replaces each dashboard. Keep showing the one that was open.
        let shown = selection
        cloud.change(
          "unshare", row, extra: ["target": shown ?? ""], open: row.folder || shown == row.id ? open : nil)
      }
    } message: {
      Text("Everyone loses access to the shared copy. You keep a local copy.")
    }
  }
}
