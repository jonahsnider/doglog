import SwiftUI
import WebKit

struct PaneDivider: Decodable, Identifiable {
  let splitId: String
  let index: Int
  let direction: String
  /// Shares of the dashboard along the split and across it.
  let position, start, end: CGFloat
  /// The first pane on each side.
  let before, after: String
  let highlighted: Bool
  var id: String { "\(splitId)/\(index)" }
  var row: Bool { direction == "row" }
}

/// Resize mode's handles. The renderer owns the layout, its limits and snapping, and shows it while a handle is dragged.
@MainActor @Observable final class PaneResize {
  private struct Places: Decodable {
    let rects: [PaneRect]
    let dividers: [PaneDivider]
  }

  private(set) var rects: [PaneRect] = []
  private(set) var dividers: [PaneDivider]?
  @ObservationIgnored private let renderer: Renderer
  @ObservationIgnored private let save: ([[String: Any]]) -> Void
  @ObservationIgnored private var size = CGSize.zero
  @ObservationIgnored private var next: (divider: PaneDivider, position: CGFloat)?
  @ObservationIgnored private var sending = false

  init(renderer: Renderer, save: @escaping ([[String: Any]]) -> Void) {
    self.renderer = renderer
    self.save = save
  }

  func refresh(_ size: CGSize? = nil) async {
    if let size { self.size = size }
    _ = await call("paneDividers(width, height)")
  }

  /// Send only the latest position, since the finger can move faster than the page draws.
  func drag(_ divider: PaneDivider, to position: CGFloat) {
    next = (divider, position)
    guard !sending else { return }
    sending = true
    Task {
      while let (divider, position) = next {
        next = nil
        _ = await call("dragDivider(splitId, index, position, width, height)", divider, position)
      }
      sending = false
    }
  }

  func drop(_ divider: PaneDivider, at position: CGFloat) {
    next = nil
    finish("dropDivider(splitId, index, position, width, height)", divider, position)
  }

  func reset(_ divider: PaneDivider) {
    finish("resetDivider(splitId, index, width, height)", divider)
  }

  func cancel() {
    next = nil
    Task {
      _ = await call("cancelResize()")
      await refresh()
    }
  }

  private func finish(_ command: String, _ divider: PaneDivider, _ position: CGFloat = 0) {
    Task {
      let result = await call(command, divider, position)
      if let resizes = result?["resizes"] as? [[String: Any]], !resizes.isEmpty { save(resizes) }
    }
  }

  private func call(_ command: String, _ divider: PaneDivider? = nil, _ position: CGFloat = 0) async -> [String: Any]? {
    let result = try? await renderer.view.callAsyncJavaScript(
      "return window.studio." + command,
      arguments: [
        "splitId": divider?.splitId ?? "", "index": divider?.index ?? 0, "position": position,
        "width": size.width, "height": size.height,
      ], in: nil, contentWorld: .page)
    guard let result = result as? [String: Any],
      let data = try? JSONSerialization.data(withJSONObject: result),
      let places = try? JSONDecoder().decode(Places.self, from: data)
    else { return nil }
    rects = places.rects
    dividers = places.dividers
    return result
  }
}

extension Renderer {
  /// Draw headers, notes and empty panes in the renderer, so they can slide with its panes while the app's are hidden.
  func prepareSlide(_ look: [String: Any]) async {
    _ = try? await view.callAsyncJavaScript(
      "await window.studio.prepareSlide(look)", arguments: ["look": look], in: nil, contentWorld: .page)
    // The page has drawn them, but they're only on screen once a snapshot can include them
    let onScreen = WKSnapshotConfiguration()
    onScreen.rect = CGRect(x: 0, y: 0, width: 1, height: 1)
    _ = try? await view.takeSnapshot(configuration: onScreen)
  }

  /// Apply the zoom and a layout that only differs in its pane sizes without loading its widgets again.
  /// Returns once the panes are in place. They slide there after `prepareSlide(_:)`.
  func syncPanes(_ layout: String, zoomed: String?) async -> Bool {
    let result = try? await view.callAsyncJavaScript(
      "return window.studio.syncPanes(JSON.parse(layout), zoomed)",
      arguments: ["layout": layout, "zoomed": zoomed ?? NSNull()], in: nil, contentWorld: .page)
    return result as? Bool == true
  }
}

struct PaneResizeHandles: View {
  let resize: PaneResize
  let size: CGSize
  let panels: [DashboardPane]

  var body: some View {
    ZStack(alignment: .topLeading) {
      ForEach(resize.dividers ?? []) { divider in
        PaneResizeHandle(resize: resize, divider: divider, size: size, label: label(divider))
      }
      if resize.dividers?.isEmpty == true {
        Text("There isn’t enough room to resize these panes.")
          .padding(.horizontal, 20).padding(.vertical, 12)
          .background(.regularMaterial, in: Capsule())
          .frame(width: size.width, height: size.height)
      }
    }
    .coordinateSpace(.named(PaneResizeHandle.space))
    .task(id: size) { await resize.refresh(size) }
  }

  private func label(_ divider: PaneDivider) -> String {
    func name(_ id: String) -> String { panels.first { $0.id == id }?.label ?? "pane" }
    return "Resize \(name(divider.before)) and \(name(divider.after))"
  }
}

private struct PaneResizeHandle: View {
  static let space = "panes"
  /// The tap target across the divider, also left clear at its ends for the dividers it meets.
  private static let target: CGFloat = 44
  let resize: PaneResize
  let divider: PaneDivider
  let size: CGSize
  let label: String
  @State private var origin: CGFloat?
  @GestureState private var dragging = false

  private var extent: CGFloat { max(divider.row ? size.width : size.height, 1) }
  private var length: CGFloat { (divider.end - divider.start) * (divider.row ? size.height : size.width) }

  var body: some View {
    let row = divider.row
    let color = divider.highlighted ? Color.accentColor : Color.secondary
    let hit = max(length - Self.target, Self.target)
    let middle = (divider.start + divider.end) / 2
    ZStack {
      Capsule().fill(color.opacity(divider.highlighted ? 1 : 0.4))
        .frame(width: row ? 2 : max(length - 8, 0), height: row ? max(length - 8, 0) : 2)
      Capsule().fill(color).stroke(Color(.systemBackground), lineWidth: 2)
        .frame(width: row ? 8 : 52, height: row ? 52 : 8)
    }
    .frame(width: row ? Self.target : hit, height: row ? hit : Self.target)
    .contentShape(Rectangle())
    .hoverEffect(.highlight)
    .onTapGesture(count: 2) { resize.reset(divider) }
    .gesture(
      DragGesture(minimumDistance: 1, coordinateSpace: .named(Self.space))
        .updating($dragging) { _, dragging, _ in dragging = true }
        .onChanged { drag in
          if origin == nil { origin = divider.position }
          resize.drag(divider, to: position(drag))
        }
        .onEnded { drag in
          resize.drop(divider, at: position(drag))
          origin = nil
        }
    )
    .onChange(of: dragging) {
      guard !dragging else { return }
      // The system can cancel a drag without ending it, ex. for a call.
      Task {
        guard origin != nil, !dragging else { return }
        origin = nil
        resize.cancel()
      }
    }
    .accessibilityElement()
    .accessibilityLabel(label)
    .accessibilityValue(Text(divider.position, format: .percent.precision(.fractionLength(0))))
    .accessibilityAdjustableAction { direction in
      switch direction {
      case .increment: resize.drop(divider, at: divider.position + 0.05)
      case .decrement: resize.drop(divider, at: divider.position - 0.05)
      @unknown default: break
      }
    }
    .accessibilityAction(named: "Split evenly") { resize.reset(divider) }
    .position(
      x: (row ? divider.position : middle) * size.width, y: (row ? middle : divider.position) * size.height)
  }

  private func position(_ drag: DragGesture.Value) -> CGFloat {
    (origin ?? divider.position) + (divider.row ? drag.translation.width : drag.translation.height) / extent
  }
}
