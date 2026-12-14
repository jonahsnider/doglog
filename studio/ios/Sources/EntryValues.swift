import SwiftUI
import WebKit

/// A path can appear in both the Active section and the tree. Batch rows as they scroll into view.
@MainActor @Observable
final class EntryValues {
  private let view: WKWebView
  private var visible: [String: Int] = [:]
  private var reading = false
  private var requested = false
  private(set) var text: [String: String] = [:]

  init(_ view: WKWebView) {
    self.view = view
  }

  func show(_ name: String) {
    visible[name, default: 0] += 1
    refresh()
  }

  func hide(_ name: String) {
    if let count = visible[name] { visible[name] = count > 1 ? count - 1 : nil }
    if visible.isEmpty { text = [:] }
  }

  func refresh() {
    guard !visible.isEmpty else { return }
    requested = true
    guard !reading else { return }
    reading = true
    Task {
      await Task.yield()
      while requested && !visible.isEmpty {
        requested = false
        let result = try? await view.callAsyncJavaScript(
          "return window.studio.entryValues(names)", arguments: ["names": Array(visible.keys)],
          in: nil, contentWorld: .page)
        let next = result as? [String: String] ?? [:]
        if text != next { text = next }
      }
      reading = false
    }
  }
}

struct EntryValue: View {
  @Environment(EntryValues.self) private var values
  let name: String

  var body: some View {
    Text(values.text[name] ?? "—")
      .font(.footnote.monospaced())
      .foregroundStyle(.secondary)
      .lineLimit(2)
      .multilineTextAlignment(.trailing)
      .frame(maxWidth: 116, alignment: .trailing)
      .fixedSize(horizontal: true, vertical: true)
      .onAppear { values.show(name) }
      .onDisappear { values.hide(name) }
  }
}
