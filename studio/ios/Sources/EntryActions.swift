import SwiftUI

struct EntryActions: ViewModifier {
  let tree: EntryTree
  let path: String
  let section: EntryTree.Placement?
  var inspect: (() -> Void)?
  var entry: Entry?
  @Environment(Cloud.self) private var cloud
  var openDashboard: ((String) -> Void)?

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
    content
      .swipeActions(edge: .leading) { pin.tint(.orange) }
      .swipeActions(edge: .trailing) { hide.tint(.indigo) }
      .contextMenu {
        if let inspect {
          Button("Details", systemImage: "info.circle", action: inspect)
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
          CopyEntryActions(path: path)
          Divider()
        }
        pin
        hide
      }
  }
}
