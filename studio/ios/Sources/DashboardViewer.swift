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
  var reveal: ((String, String) -> Void)?
  let update: (String, String, String) -> Void
  init(update: @escaping (String, String, String) -> Void) { self.update = update }
  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    guard message.frameInfo.isMainFrame, let body = message.body as? [String: String] else { return }
    if message.name == "revealEntry", let pane = body["pane"], let name = body["name"] {
      reveal?(pane, name)
      return
    }
    guard let key = body["key"],
      let before = body["previous"], let after = body["value"]
    else { return }
    update(key, before, after)
  }
}

extension FocusedValues {
  @Entry var noteFocus: FocusState<Bool>.Binding?
}

struct DashboardViewer: View {
  @FocusedValue(\.noteFocus) private var noteFocus
  @Environment(Cloud.self) private var cloud
  @Environment(Renderer.self) private var renderer
  let dashboard: DashboardRow
  let open: (String) -> Void
  let wide: Bool
  private var layout: String? { wide ? dashboard.layout : nil }
  private var preferences = Preferences()
  private struct PickerRequest: Identifiable {
    let panel: DashboardPane
    let tree: EntryTree?
    let reveal: String?
    var id: String { panel.id }
  }
  @State private var owner = UUID()
  private struct Reveal: Equatable {
    let pane: String
    let name: String
  }
  @State private var reveal: Reveal?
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
  private var editEntries: (() -> Void)? {
    guard layout == nil, let panel = pane, !locked, choices.contains(where: { $0.id == panel.type && $0.entries })
    else { return nil }
    return { pick(panel) }
  }

  private var savePreview: some View {
    Button("Save dashboard", systemImage: "bookmark") {
      if let raw = pane?.widget { cloud.change("savePreview", value: raw, open: open) }
    }
  }

  private func pick(_ panel: DashboardPane, reveal: String? = nil) {
    Task {
      do {
        let tree = (dashboard.computed ?? []).isEmpty ? renderer.tree : try await renderer.pickerTree()
        picking = PickerRequest(panel: panel, tree: tree, reveal: reveal)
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
      if layout != nil {
        split
        if !renderer.sources.isEmpty { PlaybackControls(renderer: renderer).background(.bar) }
      } else if let panel = pane {
        PaneSwitcher(
          title: dashboard.title, panels: panels, rects: dashboard.rects ?? [], active: panel.id, focus: focus,
          add: locked || isPreview || (!panel.right && !panel.down)
            ? nil
            : {
              cloud.change("split", dashboard, pane: panel.id, extra: ["direction": panel.right ? "row" : "column"])
            }
        ) {
          content(panel)
        } playback: {
          if !renderer.sources.isEmpty {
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
    .toolbar {
      if layout != nil || pane == nil {
        ToolbarItem(placement: .principal) {
          ViewerTitle(title: dashboard.title, sources: renderer.sources.filter { !$0.hidden })
        }
      }
      if let noteFocus {
        ToolbarItem(placement: .confirmationAction) {
          Button("Done", systemImage: "checkmark") { noteFocus.wrappedValue = false }
            .labelStyle(.iconOnly)
            .buttonStyle(.borderedProminent)
        }
      } else {
        ToolbarItemGroup(placement: .topBarTrailing) {
          if layout == nil, let panel = pane, !panel.needsEntries, panel.type != "notepad",
            choices.contains(where: { $0.id == panel.type && $0.options })
          {
            Button("Widget options", systemImage: "gearshape") {
              renderer.view.evaluateJavaScript("window.studio.toggleWidgetOptions()", completionHandler: nil)
            }.disabled(!loaded)
          }
          if layout != nil && !locked {
            let editable = panels.filter { panel in choices.contains { $0.id == panel.type && $0.entries } }
            if !editable.isEmpty {
              Menu("Edit entries", systemImage: "list.bullet.indent") {
                ForEach(editable) { panel in
                  Button("\((panels.firstIndex(of: panel) ?? 0) + 1). \(panel.label)") { pick(panel) }
                }
              }
            }
          }
          if isPreview {
            if let editEntries {
              Menu("Actions", systemImage: "ellipsis") {
                Button("Edit entries", systemImage: "list.bullet.indent", action: editEntries)
                savePreview
              }
            } else {
              savePreview
            }
          } else {
            DashboardMenu(row: dashboard, open: open, edit: { editing = true }, editEntries: editEntries)
          }
        }
      }
    }
    .onChange(of: reveal) {
      guard let reveal else { return }
      self.reveal = nil
      guard !locked, let panel = (isPreview ? pane : panels.first { $0.id == reveal.pane }),
        panel.entries.contains(reveal.name)
      else { return }
      pick(panel, reveal: reveal.name)
    }
    .sheet(item: $picking) { request in
      let panel = request.panel
      NavigationStack {
        if let tree = request.tree, let type = panel.type {
          EntryPicker(
            tree: tree, selected: panel.entries.map { Entry(name: $0, widget: type) }, widget: type,
            reveal: request.reveal
          ) {
            entries, widget in apply(entries, type: widget, at: panel)
          }
          .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { picking = nil } } }
        } else {
          ContentUnavailableView(
            "No data source", systemImage: "tray", description: Text("Open a log or connect")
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
      handler.reveal = { id, name in reveal = Reveal(pane: id, name: name) }
      // A sidebar selection mounts the next viewer before the previous one disappears.
      let controller = renderer.view.configuration.userContentController
      renderer.widgetOwner = owner
      controller.removeScriptMessageHandler(forName: "widgetOptions")
      controller.add(handler, name: "widgetOptions")
      controller.removeScriptMessageHandler(forName: "revealEntry")
      controller.add(handler, name: "revealEntry")
    }
    .onDisappear {
      guard renderer.widgetOwner == owner else { return }
      renderer.widgetOwner = nil
      renderer.view.configuration.userContentController.removeScriptMessageHandler(forName: "revealEntry")
      renderer.view.configuration.userContentController.removeScriptMessageHandler(forName: "widgetOptions")
    }
    .task(
      id: Display(
        pane: layout == nil ? pane : nil, layout: layout, locked: locked, computed: dashboard.computed,
        ready: renderer.ready)
    ) {
      guard renderer.ready, let panel = pane else { return }
      if let lastEdit, layout == nil && panel.widget == lastEdit {
        self.lastEdit = nil
        return
      }
      loaded = false
      error = nil
      guard layout != nil || (panel.type != nil && panel.type != "notepad") else { return }
      do {
        try await renderer.show(panel, in: dashboard, layout: layout, options: preferences.options(cloud))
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
    let layout: String?
    let locked: Bool
    let computed: [Formula]?
    let ready: Bool
  }

  private var split: some View {
    GeometryReader { geometry in
      let size = geometry.size
      ZStack(alignment: .topLeading) {
        canvas
        ForEach(dashboard.rects ?? [], id: \.paneId) { rect in
          if let panel = panels.first(where: { $0.id == rect.paneId }),
            panel.type == nil || panel.type == "notepad" || panel.needsEntries
          {
            content(panel)
              .frame(maxWidth: .infinity, maxHeight: .infinity)
              .background(.background, in: RoundedRectangle(cornerRadius: 12))
              .padding(3)
              .frame(width: size.width * rect.width, height: size.height * rect.height)
              .clipped()
              .offset(x: size.width * rect.x, y: size.height * rect.y)
          }
        }
      }
    }
  }

  @ViewBuilder private func content(_ panel: DashboardPane) -> some View {
    if panel.type == nil {
      if locked {
        ContentUnavailableView("Empty pane", systemImage: "lock")
      } else {
        ScrollView {
          Text("Add widget").font(.title2.bold()).padding(.top)
          LazyVGrid(columns: [GridItem(.adaptive(minimum: 154), spacing: 12)], spacing: 12) {
            ForEach(choices) { item in
              Button {
                widget(item.id, at: panel)
              } label: {
                VStack(spacing: 10) {
                  Entry.symbol(for: item.id, size: 24)
                  Text(item.name).foregroundStyle(Color.primary).font(.subheadline.weight(.medium))
                }.frame(maxWidth: .infinity, minHeight: 90).background(
                  Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 16))
              }
            }
          }.frame(maxWidth: 384).padding(16)
        }.defaultScrollAnchor(.center, for: .alignment)
      }
    } else if panel.type == "notepad" {
      Notes(dashboard: dashboard).id(dashboard.id)
    } else if panel.needsEntries {
      ContentUnavailableView {
        Label {
          Text(panel.label)
        } icon: {
          Entry.symbol(for: "noEntries", size: 40)
        }
      } description: {
        Text(
          locked
            ? "Unlock the dashboard to add entries." : renderer.sources.isEmpty ? "Open a log or connect" : "No entries"
        )
      } actions: {
        if !locked && !renderer.sources.isEmpty {
          Button("Add entries") { pick(panel) }.buttonStyle(.borderedProminent)
        }
      }
    } else {
      canvas
    }
  }
  @ViewBuilder private var canvas: some View {
    if let error {
      ContentUnavailableView(
        "Couldn’t display this widget", systemImage: "exclamationmark.triangle", description: Text(error))
    } else {
      Canvas(renderer: renderer).opacity(loaded ? 1 : 0)
        .animation(loaded ? .easeOut(duration: 0.15) : nil, value: loaded)
        .overlay { if !loaded { ProgressView() } }
    }
  }
}

private struct Notes: View {
  @Environment(Cloud.self) private var cloud
  let dashboard: DashboardRow
  @State private var text = ""
  @State private var original = ""
  @State private var saving = false
  @FocusState private var focused: Bool
  @Environment(\.scenePhase) private var phase
  var body: some View {
    TextEditor(text: $text).font(.body.monospaced()).padding().focused($focused)
      .onChange(of: dashboard.notes, initial: true) {
        if !saving && (text == original || text == dashboard.notes) {
          original = dashboard.notes ?? ""
          text = original
        }
      }
      .focusedValue(\.noteFocus, $focused)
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
    guard !saving, text != original else { return }
    saving = true
    let submitted = text
    cloud.change(
      "notes", dashboard, value: submitted, extra: ["previous": original],
      completion: { success in
        saving = false
        guard success else { return }
        original = submitted
        if text != submitted { save() }
      })
  }
}
