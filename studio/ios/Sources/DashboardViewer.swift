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
  var options: ((WidgetOptions?) -> Void)?
  let update: ([[String: String]]) -> Void
  init(update: @escaping ([[String: String]]) -> Void) { self.update = update }
  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    guard message.frameInfo.isMainFrame else { return }
    if message.name == "optionsSheet", let body = message.body as? String {
      options?(try? JSONDecoder().decode(WidgetOptions.self, from: Data(body.utf8)))
    } else if let changes = message.body as? [[String: String]] {
      update(changes)
    } else if message.name == "revealEntry", let body = message.body as? [String: String],
      let pane = body["pane"], let name = body["name"]
    {
      reveal?(pane, name)
    }
  }
}

extension FocusedValues {
  @Entry var noteFocus: FocusState<Bool>.Binding?
}

struct DashboardViewer: View {
  @Environment(\.dynamicTypeSize) private var typeSize
  @Environment(\.horizontalSizeClass) private var sizeClass
  @FocusedValue(\.noteFocus) private var noteFocus
  @Environment(Cloud.self) private var cloud
  @Environment(Renderer.self) private var renderer
  let dashboard: DashboardRow
  let open: (String) -> Void
  let wide: Bool
  private var preview: Bool { cloud.state == nil }
  private var controlsEnabled: Bool { !preview && (loaded || pane?.needsOverlay == true || error != nil) }
  private var splitView: Bool { wide && panels.count > 1 }
  private var preferences = Preferences()
  let openLog: () -> Void
  let browse: (String?) -> Void
  @State private var owner = UUID()
  private struct Reveal: Equatable {
    let pane: String
    let name: String
  }
  @State private var reveal: Reveal?
  @State private var loaded = false
  @State private var error: String?
  /// Each pane's widgets sent to be saved, oldest first, until the dashboard has the last ones
  @State private var edits: [String: [String]] = [:]
  @State private var shown: Display?
  @State private var resize: PaneResize?
  @State private var options: WidgetOptions?
  private var zoomed: String? { splitView ? dashboard.zoomed : nil }
  private var canResize: Bool { splitView && zoomed == nil && !locked && !preview }
  private var panels: [DashboardPane] { dashboard.panes ?? [] }
  private var pane: DashboardPane? { dashboard.activePane }
  private var locked: Bool { dashboard.locked == true }
  private var choices: [WidgetChoice] { cloud.state?.widgets ?? [] }
  private func pick(_ panel: DashboardPane, reveal: String? = nil) {
    if panel.id != pane?.id { focus(panel.id) }
    browse(reveal)
  }

  private func focus(_ id: String) {
    cloud.focus(dashboard, pane: id)
  }
  private func startResizing() {
    noteFocus?.wrappedValue = false
    resize = PaneResize(renderer: renderer) { resizes in
      cloud.change(
        "resize", dashboard, extra: ["resizes": resizes],
        completion: { saved in
          guard !saved, let layout = dashboard.layout else { return }
          Task {
            _ = await renderer.syncPanes(layout, zoomed: dashboard.zoomed)
            await resize?.refresh()
          }
        })
    }
  }
  private func widget(_ type: String, at panel: DashboardPane) {
    cloud.change("widget", dashboard, pane: panel.id, value: type)
  }
  private var dashboardContent: some View {
    VStack(spacing: 0) {
      if splitView {
        VStack(spacing: 0) {
          measured(split)
          if !renderer.sources.isEmpty { PlaybackControls(renderer: renderer) }
        }
        .background(Color(.secondarySystemBackground))
      } else if let panel = pane {
        PaneSwitcher(
          title: wide ? nil : dashboard.title, loading: preview || (!loaded && error == nil), panels: panels,
          rects: dashboard.rects ?? [], active: panel.id, focus: focus,
          addEnabled: controlsEnabled,
          add: locked || !(panel.right || panel.down)
            ? nil
            : {
              cloud.change("split", dashboard, pane: panel.id, extra: ["direction": panel.right ? "row" : "column"])
            }
        ) {
          if !preview { measured(canvas) }
        } content: { panel in
          measured(content(panel).frame(maxWidth: .infinity, maxHeight: .infinity))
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
  }

  /// A widget's options, from the toolbar or from the pane's own header when panes are shown together.
  @ViewBuilder private func optionsButton(_ panel: DashboardPane) -> some View {
    if !panel.needsOverlay, panel.options ?? choices.contains(where: { $0.id == panel.type && $0.options }) {
      let shown = Binding {
        options?.pane == panel.id ? options : nil
      } set: {
        guard $0 == nil else { return }
        options = nil
        // Not when the form disappears, since that also happens when the appearance changes while it's open
        Task {
          _ = try? await renderer.view.callAsyncJavaScript(
            "window.studio.closeWidgetOptions(pane)", arguments: ["pane": panel.id], in: nil, contentWorld: .page)
        }
      }
      Button("Widget options", systemImage: "gearshape") {
        Task {
          _ = try? await renderer.view.callAsyncJavaScript(
            "window.studio.openWidgetOptions(pane)", arguments: ["pane": panel.id], in: nil, contentWorld: .page)
        }
      }
      .disabled(!loaded)
      .popover(item: shown) {
        WidgetOptionsForm(options: $0, popover: sizeClass == .regular) {
          cloud.change("lock", dashboard, value: "false")
        }
      }
    }
  }

  @ViewBuilder private var dashboardActions: some View {
    let resizeAction: (() -> Void)? = canResize && loaded ? { startResizing() } : nil
    if !splitView, let pane { optionsButton(pane) }
    DashboardMenu(
      row: dashboard, open: open, selection: dashboard.id, splitLayout: wide, resize: resizeAction,
      editEntries: { browse(nil) }
    ).disabled(!controlsEnabled)
  }

  @ToolbarContentBuilder private var viewerToolbar: some ToolbarContent {
    if !wide && pane == nil {
      ToolbarItem(placement: .principal) {
        ViewerTitle(title: dashboard.title, sources: renderer.visibleSources)
      }
    }
    if resize != nil {
      ToolbarItemGroup(placement: .topBarTrailing) {
        Button("Undo", systemImage: "arrow.uturn.backward") { cloud.change("undo", dashboard) }
          .disabled(dashboard.undo != true)
        Button("Redo", systemImage: "arrow.uturn.forward") { cloud.change("redo", dashboard) }
          .disabled(dashboard.redo != true)
      }
      ToolbarItem(placement: .confirmationAction) {
        Button("Done") { resize = nil }.keyboardShortcut(.cancelAction)
      }
    } else if let noteFocus {
      ToolbarItem(placement: .confirmationAction) {
        Button("Done", systemImage: "checkmark") { noteFocus.wrappedValue = false }
          .labelStyle(.iconOnly)
          .buttonStyle(.borderedProminent)
      }
    } else {
      ToolbarItemGroup(placement: .topBarTrailing) {
        dashboardActions
      }
    }
  }

  var body: some View {
    dashboardContent
      .navigationTitle(wide ? "" : dashboard.title)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar { viewerToolbar }
      // The phone layout can select another pane without restoring the zoomed one.
      .onChange(of: zoomed, initial: true) { if let zoomed, zoomed != pane?.id { focus(zoomed) } }
      .onChange(of: canResize) { if !canResize { resize = nil } }
      .onChange(of: dashboard.id) { resize = nil }
      .onChange(of: resize == nil) {
        if resize == nil { renderer.view.evaluateJavaScript("window.studio.cancelResize()", completionHandler: nil) }
      }
      .onChange(of: pane?.id) { if !wide { noteFocus?.wrappedValue = false } }
      .onChange(of: reveal) {
        guard let reveal else { return }
        self.reveal = nil
        guard !locked || !reveal.name.isEmpty, let panel = panels.first(where: { $0.id == reveal.pane }) else { return }
        if renderer.sources.isEmpty {
          openLog()
        } else if reveal.name.isEmpty {
          pick(panel)
        } else if panel.entries.contains(reveal.name) {
          pick(panel, reveal: reveal.name)
        }
      }
      .onAppear {
        let handler = WidgetChanges { changes in
          for change in changes { edits[change["pane"] ?? "", default: []].append(change["value"] ?? "") }
          cloud.change("options", dashboard, extra: ["changes": changes])
        }
        handler.options = { options = $0 }
        handler.reveal = { id, name in reveal = Reveal(pane: id, name: name) }
        // A sidebar selection mounts the next viewer before the previous one disappears.
        let controller = renderer.view.configuration.userContentController
        renderer.widgetOwner = owner
        controller.removeScriptMessageHandler(forName: "widgetOptions")
        controller.add(handler, name: "widgetOptions")
        controller.removeScriptMessageHandler(forName: "revealEntry")
        controller.add(handler, name: "revealEntry")
        controller.removeScriptMessageHandler(forName: "optionsSheet")
        controller.add(handler, name: "optionsSheet")
      }
      .onDisappear {
        guard renderer.widgetOwner == owner else { return }
        renderer.widgetOwner = nil
        renderer.view.configuration.userContentController.removeScriptMessageHandler(forName: "revealEntry")
        renderer.view.configuration.userContentController.removeScriptMessageHandler(forName: "optionsSheet")
        renderer.view.configuration.userContentController.removeScriptMessageHandler(forName: "widgetOptions")
      }
      .task(id: display) { await showDashboard(display) }
  }

  private func showDashboard(_ display: Display) async {
    guard !preview, renderer.ready, let panel = pane else { return }
    if loaded, splitView, shown?.sameBesidesPanes(display) == true, let layout = dashboard.layout,
      await renderer.syncPanes(layout, zoomed: zoomed)
    {
      edits = [:]
      await resize?.refresh()
      return
    }
    guard !Task.isCancelled else { return }
    // The renderer already shows its own edits. Reloading it would close the open widget options.
    if loaded, !edits.isEmpty,
      edits.allSatisfy({ id, sent in panels.contains { $0.id == id && sent.contains($0.widget ?? "") } })
    {
      let saved = edits.allSatisfy { id, sent in panels.contains { $0.id == id && $0.widget == sent.last } }
      if !saved { return }
      if !splitView {
        edits = [:]
        _ = try? await renderer.view.evaluateJavaScript("window.studio.finishSaves()")
        return
      }
    }
    edits = [:]
    loaded = false
    error = nil
    guard dashboard.layout != nil || !panel.needsOverlay else { return }
    do {
      try await renderer.show(panel, in: dashboard, wide: wide, options: preferences.options(cloud))
      if !Task.isCancelled {
        loaded = true
        shown = display
        await resize?.refresh()
      }
    } catch {
      if !Task.isCancelled {
        self.error =
          (error as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String ?? error.localizedDescription
      }
    }
  }

  private var display: Display {
    Display(
      id: dashboard.id, pane: dashboard.layout == nil ? pane : nil, layout: dashboard.layout,
      zoomed: zoomed, wide: wide, locked: locked, computed: dashboard.computed, ready: renderer.ready && !preview)
  }
  private struct Display: Equatable {
    let id: String
    let pane: DashboardPane?
    var layout: String?
    var zoomed: String?
    let wide: Bool
    let locked: Bool
    let computed: [Formula]?
    let ready: Bool

    func sameBesidesPanes(_ other: Display) -> Bool {
      var copy = self
      copy.layout = other.layout
      copy.zoomed = other.zoomed
      return copy == other
    }
  }

  /// A dragged handle moves the panes before the dashboard changes.
  private var rects: [PaneRect] {
    if let zoomed { return [PaneRect(paneId: zoomed, x: 0, y: 0, width: 1, height: 1)] }
    if let rects = resize?.rects, rects.map(\.paneId) == panels.map(\.id) { return rects }
    return dashboard.rects ?? []
  }

  private func measured(_ content: some View) -> some View {
    content.onGeometryChange(for: CGSize.self) {
      $0.size
    } action: {
      renderer.dashboardSize = $0
    }
  }

  private var split: some View {
    GeometryReader { geometry in
      let size = geometry.size
      ZStack(alignment: .topLeading) {
        if !preview { canvas }
        ForEach(rects, id: \.paneId) { rect in
          if let panel = panels.first(where: { $0.id == rect.paneId }), error == nil || panel.needsOverlay {
            Group {
              if preview || panel.needsOverlay {
                content(panel)
                  .frame(maxWidth: .infinity, maxHeight: .infinity)
                  .background(.background, in: RoundedRectangle(cornerRadius: 12))
              } else {
                // Stays while the renderer reloads, since the open options are attached to its button
                header(panel, named: size.width * rect.width >= 192)
                  .frame(maxHeight: .infinity, alignment: .top)
                  .background {
                    if !loaded {
                      RoundedRectangle(cornerRadius: 12).fill(.background).overlay { ProgressView() }
                    }
                  }
              }
            }
            .padding(3)
            .frame(width: size.width * rect.width, height: size.height * rect.height)
            .clipped()
            .offset(x: size.width * rect.x, y: size.height * rect.y)
          }
        }
      }
      .allowsHitTesting(resize == nil)
      .accessibilityHidden(resize != nil)
      .overlay { if let resize, loaded { PaneResizeHandles(resize: resize, size: size, panels: panels) } }
    }
  }

  /// Fills the space the renderer leaves above each widget. A narrow pane only has room for the widget's icon.
  private func header(_ panel: DashboardPane, named: Bool) -> some View {
    let title = panel.title ?? panel.label
    return HStack(spacing: 0) {
      HStack(spacing: 8) {
        WidgetIcon(widget: panel.type)
        if named { Text(title).lineLimit(1) }
      }
      .accessibilityElement()
      .accessibilityLabel(title)
      .font(.subheadline.weight(.medium))
      .foregroundStyle(.secondary)
      .accessibilityAddTraits(.isHeader)
      Spacer(minLength: 4)
      Group {
        optionsButton(panel)
        let restore = zoomed != nil
        Button(
          restore ? "Restore pane" : "Zoom pane",
          systemImage: restore ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right"
        ) { cloud.change("zoom", dashboard, pane: panel.id) }
      }
      .labelStyle(PaneButtonLabel())
      .tint(.secondary)
    }
    .padding(.leading, 12)
    .frame(height: 44)
    .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
  }

  @ViewBuilder private func content(_ panel: DashboardPane) -> some View {
    if preview || !panel.needsOverlay {
      VStack(spacing: 12) {
        Entry.symbol(for: panel.type ?? "dashboard", size: 40)
        Text(panel.label).font(.headline)
        ProgressView()
      }
    } else if panel.type == nil {
      if locked {
        ContentUnavailableView("Empty pane", systemImage: "lock")
      } else {
        ScrollView {
          Text("Add widget").font(.title2.bold()).padding(.top)
          LazyVGrid(
            columns: [GridItem(typeSize.isAccessibilitySize ? .flexible() : .adaptive(minimum: 154), spacing: 12)],
            spacing: 12
          ) {
            ForEach(choices) { item in
              Button {
                widget(item.id, at: panel)
              } label: {
                VStack(spacing: 10) {
                  Entry.symbol(for: item.id, size: 24)
                  Text(item.name).foregroundStyle(Color.primary).font(.subheadline.weight(.medium))
                }.padding(.vertical, 12).frame(maxWidth: .infinity, minHeight: 90).background(
                  Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 16))
              }
            }
          }.frame(maxWidth: 384).padding(16)
        }.defaultScrollAnchor(.center, for: .alignment)
      }
    } else if panel.type == "notepad" {
      Notes(dashboard: dashboard).id(dashboard.id)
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

private struct PaneButtonLabel: LabelStyle {
  func makeBody(configuration: Configuration) -> some View {
    Label(configuration).labelStyle(.iconOnly)
      .frame(width: 44, height: 44).contentShape(Rectangle()).hoverEffect(.highlight)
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
