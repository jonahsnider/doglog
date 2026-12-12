import SwiftUI

struct DashboardEditor: View {
  @Environment(\.dismiss) private var dismiss
  @State private var draft: Dashboard
  private let heading: String
  private let tree: EntryTree
  private let save: (Dashboard) -> Void

  init(
    dashboard: Dashboard, tree: EntryTree, isNew: Bool = false, save: @escaping (Dashboard) -> Void
  ) {
    _draft = State(initialValue: dashboard)
    heading = dashboard.panels.isEmpty ? "New Dashboard" : isNew ? "Save Dashboard" : "Edit Dashboard"
    self.tree = tree
    self.save = save
  }

  var body: some View {
    let title = draft.title.trimmingCharacters(in: .whitespacesAndNewlines)
    NavigationStack {
      Form {
        Section("Name") {
          TextField("Dashboard name", text: $draft.title)
            .submitLabel(.done)
        }

        Section {
          ForEach(draft.panels) { panel in
            if !panel.entries.isEmpty {
              NavigationLink {
                EntryPicker(tree: tree, selected: panel.entries, widget: panel.widget) { selection, widget in
                  if let index = draft.panels.firstIndex(where: { $0.id == panel.id }) {
                    draft.panels[index].setEntries(selection, widget: widget)
                  }
                }
              } label: {
                Label {
                  VStack(alignment: .leading) {
                    Text(panel.widget.capitalized)
                    Text(summary(panel.entries))
                      .font(.subheadline).foregroundStyle(.secondary).lineLimit(2)
                  }
                } icon: {
                  Entry.symbol(for: panel.widget)
                }
              }
            }
          }
          .onDelete { draft.panels.remove(atOffsets: $0) }
          .onMove { draft.panels.move(fromOffsets: $0, toOffset: $1) }

          NavigationLink {
            EntryPicker(tree: tree, selected: []) { selection, widget in
              draft.panels.append(Panel(entries: selection, widget: widget))
            }
          } label: {
            Label("Add widget", systemImage: "plus")
              .foregroundStyle(.tint)
          }
        } header: {
          HStack {
            Text("Widgets")
            Spacer()
            if !draft.panels.isEmpty { EditButton().textCase(nil) }
          }
        }
      }
      .navigationTitle(heading)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button("Cancel") { dismiss() }
        }
        ToolbarItem(placement: .confirmationAction) {
          Button("Save") {
            draft.title = title
            save(draft)
            dismiss()
          }
          .disabled(title.isEmpty || draft.panels.isEmpty)
        }
      }
    }
  }

  private func summary(_ entries: [Entry]) -> String {
    let titles = entries.map(\.title)
    // Left and right motors, for example, often log the same field names.
    let labels = Set(titles).count == entries.count ? titles : entries.map(\.name)
    return labels.joined(separator: ", ")
  }
}

struct EntryPicker: View {
  @Environment(\.dismiss) private var dismiss
  @State private var search = ""
  @State private var widget: String?
  @State private var selection: [Entry]
  private let tree: EntryTree
  private let active: [Entry]
  private let missing: [Entry]
  private let apply: ([Entry], String) -> Void

  init(tree: EntryTree, selected: [Entry], widget: String? = nil, apply: @escaping ([Entry], String) -> Void) {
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
    List {
      if !missing.isEmpty && search.isEmpty {
        Section("Unavailable in this log") {
          ForEach(missing, content: { row($0) })
        }
      }
      if !active.isEmpty && search.isEmpty {
        Section("Active") {
          ForEach(active) { row($0) }
        }
      }
      EntryRows(
        tree: tree, sections: matches, defaults: tree.expanded(for: active), search: search, selected: selection
      ) {
        entry, title in
        row(entry, title: title)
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
                    Text(type.capitalized)
                  } icon: {
                    Entry.symbol(for: type)
                  }.tag(Optional(type))
                }
              }.pickerStyle(.menu).fixedSize()
            } else {
              Text(widget.capitalized)
            }
            Text("\(selection.count)/\(tree.limit)").monospacedDigit().foregroundStyle(.secondary)
              .accessibilityLabel("\(selection.count) of \(tree.limit) selected")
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
    .searchable(text: $search, prompt: "Search entries")
    .navigationTitle("Entries")
    .navigationBarTitleDisplayMode(.inline)
    .toolbar {
      ToolbarItem(placement: .confirmationAction) {
        Button("Done") {
          guard let widget else { return }
          apply(selection, widget)
          dismiss()
        }
        .disabled(selection.isEmpty)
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
          entry.symbol.foregroundStyle(.tint)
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
        && (selection.count >= tree.limit
          || widget.map { !tree.accepts(entry, widget: $0) && !(missing.contains(entry) && entry.widget == $0) } == true)
    )
    .accessibilityAddTraits(selected ? .isSelected : [])
  }
}
