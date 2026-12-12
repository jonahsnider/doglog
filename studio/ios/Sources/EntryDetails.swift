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

struct EntryDetails: View {
  @Environment(\.dismiss) private var dismiss
  @Environment(Renderer.self) private var renderer
  let path: String
  @State private var details: [String: Any]?
  @State private var loading = true

  var body: some View {
    NavigationStack {
      Group {
        if let details, let type = details["type"] as? String, let samples = details["samples"] as? Int {
          List {
            Section {
              Text(path).textSelection(.enabled)
              LabeledContent("Type", value: type)
              LabeledContent("Samples", value: samples.formatted())
              LabeledContent("Value at \(renderer.playback.elapsed)") {
                EntryValue(name: path).environment(renderer.values)
              }
            }
            Section {
              CopyEntryActions(path: path)
            }
            if let metadata = details["metadata"] as? [String: String], !metadata.isEmpty {
              Section("Metadata") {
                ForEach(metadata.keys.sorted(), id: \.self) { key in
                  LabeledContent(key, value: metadata[key] ?? "").textSelection(.enabled)
                }
              }
            }
          }
        } else if loading {
          ProgressView()
        } else {
          ContentUnavailableView("Entry unavailable", systemImage: "exclamationmark.triangle")
        }
      }
      .navigationTitle("Entry Details")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .confirmationAction) {
          Button("Done") { dismiss() }
        }
      }
    }
    .task {
      details =
        try? await renderer.view.callAsyncJavaScript(
          "return window.studio.entryDetails(path)", arguments: ["path": path], in: nil, contentWorld: .page
        ) as? [String: Any]
      loading = false
    }
  }
}
