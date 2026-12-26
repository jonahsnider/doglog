import SwiftUI
import WebKit

struct CopyEntryActions: View {
  @Environment(Renderer.self) private var renderer
  let path: String

  var body: some View {
    Button("Copy name", systemImage: "doc.on.doc") { UIPasteboard.general.string = path }
    Button("Copy value", systemImage: "number.square") {
      Task {
        if let value = try? await renderer.view.callAsyncJavaScript(
          "return window.studio.entryValueForCopy(path)", arguments: ["path": path], in: nil, contentWorld: .page
        ) as? String {
          UIPasteboard.general.string = value
        }
      }
    }
    .disabled(renderer.values.text[path] == nil)
  }
}

struct EntryMetadata: Identifiable {
  let id: String
  let values: [String: String]
}

struct EntryDetails: View {
  @Environment(\.dismiss) private var dismiss
  let metadata: EntryMetadata

  var body: some View {
    NavigationStack {
      List {
        Section(metadata.id) {
          ForEach(metadata.values.keys.sorted(), id: \.self) { key in
            LabeledContent(key, value: metadata.values[key] ?? "").textSelection(.enabled)
          }
        }
      }
      .navigationTitle("Metadata")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .confirmationAction) {
          Button("Done") { dismiss() }
        }
      }
    }
  }
}
