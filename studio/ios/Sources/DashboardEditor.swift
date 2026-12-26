import SwiftUI
import WebKit

struct EntryPicker: View {
  @Environment(\.dismiss) private var dismiss
  @State private var search = ""
  @State private var reveal: String?
  @State private var details: Entry?
  @State private var widget: String?
  @State private var selection: [Entry]
  private let tree: EntryTree
  private let initialWidget: String?
  private let active: [Entry]
  private let missing: [Entry]
  private let apply: ([Entry], String) -> Void

  init(
    tree: EntryTree, selected: [Entry], widget: String? = nil, reveal: String? = nil,
    apply: @escaping ([Entry], String) -> Void
  ) {
    initialWidget = widget
    _reveal = State(initialValue: reveal)
    _widget = State(initialValue: widget)
    _selection = State(initialValue: selected)
    self.tree = tree
    active = selected.filter { tree.accepts($0, widget: widget ?? $0.widget) }
    missing = selected.filter { !tree.accepts($0, widget: widget ?? $0.widget) }
    self.apply = apply
  }

  var body: some View {
    let choices = tree.widgetChoices(for: selection)
    let matches = tree.matching(search, widget: widget)
    ScrollViewReader { proxy in
      List {
        if !missing.isEmpty && search.isEmpty {
          Section("Unavailable in this log") {
            ForEach(missing, content: { row($0) })
          }
        }
        if !active.isEmpty && search.isEmpty {
          Section("Active") {
            ForEach(active) { entry in
              row(entry).contextMenu {
                Button("Show in entry browser", systemImage: "scope") { reveal = entry.name }
              }
            }
          }
        }
        EntryRows(
          tree: tree, sections: matches, defaults: tree.expanded(for: active), search: search, selected: selection,
          reveal: reveal, details: $details
        ) {
          entry, title in
          row(entry, title: title).listRowBackground(reveal == entry.name ? Color.accentColor.opacity(0.2) : nil)
        }
      }
      .task(id: reveal) {
        guard let reveal else { return }
        await Task.yield()
        proxy.scrollTo("entry:" + reveal, anchor: .center)
        try? await Task.sleep(for: .milliseconds(1500))
        if !Task.isCancelled { self.reveal = nil }
      }
    }
    .overlay {
      if matches.isEmpty && !search.isEmpty { ContentUnavailableView.search(text: search) }
    }
    .safeAreaInset(edge: .top, spacing: 0) {
      Group {
        if let widget {
          HStack {
            if choices.count > 1 {
              Picker("Widget", selection: self.$widget) {
                ForEach(choices, id: \.self) { type in
                  Label {
                    Text(Entry.label(for: type))
                  } icon: {
                    Entry.symbol(for: type)
                  }.tag(Optional(type))
                }
              }.pickerStyle(.menu).fixedSize()
            } else {
              Text(Entry.label(for: widget))
            }
            if tree.limit(for: widget) == .max {
              Text("\(selection.count) selected").monospacedDigit().foregroundStyle(.secondary)
            } else {
              Text("\(selection.count)/\(tree.limit(for: widget))").monospacedDigit().foregroundStyle(.secondary)
                .accessibilityLabel("\(selection.count) of \(tree.limit(for: widget)) selected")
            }
            Spacer()
            Button("Clear") {
              selection.removeAll()
              self.widget = nil
            }.textCase(nil)
          }
        } else {
          Text("Choose an entry to set the widget type")
        }
      }
      .font(.subheadline)
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, 20).padding(.vertical, 8)
      .background(Color(.systemGroupedBackground))
    }
    .scrollDismissesKeyboard(.immediately)
    .searchable(text: $search, prompt: "Search entries")
    .sheet(item: $details) { entry in EntryDetails(path: entry.name) }
    .navigationTitle("Entries")
    .navigationBarTitleDisplayMode(.inline)
    .toolbar {
      ToolbarItem(placement: .confirmationAction) {
        Button("Done") {
          guard let widget = widget ?? initialWidget else { return }
          apply(selection, widget)
          dismiss()
        }
        .disabled(selection.isEmpty && (initialWidget == nil || (active.isEmpty && missing.isEmpty)))
      }
    }
  }

  private func row(_ entry: Entry, title: Text? = nil) -> some View {
    let selected = selection.contains { $0.name == entry.name }
    return Button {
      if selected {
        selection.removeAll { $0.name == entry.name }
        if selection.isEmpty { widget = nil }
      } else {
        if widget == nil { widget = entry.widget }
        selection.append(entry)
      }
    } label: {
      HStack {
        Label {
          VStack(alignment: .leading) {
            (title ?? Text(entry.title)).foregroundStyle(.primary)
            if title == nil { Text(entry.name).font(.caption).foregroundStyle(.secondary) }
          }
        } icon: {
          WidgetIcon(widget: entry.widget).foregroundStyle(.tint)
        }
        Spacer(minLength: 4)
        if !missing.contains(entry) { EntryValue(name: entry.name) }
        if selected { Image(systemName: "checkmark").foregroundStyle(.tint) }
      }
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .disabled(
      !selected
        && (selection.count >= tree.limit(for: widget)
          || widget.map { !tree.accepts(entry, widget: $0) && !(missing.contains(entry) && entry.widget == $0) } == true)
    )
    .accessibilityAddTraits(selected ? .isSelected : [])
  }
}

struct DashboardEditor: View {
  @Environment(Cloud.self) private var cloud
  @Environment(\.dismiss) private var dismiss
  let id: String
  @Environment(Renderer.self) private var renderer
  @State private var formula: Formula?
  @State private var combine: DashboardRow?
  var body: some View {
    NavigationStack {
      if let row = cloud.state?.dashboards.first(where: { $0.id == id }) {
        editor(row)
          .navigationTitle("Edit dashboard")
          .navigationBarTitleDisplayMode(.inline)
          .toolbar {
            ToolbarItemGroup(placement: .topBarLeading) {
              Button("Undo", systemImage: "arrow.uturn.backward") { cloud.change("undo", row) }.disabled(
                row.undo != true || row.locked == true)
              Button("Redo", systemImage: "arrow.uturn.forward") { cloud.change("redo", row) }.disabled(
                row.redo != true || row.locked == true)
            }
            ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
          }
          .confirmationDialog(
            "Combine dashboards?", isPresented: Binding(get: { combine != nil }, set: { if !$0 { combine = nil } }),
            titleVisibility: .visible, presenting: combine
          ) { other in
            Button("Combine", role: .destructive) { cloud.change("combine", row, extra: ["target": other.id]) }
          } message: { other in
            Text(
              "Move the panes from \(other.title) here and close that dashboard. Its notes and computed entries stay with the closed dashboard."
            )
          }
          .sheet(item: $formula) { item in FormulaEditor(dashboard: row, initial: item) }
      } else {
        Text("Dashboard unavailable")
      }
    }
  }

  private func editor(_ row: DashboardRow) -> some View {
    let panels = row.panes ?? []
    let active = panels.first { $0.id == row.focus } ?? panels.first
    return List {
      if row.locked == true {
        Button("Unlock dashboard", systemImage: "lock.open") { cloud.change("lock", row, value: "false") }
      }
      Section("Panes") {
        ForEach(panels) { panel in
          HStack {
            Button {
              cloud.change("focus", row, pane: panel.id)
            } label: {
              Label {
                VStack(alignment: .leading) {
                  Text(panel.label).foregroundStyle(Color.primary)
                  if !panel.entries.isEmpty {
                    Text(panel.entries.joined(separator: ", ")).lineLimit(1).font(.caption).foregroundStyle(
                      Color.secondary)
                  }
                }
              } icon: {
                WidgetIcon(widget: panel.type)
              }
            }.buttonStyle(.borderless)
            Spacer()
            if panel.id == active?.id { Image(systemName: "checkmark").foregroundStyle(.tint) }
            Menu("Pane actions", systemImage: "ellipsis") {
              paneActions(row, panel)
            }.labelStyle(.iconOnly).disabled(row.locked == true)
          }
          .contentShape(Rectangle())
          .contextMenu {
            if row.locked != true { paneActions(row, panel) }
          }
          .moveDisabled(row.locked == true)
        }
        .onMove { offsets, to in
          guard let from = offsets.first, to != from, to != from + 1 else { return }
          let forward = to > from
          let target = panels[forward ? to - 1 : to]
          cloud.change(
            "reorder", row, pane: panels[from].id, extra: ["target": target.id, "side": forward ? "right" : "left"])
        }
        if let active, row.locked != true {
          Button("Add pane", systemImage: "plus") { split(row, active, active.right ? "row" : "column") }.disabled(
            !active.right && !active.down)
        }
      }
      if row.locked != true {
        let others = (cloud.state?.dashboards ?? []).filter {
          !$0.folder && $0.id != row.id && $0.scope == row.scope && $0.locked != true
        }
        if !others.isEmpty {
          Menu("Combine with", systemImage: "rectangle.split.2x1") {
            ForEach(others) { other in Button(other.title) { combine = other } }
          }
        }
      }
      Section("Computed") {
        ForEach(row.computed ?? []) { entry in
          Button(entry.name) { formula = entry }
            .swipeActions {
              Button("Delete", role: .destructive) { cloud.change("formula", row, extra: ["target": entry.name]) }
            }
        }
        Button("New computed entry…", systemImage: "plus") { formula = Formula(name: "", formula: "") }
      }.disabled(row.locked == true)
    }
    .environment(\.editMode, .constant(panels.count > 1 && row.locked != true ? .active : .inactive))
  }
  @ViewBuilder private func paneActions(_ row: DashboardRow, _ panel: DashboardPane) -> some View {
    Menu(panel.type == nil ? "Add widget" : "Change widget", systemImage: "rectangle.grid.2x2") {
      ForEach(cloud.state?.widgets ?? []) { choice in
        Button(choice.name) {
          let kept =
            choice.entries
            ? panel.entries.filter { path in
              guard let tree = renderer.tree else { return true }
              return !tree.entries.contains { $0.name == path }
                || tree.accepts(Entry(name: path, widget: choice.id), widget: choice.id)
            } : []
          cloud.change(
            "widget", row, pane: panel.id, value: choice.id, entries: kept,
            extra: ["previous": panel.widget ?? ""])
        }.disabled(
          choice.id == panel.type)
      }
      Button("Clear pane") { cloud.change("widget", row, pane: panel.id) }
    }
    Button("Split right", systemImage: "rectangle.split.2x1") { split(row, panel, "row") }.disabled(
      !panel.right)
    Button("Split down", systemImage: "rectangle.split.1x2") { split(row, panel, "column") }.disabled(
      !panel.down)
    if (row.panes?.count ?? 0) > 1 {
      Button("Move to new dashboard", systemImage: "rectangle.portrait.on.rectangle.portrait") {
        cloud.change("detach", row, pane: panel.id)
      }
    }
    Button("Close pane", systemImage: "xmark", role: .destructive) {
      cloud.change("remove", row, pane: panel.id)
    }
  }

  private func split(_ row: DashboardRow, _ panel: DashboardPane, _ direction: String) {
    cloud.change("split", row, pane: panel.id, extra: ["direction": direction])
  }
}

private struct FormulaEditor: View {
  @Environment(Cloud.self) private var cloud
  @Environment(Renderer.self) private var renderer
  @Environment(\.dismiss) private var dismiss
  let dashboard: DashboardRow
  let initial: Formula
  @State private var name = ""
  @State private var formula = ""
  @State private var unit = ""
  @State private var error: String?
  var body: some View {
    NavigationStack {
      Form {
        TextField("Name", text: $name).disabled(!initial.name.isEmpty)
        TextField("Formula", text: $formula, axis: .vertical).font(.body.monospaced())
        TextField("Output unit (optional)", text: $unit)
        if let error { Text(error).foregroundStyle(.red) }
      }.autocorrectionDisabled().textInputAutocapitalization(.never)
        .navigationTitle(initial.name.isEmpty ? "New computed entry" : "Edit \(initial.name)")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
          name = initial.name
          formula = initial.formula
          unit = initial.unit ?? ""
        }
        .toolbar {
          ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
          ToolbarItem(placement: .confirmationAction) {
            Button("Save") { save() }.disabled(name.isEmpty || formula.isEmpty)
          }
        }
    }
  }
  private func save() {
    Task {
      var input = ["name": name, "formula": formula]
      if !unit.isEmpty { input["unit"] = unit }
      do {
        _ = try await renderer.view.callAsyncJavaScript(
          "window.studio.check(input)", arguments: ["input": input], in: nil, contentWorld: .page)
        input["target"] = name
        cloud.change("formula", dashboard, value: formula, extra: input)
        dismiss()
      } catch {
        self.error =
          (error as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String ?? error.localizedDescription
      }
    }
  }
}
