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
  @Environment(\.dynamicTypeSize) private var typeSize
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
  let browse: (String?) -> Void
  @State private var owner = UUID()
  private struct Reveal: Equatable {
    let pane: String
    let name: String
  }
  @State private var reveal: Reveal?
  @State private var loaded = false
  @State private var error: String?
  @State private var lastEdit: String?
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
  private func widget(_ type: String, at panel: DashboardPane) {
    cloud.change("widget", dashboard, pane: panel.id, value: type)
  }
  var body: some View {
    VStack(spacing: 0) {
      if splitView {
        split
        if !renderer.sources.isEmpty { PlaybackControls(renderer: renderer).background(.bar) }
      } else if let panel = pane {
        PaneSwitcher(
          title: wide ? nil : dashboard.title, loading: preview || (!loaded && error == nil), panels: panels,
          rects: dashboard.rects ?? [], active: panel.id, focus: focus,
          addEnabled: controlsEnabled,
          add: locked || !panel.right
            ? nil
            : {
              cloud.change("split", dashboard, pane: panel.id, extra: ["direction": "row"])
            }
        ) {
          if !preview { canvas }
        } content: { panel in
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
    .navigationTitle(wide ? "" : dashboard.title)
    .navigationBarTitleDisplayMode(.inline)
    .toolbar {
      if !wide && pane == nil {
        ToolbarItem(placement: .principal) {
          ViewerTitle(title: dashboard.title, sources: renderer.visibleSources)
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
          if !splitView, let panel = pane, !panel.needsEntries, panel.type != "notepad",
            panel.options ?? choices.contains(where: { $0.id == panel.type && $0.options })
          {
            Button("Widget options", systemImage: "gearshape") {
              renderer.view.evaluateJavaScript("window.studio.toggleWidgetOptions()", completionHandler: nil)
            }.disabled(!loaded)
          }
          DashboardMenu(row: dashboard, open: open, splitLayout: wide, editEntries: { browse(nil) }).disabled(
            !controlsEnabled)
        }
      }
    }
    .onChange(of: pane?.id) { if !wide { noteFocus?.wrappedValue = false } }
    .onChange(of: reveal) {
      guard let reveal else { return }
      self.reveal = nil
      guard !locked, let panel = panels.first(where: { $0.id == reveal.pane }),
        panel.entries.contains(reveal.name)
      else { return }
      pick(panel, reveal: reveal.name)
    }
    .onAppear {
      let handler = WidgetChanges { key, previous, value in
        lastEdit = value
        cloud.change("options", dashboard, pane: key, value: value, extra: ["previous": previous])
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
        pane: dashboard.layout == nil ? pane : nil, layout: dashboard.layout, wide: wide, locked: locked,
        computed: dashboard.computed,
        ready: renderer.ready && !preview)
    ) {
      guard !preview, renderer.ready, let panel = pane else { return }
      if let lastEdit, !splitView && panel.widget == lastEdit {
        self.lastEdit = nil
        return
      }
      loaded = false
      error = nil
      guard dashboard.layout != nil || !panel.needsOverlay else { return }
      do {
        try await renderer.show(panel, in: dashboard, wide: wide, options: preferences.options(cloud))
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
    let wide: Bool
    let locked: Bool
    let computed: [Formula]?
    let ready: Bool
  }

  private var split: some View {
    GeometryReader { geometry in
      let size = geometry.size
      ZStack(alignment: .topLeading) {
        if !preview { canvas }
        ForEach(dashboard.rects ?? [], id: \.paneId) { rect in
          if let panel = panels.first(where: { $0.id == rect.paneId }),
            preview || panel.needsOverlay || (!loaded && error == nil)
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
