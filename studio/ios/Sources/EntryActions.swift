import SwiftUI

struct EntryActions: ViewModifier {
  let tree: EntryTree
  let path: String
  let section: EntryTree.Placement?
  var inspect: (() -> Void)?
  var entry: Entry?
  var dashboards: [Dashboard] = []
  var edit: ((Dashboard) -> Void)?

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
          if let entry, let edit {
            Menu("Add to dashboard", systemImage: "plus.rectangle") {
              Button("New dashboard", systemImage: "plus") {
                edit(Dashboard(title: entry.title, panels: [Panel(entries: [entry])]))
              }
              ForEach(dashboards) { dashboard in
                Menu(dashboard.title) {
                  Button("New widget", systemImage: "plus") {
                    var draft = dashboard
                    draft.panels.append(Panel(entries: [entry]))
                    edit(draft)
                  }
                  ForEach(Array(dashboard.panels.enumerated()), id: \.element.id) { index, panel in
                    if panel.entries.count < tree.limit, tree.accepts(entry, widget: panel.widget),
                      !panel.entries.contains(where: { $0.name == entry.name })
                    {
                      Button {
                        var draft = dashboard
                        draft.panels[index].entries.append(entry)
                        edit(draft)
                      } label: {
                        Label {
                          Text("\(index + 1) · \(panel.widget.capitalized) · \(panel.entries[0].title)")
                        } icon: {
                          Entry.symbol(for: panel.widget)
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
