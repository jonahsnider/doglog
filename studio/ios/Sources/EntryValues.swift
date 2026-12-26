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
  @Environment(\.dynamicTypeSize) private var typeSize
  @Environment(EntryValues.self) private var values
  let name: String

  var body: some View {
    let text = values.text[name]?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "—"
    HStack(spacing: 6) {
      Text(text)
      if text.utf8.count == 7, text.first == "#", let rgb = UInt32(text.dropFirst(), radix: 16) {
        RoundedRectangle(cornerRadius: 3)
          .fill(
            Color(red: Double(rgb >> 16) / 255, green: Double((rgb >> 8) & 255) / 255, blue: Double(rgb & 255) / 255)
          )
          .overlay(RoundedRectangle(cornerRadius: 3).strokeBorder(.secondary, lineWidth: 0.5))
          .frame(width: 12, height: 12)
          .accessibilityHidden(true)
      }
    }
    .font(.footnote.monospaced())
    .foregroundStyle(.secondary)
    .lineLimit(2)
    .multilineTextAlignment(typeSize.isAccessibilitySize ? .leading : .trailing)
    .frame(maxWidth: typeSize.isAccessibilitySize ? nil : 116, alignment: .trailing)
    .fixedSize(horizontal: !typeSize.isAccessibilitySize, vertical: true)
    .onAppear { values.show(name) }
    .onDisappear { values.hide(name) }
  }
}
