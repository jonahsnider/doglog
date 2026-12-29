import SwiftUI
import WebKit

/// Edits the target pane with every entry in a group.
struct EntryGroupActions {
  /// The target's widget, if it has one.
  let type: String?
  let bound: Set<String>
  let toggle: ([Entry], Bool) -> Void
  let tune: (String) -> Void
}

struct EntryActions: ViewModifier {
  let tree: EntryTree
  let path: String
  let section: EntryTree.Placement?
  @Environment(Renderer.self) private var renderer
  @State private var details: [String: Any]?
  var inspect: ((EntryMetadata) -> Void)?
  var entry: Entry?
  @Environment(Cloud.self) private var cloud
  var openDashboard: ((String) -> Void)?
  var group: [Entry] = []
  var groupActions: EntryGroupActions?

  @ViewBuilder private var groupMenu: some View {
    if let groupActions, !group.isEmpty {
      let accepted = group.filter { entry in groupActions.type.map { tree.accepts(entry, widget: $0) } == true }
      if (accepted.isEmpty ? group : accepted).contains(where: { !groupActions.bound.contains($0.name) }) {
        Button("Add all entries", systemImage: "checkmark.circle") { groupActions.toggle(group, true) }
      }
      if group.contains(where: { groupActions.bound.contains($0.name) }) {
        Button("Remove all entries", systemImage: "circle") { groupActions.toggle(group, false) }
      }
      if group.contains(where: { tree.tunable.contains($0.name) }) {
        Button("Tune folder", systemImage: "slider.horizontal.3") { groupActions.tune(path) }
      }
      Divider()
    }
  }

  @ViewBuilder private var pin: some View {
    if tree.placement(path) == .pinned {
      Button("Unpin", systemImage: "pin.slash") { tree.move(path, to: nil) }
    } else if section != .pinned {
      Button("Pin", systemImage: "pin") { tree.move(path, to: .pinned) }
    }
  }

  @ViewBuilder private var hide: some View {
    if tree.placement(path) == .hidden {
      Button("Unhide", systemImage: "eye") { tree.move(path, to: nil) }
    } else if section != .hidden {
      Button("Hide", systemImage: "eye.slash") { tree.move(path, to: .hidden) }
    }
  }

  func body(content: Content) -> some View {
    HStack(spacing: 4) {
      content
      Menu {
        actions
      } label: {
        Image(systemName: "ellipsis").frame(width: 44, height: 44).contentShape(Rectangle())
      }.buttonStyle(.plain).accessibilityLabel("Actions for \(path)")
    }
    .swipeActions(edge: .leading) { pin.tint(.orange) }
    .swipeActions(edge: .trailing) { hide.tint(.indigo) }
    .contextMenu { actions }
    .task(id: ObjectIdentifier(tree)) {
      guard let entry else { return }
      details = nil
      let result = try? await renderer.view.callAsyncJavaScript(
        "return window.studio.entryDetails(path)", arguments: ["path": entry.name], in: nil, contentWorld: .page)
      if !Task.isCancelled { details = result as? [String: Any] }
    }
  }

  @ViewBuilder private var actions: some View {
    if let inspect {
      if let type = details?["type"] as? String, let samples = details?["samples"] as? Int {
        Section(samples == 1 ? "\(type) (1 sample)" : "\(type) (\(samples.formatted()) samples)") {
          if let values = details?["metadata"] as? [String: String], !values.isEmpty {
            Button("Metadata", systemImage: "info.circle") { inspect(EntryMetadata(id: path, values: values)) }
          }
          CopyEntryActions(path: entry?.name ?? path)
        }
      } else {
        CopyEntryActions(path: entry?.name ?? path)
      }
      if let entry, let openDashboard {
        Menu("Add to dashboard", systemImage: "plus.rectangle") {
          Button("New dashboard", systemImage: "plus") {
            cloud.change("create", value: entry.widget, entries: [entry.name], open: openDashboard)
          }
          ForEach((cloud.state?.dashboards ?? []).filter { !$0.folder && $0.locked != true }) { dashboard in
            Menu(dashboard.title) {
              if let panel = dashboard.panes?.last {
                Button("New widget", systemImage: "plus") {
                  cloud.change(
                    panel.type == nil ? "widget" : "split", dashboard, pane: panel.id, value: entry.widget,
                    entries: [entry.name], extra: ["direction": panel.right ? "row" : "column"]
                  ) { _ in openDashboard(dashboard.id) }
                }.disabled(panel.type != nil && !panel.right && !panel.down)
              }
              ForEach(Array((dashboard.panes ?? []).enumerated()), id: \.element.id) { index, panel in
                if let type = panel.type, tree.accepts(entry, widget: type),
                  panel.entries.count < tree.limit(for: type),
                  !panel.entries.contains(entry.name)
                {
                  Button("\(index + 1). \(panel.label)") {
                    cloud.change("add", dashboard, pane: panel.id, value: type, entries: [entry.name]) { _ in
                      openDashboard(dashboard.id)
                    }
                  }
                }
              }
            }
          }
        }
      }
      Divider()
    }
    groupMenu
    pin
    hide
  }
}
