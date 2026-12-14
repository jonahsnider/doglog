import SwiftUI
import WebKit

/// Only layouts are persisted. Logs keep their own data, and a missing binding can resolve in another log.
@MainActor @Observable
final class DashboardLibrary {
  private static let key = "dashboards"
  private(set) var saved: [Dashboard] = []

  init() {
    if let data = UserDefaults.standard.data(forKey: Self.key),
      let dashboards = try? JSONDecoder().decode([Dashboard].self, from: data)
    {
      saved = dashboards
    }
  }

  func save(_ dashboard: Dashboard) {
    if let index = saved.firstIndex(where: { $0.id == dashboard.id }) {
      saved[index] = dashboard
    } else {
      saved.insert(dashboard, at: 0)
    }
    persist()
  }

  func delete(_ dashboard: Dashboard) {
    saved.removeAll { $0.id == dashboard.id }
    persist()
  }

  private func persist() {
    if let data = try? JSONEncoder().encode(saved) {
      UserDefaults.standard.set(data, forKey: Self.key)
    }
  }
}

struct Dashboards: View {
  @Environment(Cloud.self) private var cloud
  let renderer: Renderer
  let library: DashboardLibrary
  private var preferences = Preferences()
  @State private var search = ""
  @State private var searching = false
  @State private var editing: Dashboard?

  var body: some View {
    Group {
      if let tree = renderer.tree {
        browser(tree)
          .toolbar {
            Button("New dashboard", systemImage: "plus") { editing = Dashboard() }
              .disabled(tree.entries.isEmpty || renderer.loading)
              .allowsHitTesting(!renderer.busy)
          }
          .sheet(item: $editing) { dashboard in
            DashboardEditor(
              dashboard: dashboard, tree: tree, isNew: !library.saved.contains { $0.id == dashboard.id },
              save: library.save)
          }
          .disabled(renderer.loading)
          .allowsHitTesting(!renderer.busy)
          .overlay {
            if renderer.loading {
              ProgressView().padding().background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12))
            }
          }
      } else {
        ProgressView("Opening log…")
      }
    }
    .onChange(of: renderer.sources.count) { previous, current in
      if current > previous {
        searching = false
        search = ""
      }
    }
    .navigationTitle("Dashboards")
    .navigationBarTitleDisplayMode(.inline)
    .navigationDestination(for: Dashboard.self) { dashboard in
      Viewer(renderer: renderer, library: library, dashboard: dashboard)
    }
    .environment(renderer)
    .environment(renderer.values)
    .onAppear { renderer.updateOptions(preferences.options) }
  }

  private func browser(_ tree: EntryTree) -> some View {
    let entries = tree.entries
    let filtered = tree.matching(search)
    let shared = (cloud.state?.dashboards ?? []).filter {
      search.isEmpty || $0.title.localizedCaseInsensitiveContains(search)
    }
    let saved = library.saved.filter { search.isEmpty || $0.title.localizedCaseInsensitiveContains(search) }
    let suggested = suggestions(entries).filter { search.isEmpty || $0.title.localizedCaseInsensitiveContains(search) }
    return List {
      if search.isEmpty {
        SourceList(renderer: renderer)
        if tree.entries.isEmpty {
          if let live = renderer.live, !live.hidden && live.status != "disconnected" {
            ContentUnavailableView {
              Label("Waiting for data", systemImage: "antenna.radiowaves.left.and.right")
            } description: {
              Text("Check the server address and local network access in Settings.")
            } actions: {
              Button("Disconnect") { renderer.sourceAction(.disconnect, live) }
            }
          } else {
            ContentUnavailableView(
              renderer.sources.allSatisfy(\.hidden) ? "All sources hidden" : "No entries", systemImage: "tray")
          }
        }
      }
      if !shared.isEmpty && !tree.entries.isEmpty {
        Section("Team dashboards") {
          ForEach(shared) { item in
            NavigationLink {
              TeamViewer(id: item.id, renderer: renderer, library: library)
            } label: {
              Label(item.title, systemImage: "icloud")
            }
          }
        }
      }
      if !saved.isEmpty && !tree.entries.isEmpty {
        Section("Saved") {
          ForEach(saved) { dashboard in
            let missing = dashboard.panels.reduce(0) { total, panel in
              total + panel.entries.count { !tree.accepts($0, widget: panel.widget) }
            }
            NavigationLink(value: dashboard) {
              Label {
                VStack(alignment: .leading) {
                  Text(dashboard.title)
                  if missing > 0 {
                    Text(
                      missing == 1 ? "1 entry unavailable" : "\(missing) entries unavailable"
                    ).font(.caption).foregroundStyle(.secondary)
                  } else {
                    Text(dashboard.panels.count == 1 ? "1 widget" : "\(dashboard.panels.count) widgets")
                      .font(.caption).foregroundStyle(.secondary)
                  }
                }
              } icon: {
                Image(systemName: "rectangle.grid.2x2")
              }
            }
            .swipeActions(allowsFullSwipe: false) {
              Button("Delete", role: .destructive) { library.delete(dashboard) }
              Button("Edit") { editing = dashboard }.tint(.blue)
            }
          }
        }
      }
      if !suggested.isEmpty {
        Section("Suggested") {
          ForEach(suggested, id: \.title) { dashboard in
            NavigationLink(value: dashboard) {
              Label {
                Text(dashboard.title)
              } icon: {
                Entry.symbol(for: dashboard.panels[0].widget)
              }
            }
          }
        }
      }
      EntryRows(
        tree: tree, sections: filtered, defaults: tree.defaults, search: search,
        dashboards: library.saved, edit: { editing = $0 }
      ) { entry, title in
        NavigationLink(value: Dashboard(title: entry.title, panels: [Panel(entries: [entry])])) {
          HStack {
            Label {
              title
            } icon: {
              entry.symbol
            }
            Spacer(minLength: 4)
            EntryValue(name: entry.name)
          }
        }
      }
    }
    .safeAreaInset(edge: .top, spacing: 0) {
      EntryCursor(renderer: renderer)
    }
    .searchable(
      text: $search, isPresented: $searching, placement: .navigationBarDrawer(displayMode: .always),
      prompt: "Search dashboards and entries"
    )
    .overlay {
      if !search.isEmpty && filtered.isEmpty && shared.isEmpty && saved.isEmpty && suggested.isEmpty {
        ContentUnavailableView.search(text: search)
      }
    }
  }

  private func suggestions(_ entries: [Entry]) -> [Dashboard] {
    var result: [Dashboard] = []
    func add(_ title: String, _ widget: String, _ names: [String]) {
      let matching = entries.filter { $0.widget == widget && names.contains($0.name) }
      if !matching.isEmpty { result.append(Dashboard(title: title, panels: [Panel(entries: matching)])) }
    }
    add("Battery voltage", "graph", ["/Robot/SystemStats/BatteryVoltage", "/SystemStats/BatteryVoltage"])
    add("Elevator current", "graph", ["/Robot/Elevator/Left/StatorCurrent", "/Robot/Elevator/Right/StatorCurrent"])
    add("Field", "field", ["/Robot/Localization/EstimatedPose"])
    add("Swerve", "swerve", ["/Robot/Swerve/ModuleStates"])
    add("Console", "console", ["/console", "/messages"])
    return result
  }
}

private final class WidgetChanges: NSObject, WKScriptMessageHandler {
  let update: (UUID, RenderedWidget) -> Void

  init(_ update: @escaping (UUID, RenderedWidget) -> Void) {
    self.update = update
  }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    guard let data = message.body as? [String: Any], let key = data["id"] as? String,
      let id = UUID(uuidString: key), let payload = data["widget"] as? [String: Any],
      let json = try? JSONSerialization.data(withJSONObject: payload),
      let widget = try? JSONDecoder().decode(RenderedWidget.self, from: json)
    else { return }
    update(id, widget)
  }
}

// A rightward graph scrub or field pan would otherwise start a full-screen back swipe.
// Keep the separate screen-edge gesture available.
@available(iOS 26, *)
private struct WidgetNavigation: UIViewControllerRepresentable {
  final class Controller: UIViewController {
    weak var suspended: UIGestureRecognizer?

    override func viewDidAppear(_ animated: Bool) {
      super.viewDidAppear(animated)
      if let gesture = navigationController?.interactiveContentPopGestureRecognizer, gesture.isEnabled {
        suspended = gesture
        gesture.isEnabled = false
      }
    }

    override func viewWillDisappear(_ animated: Bool) {
      super.viewWillDisappear(animated)
      restore()
    }

    func restore() {
      suspended?.isEnabled = true
      suspended = nil
    }
  }

  func makeUIViewController(context: Context) -> Controller { Controller() }
  func updateUIViewController(_ controller: Controller, context: Context) {}
  static func dismantleUIViewController(_ controller: Controller, coordinator: ()) { controller.restore() }
}

private struct TeamViewer: View {
  @Environment(Cloud.self) private var cloud
  let id: String
  let renderer: Renderer
  let library: DashboardLibrary

  var body: some View {
    if let shared = cloud.state?.dashboards.first(where: { $0.id == id }), !shared.panels.isEmpty {
      Viewer(renderer: renderer, library: library, dashboard: shared.dashboard, shared: true)
        .id(shared.panels)
    } else {
      ContentUnavailableView("Team dashboard unavailable", systemImage: "icloud.slash")
    }
  }
}

private struct Viewer: View {
  let renderer: Renderer
  let library: DashboardLibrary
  @State var dashboard: Dashboard
  var shared = false
  private var preferences = Preferences()
  @State private var selected: UUID?
  @State private var loaded = false
  @State private var editing = false
  @State private var picking = false
  @State private var error: String?

  private var saved: Bool { library.saved.contains { $0.id == dashboard.id } }
  private struct Selection: Equatable {
    let id: UUID
    let widget: String
    let entries: [Entry]
  }
  private var panel: Panel { dashboard.panels.first { $0.id == selected } ?? dashboard.panels[0] }

  private func updatePanel(_ entries: [Entry], _ widget: String) {
    guard let index = dashboard.panels.firstIndex(where: { $0.id == panel.id }) else { return }
    dashboard.panels[index].setEntries(entries, widget: widget)
    if saved { library.save(dashboard) }
  }

  @ViewBuilder private var editEntries: some View {
    let related = panel.widget == "graph" ? renderer.tree?.graphSuggestions(for: panel.entries) ?? [] : []
    if related.isEmpty {
      Button("Edit entries", systemImage: "list.bullet.indent") { picking = true }
    } else {
      Menu("Add to graph", systemImage: "plus") {
        Section("Add to graph") {
          ForEach(related) { entry in
            Button(entry.title, systemImage: "plus") { updatePanel(panel.entries + [entry], panel.widget) }
          }
        }
        Button("Edit entries…", systemImage: "list.bullet.indent") { picking = true }
      }
    }
  }

  var body: some View {
    VStack(spacing: 0) {
      if dashboard.panels.count > 1 {
        let picker = Picker("Widget", selection: Binding(get: { panel.id }, set: { selected = $0 })) {
          ForEach(Array(dashboard.panels.enumerated()), id: \.element.id) { index, item in
            let first = item.entries[0]
            let repeated = dashboard.panels.count { $0.widget == item.widget } > 1
            Text(repeated ? "\(index + 1) · \(first.title)" : item.widget.capitalized).tag(item.id)
          }
        }
        if dashboard.panels.count <= 3 {
          picker.pickerStyle(.segmented).padding(.horizontal).padding(.bottom, 8)
        } else {
          picker.pickerStyle(.menu)
        }
      }
      if let error = error ?? renderer.error {
        ContentUnavailableView(
          "Couldn’t show widget", systemImage: "exclamationmark.triangle", description: Text(error))
      } else if !panel.entries.contains(where: { renderer.tree?.accepts($0, widget: panel.widget) == true }) {
        ContentUnavailableView(
          "Entries unavailable", systemImage: "tray",
          description: Text("Choose another log or edit this dashboard to select different entries."))
      } else {
        Canvas(renderer: renderer).opacity(loaded ? 1 : 0)
          .background {
            if #available(iOS 26, *), panel.widget == "graph" || panel.widget == "field" {
              WidgetNavigation()
            }
          }
          .overlay { if !loaded { ProgressView() } }
      }
      if loaded { PlaybackControls(renderer: renderer) }
    }
    .navigationTitle(dashboard.title)
    .navigationBarTitleDisplayMode(.inline)
    .toolbarVisibility(.hidden, for: .tabBar)
    .toolbar {
      ToolbarItem(placement: .principal) {
        ViewerTitle(title: dashboard.title, sources: renderer.sources.filter { !$0.hidden })
      }
      if panel.widget == "graph" && loaded {
        ToolbarItem(placement: .topBarLeading) { GraphWindow(playback: renderer.playback) }
      }
      ToolbarItemGroup(placement: .topBarTrailing) {
        if !shared { editEntries }
        Button(
          shared ? "Save a local copy" : saved ? "Edit dashboard" : "Save dashboard",
          systemImage: saved ? "pencil" : "bookmark"
        ) {
          editing = true
        }
      }
    }
    .sheet(isPresented: $picking) {
      if let tree = renderer.tree {
        NavigationStack {
          EntryPicker(tree: tree, selected: panel.entries, widget: panel.widget, apply: updatePanel)
            .toolbar {
              ToolbarItem(placement: .cancellationAction) {
                Button("Cancel") { picking = false }
              }
            }
        }
        .environment(renderer)
        .environment(renderer.values)
      }
    }
    .sheet(isPresented: $editing) {
      if let tree = renderer.tree {
        DashboardEditor(dashboard: dashboard, tree: tree, isNew: !saved) { updated in
          library.save(updated)
          dashboard = updated
        }
        .environment(renderer)
        .environment(renderer.values)
      }
    }
    .onAppear {
      let handler = WidgetChanges { id, widget in
        guard let index = dashboard.panels.firstIndex(where: { $0.id == id }) else { return }
        dashboard.panels[index].update(from: widget)
        if saved { library.save(dashboard) }
      }
      renderer.view.configuration.userContentController.add(handler, name: "widgetOptions")
    }
    .onDisappear {
      renderer.view.configuration.userContentController.removeScriptMessageHandler(forName: "widgetOptions")
    }
    .task(id: Selection(id: panel.id, widget: panel.widget, entries: panel.entries)) {
      error = nil
      do {
        var display = panel
        display.entries.removeAll { renderer.tree?.accepts($0, widget: panel.widget) != true }
        guard !display.entries.isEmpty else { return }
        try await renderer.show(display, options: preferences.options)
        loaded = true
      } catch {
        if !Task.isCancelled {
          self.error =
            (error as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String ?? error.localizedDescription
        }
      }
    }
  }
}
