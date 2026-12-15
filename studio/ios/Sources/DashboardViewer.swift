import SwiftUI
import WebKit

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

private final class WidgetChanges: NSObject, WKScriptMessageHandler {
  let update: (String, String, String) -> Void
  init(update: @escaping (String, String, String) -> Void) { self.update = update }
  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    guard message.frameInfo.isMainFrame, let body = message.body as? [String: String], let key = body["key"],
      let before = body["previous"], let after = body["value"]
    else { return }
    update(key, before, after)
  }
}

struct DashboardViewer: View {
  @Environment(Cloud.self) private var cloud
  @Environment(Renderer.self) private var renderer
  let dashboard: DashboardRow
  let open: (String) -> Void
  private var preferences = Preferences()
  private struct PickerRequest: Identifiable {
    let panel: DashboardPane
    let tree: EntryTree?
    var id: String { panel.id }
  }
  @State private var picking: PickerRequest?
  @State private var editing = false
  @State private var loaded = false
  @State private var error: String?
  @State private var preview: DashboardPane?
  @State private var lastEdit: String?
  private var isPreview: Bool { dashboard.id == "preview" }
  private var panels: [DashboardPane] { dashboard.panes ?? [] }
  private var pane: DashboardPane? { preview ?? panels.first { $0.id == dashboard.focus } ?? panels.first }
  private var locked: Bool { dashboard.locked == true }
  private var choices: [WidgetChoice] { cloud.state?.widgets ?? [] }
  private func pick(_ panel: DashboardPane) {
    Task {
      do {
        let tree = (dashboard.computed ?? []).isEmpty ? renderer.tree : try await renderer.pickerTree()
        picking = PickerRequest(panel: panel, tree: tree)
      } catch { cloud.report(error) }
    }
  }
  private func focus(_ id: String) {
    cloud.change("focus", dashboard, pane: id)
  }
  private func widget(_ type: String, at panel: DashboardPane) {
    cloud.change("widget", dashboard, pane: panel.id, value: type)
  }
  private func apply(_ entries: [Entry], type: String, at panel: DashboardPane) {
    let paths = entries.map(\.name)
    if isPreview {
      cloud.change("preview", value: type, entries: paths, extra: ["previous": panel.widget ?? ""]) { value in
        preview = DashboardPane(id: panel.id, type: type, widget: value, entries: paths, right: false, down: false)
      }
    } else {
      cloud.change(
        type == panel.type ? "entries" : "widget", dashboard, pane: panel.id, value: type, entries: paths,
        extra: ["previous": panel.widget ?? ""])
    }
  }

  var body: some View {
    VStack(spacing: 0) {
      if let panel = pane {
        PaneSwitcher(
          panels: panels, rects: dashboard.rects ?? [], active: panel.id, focus: focus,
          add: locked || isPreview || (!panel.right && !panel.down)
            ? nil
            : {
              cloud.change("split", dashboard, pane: panel.id, extra: ["direction": panel.right ? "row" : "column"])
            }
        ) {
          content(panel)
        } playback: {
          if loaded && !renderer.sources.isEmpty && !panel.needsEntries && panel.type != "notepad" {
            PlaybackControls(renderer: renderer)
          }
        }
        .background {
          if #available(iOS 26, *), panels.count > 1 || panel.type == "graph" || panel.type == "field" {
            WidgetNavigation()
          }
        }
      }
    }
    .navigationTitle(dashboard.title)
    .navigationBarTitleDisplayMode(.inline)
    .toolbarVisibility(.hidden, for: .tabBar)
    .toolbar {
      ToolbarItem(placement: .principal) {
        ViewerTitle(title: dashboard.title, sources: renderer.sources.filter { !$0.hidden })
      }
      ToolbarItemGroup(placement: .topBarTrailing) {
        if let panel = pane, !locked, choices.contains(where: { $0.id == panel.type && $0.entries }) {
          Button("Edit entries", systemImage: "list.bullet.indent") { pick(panel) }
        }
        if isPreview {
          Button("Save dashboard", systemImage: "bookmark") {
            if let raw = pane?.widget { cloud.change("savePreview", value: raw, open: open) }
          }
        } else {
          DashboardMenu(row: dashboard, open: open, edit: { editing = true })
        }
      }
    }
    .sheet(item: $picking) { request in
      let panel = request.panel
      NavigationStack {
        if let tree = request.tree, let type = panel.type {
          EntryPicker(tree: tree, selected: panel.entries.map { Entry(name: $0, widget: type) }, widget: type) {
            entries, widget in apply(entries, type: widget, at: panel)
          }
          .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { picking = nil } } }
        } else {
          ContentUnavailableView(
            "No entries", systemImage: "tray", description: Text("Open a log or connect from Logs.")
          )
          .toolbar { Button("Done") { picking = nil } }
        }
      }
    }
    .sheet(isPresented: $editing) { DashboardEditor(id: dashboard.id) }
    .onAppear {
      let handler = WidgetChanges { key, previous, value in
        lastEdit = value
        if isPreview {
          var updated = pane
          updated?.widget = value
          preview = updated
        } else {
          cloud.change("options", dashboard, pane: key, value: value, extra: ["previous": previous])
        }
      }
      renderer.view.configuration.userContentController.add(handler, name: "widgetOptions")
    }
    .onDisappear {
      renderer.view.configuration.userContentController.removeScriptMessageHandler(forName: "widgetOptions")
    }
    .task(id: Display(pane: pane, locked: locked, computed: dashboard.computed, ready: renderer.ready)) {
      guard renderer.ready, let panel = pane else { return }
      if let lastEdit, panel.widget == lastEdit {
        self.lastEdit = nil
        return
      }
      loaded = false
      error = nil
      guard panel.type != nil, panel.type != "notepad" else { return }
      do {
        try await renderer.show(panel, in: dashboard, options: preferences.options)
        if !Task.isCancelled { loaded = true }
      } catch {
        if !Task.isCancelled {
          self.error =
            (error as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String ?? error.localizedDescription
        }
      }
    }
  }
  private struct Display: Equatable {
    let pane: DashboardPane?
    let locked: Bool
    let computed: [Formula]?
    let ready: Bool
  }

  @ViewBuilder private func content(_ panel: DashboardPane) -> some View {
    if panel.type == nil {
      if locked {
        ContentUnavailableView("Empty pane", systemImage: "lock")
      } else {
        ScrollView {
          LazyVGrid(columns: [GridItem(.adaptive(minimum: 135), spacing: 12)], spacing: 12) {
            ForEach(choices) { item in
              Button {
                widget(item.id, at: panel)
              } label: {
                VStack(spacing: 10) {
                  Entry.symbol(for: item.id).font(.title2)
                  Text(item.name).foregroundStyle(Color.primary).font(.subheadline.weight(.medium))
                }.frame(maxWidth: .infinity, minHeight: 90).background(
                  Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 16))
              }
            }
          }.padding()
        }
      }
    } else if panel.type == "notepad" {
      Notes(dashboard: dashboard).id(dashboard.id)
    } else if panel.needsEntries {
      ContentUnavailableView {
        Label(panel.label, systemImage: "list.bullet.indent")
      } description: {
        Text(renderer.sources.isEmpty ? "Open a log or connect from Logs." : "No entries")
      } actions: {
        if !locked && !renderer.sources.isEmpty {
          Button("Add entries") { pick(panel) }.buttonStyle(.borderedProminent)
        }
      }
    } else if let error {
      ContentUnavailableView("Couldn’t show widget", systemImage: "exclamationmark.triangle", description: Text(error))
    } else {
      Canvas(renderer: renderer).opacity(loaded ? 1 : 0)
        .overlay { if !loaded { ProgressView() } }
    }
  }
}

private struct Notes: View {
  @Environment(Cloud.self) private var cloud
  let dashboard: DashboardRow
  @State private var text = ""
  @State private var original = ""
  @FocusState private var focused: Bool
  @Environment(\.scenePhase) private var phase
  var body: some View {
    TextEditor(text: $text).font(.body.monospaced()).padding().focused($focused)
      .onChange(of: dashboard.notes, initial: true) {
        if text == original || text == dashboard.notes {
          original = dashboard.notes ?? ""
          text = original
        }
      }
      .toolbar {
        ToolbarItemGroup(placement: .keyboard) {
          Spacer()
          Button("Done") { focused = false }
        }
      }
      .task(id: text) {
        guard text != original else { return }
        try? await Task.sleep(for: .milliseconds(400))
        if !Task.isCancelled { save() }
      }
      .onChange(of: phase) { if phase != .active { save() } }
      .onChange(of: focused) { if !focused { save() } }
      .onDisappear { save() }
  }
  private func save() {
    guard text != original else { return }
    cloud.change("notes", dashboard, value: text, extra: ["previous": original])
    original = text
  }
}
