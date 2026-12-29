import SwiftUI
import WebKit

struct PaneActions: View {
  @Environment(Cloud.self) private var cloud
  @Environment(Renderer.self) private var renderer
  let row: DashboardRow
  let panel: DashboardPane
  let splitLayout: Bool
  let editEntries: () -> Void

  var body: some View {
    if !renderer.sources.isEmpty
      && (panel.type == nil || cloud.state?.widgets.contains { $0.id == panel.type && $0.entries } == true)
    {
      Button("Edit entries", systemImage: "list.bullet.indent", action: editEntries)
    }
    Menu(panel.type == nil ? "Add widget" : "Change widget", systemImage: "rectangle.grid.2x2") {
      ForEach(cloud.state?.widgets ?? []) { choice in
        Button(choice.name) {
          cloud.changeWidget(to: choice, in: panel, of: row, renderer: renderer)
        }.disabled(
          choice.id == panel.type)
      }
    }
    if splitLayout {
      Button("Split right", systemImage: "rectangle.split.2x1") {
        cloud.change("split", row, pane: panel.id, extra: ["direction": "row"])
      }.disabled(!panel.right)
      Button("Split down", systemImage: "rectangle.split.1x2") {
        cloud.change("split", row, pane: panel.id, extra: ["direction": "column"])
      }.disabled(!panel.down)
    }
    Button("Close pane", systemImage: "xmark", role: .destructive) {
      cloud.change("remove", row, pane: panel.id)
    }
  }
}

extension Cloud {
  /// Change a pane's widget, keeping the entries the new one can show.
  func changeWidget(to choice: WidgetChoice, in panel: DashboardPane, of row: DashboardRow, renderer: Renderer) {
    Task {
      do {
        var kept: [String] = []
        if choice.entries, !panel.entries.isEmpty {
          // The browser's tree leaves out the entries the dashboard computes.
          let tree = row.computed?.isEmpty == false ? try await renderer.pickerTree() : renderer.tree
          kept = tree?.retained(panel.entries, widget: choice.id) ?? panel.entries
        }
        change(
          "widget", row, pane: panel.id, value: choice.id, entries: kept, extra: ["previous": panel.widget ?? ""])
      } catch { report(error) }
    }
  }
}

struct FormulaEditor: View {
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
        if !initial.name.isEmpty {
          Button("Delete computed entry", role: .destructive) {
            cloud.change("formula", dashboard, extra: ["target": initial.name])
            dismiss()
          }
        }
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
