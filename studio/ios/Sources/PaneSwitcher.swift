import SwiftUI

/// The bar scrubs in pane order. The minimap uses the desktop layout, including its saved sizes.
struct PaneSwitcher<Content: View, Playback: View>: View {
  @Environment(Renderer.self) private var renderer
  let title: String
  let panels: [DashboardPane]
  let rects: [PaneRect]
  let active: String
  let focus: (String) -> Void
  let add: (() -> Void)?
  @ViewBuilder let content: () -> Content
  @ViewBuilder let playback: () -> Playback
  @Environment(\.accessibilityReduceMotion) private var systemReduceMotion
  @AppStorage("reduceMotion") private var reduceMotion = false
  private var reduced: Bool { systemReduceMotion || reduceMotion }
  @GestureState private var dragging = false
  @State private var position: CGFloat?
  @State private var scrubFirst: Int?
  @State private var visible = false
  @State private var keyboard = false
  @State private var activity = 0

  private let step: CGFloat = 48
  private let controlHeight: CGFloat = 44
  private let spacing: CGFloat = 12
  private let mapSize = CGSize(width: 68, height: 42.5)
  private var index: Int { panels.firstIndex { $0.id == active } ?? 0 }
  private var last: CGFloat { CGFloat(panels.count - 1) }
  private var shown: CGFloat { position ?? CGFloat(index) }
  private var highlight: CGFloat { min(last, max(0, shown)) }
  private var motion: Animation? { reduced ? nil : .smooth(duration: 0.23) }

  var body: some View {
    GeometryReader { frame in
      let width = frame.size.width
      ZStack {
        content().frame(maxWidth: .infinity, maxHeight: .infinity)
          .offset(x: reduced ? 0 : (CGFloat(index) - shown) * width)
        if !reduced, let position, position != CGFloat(index) {
          let target = position > CGFloat(index) ? Int(ceil(position)) : Int(floor(position))
          if panels.indices.contains(target) {
            let item = panels[target]
            VStack(spacing: 10) {
              Entry.symbol(for: item.type, size: 34).foregroundStyle(.tint)
              Text(item.label).font(.headline)
            }.offset(x: (CGFloat(target) - shown) * width).accessibilityHidden(true)
          }
        }
      }.frame(width: width, height: frame.size.height)
        .clipped()
        .animation(position == nil ? motion : nil, value: position == nil)
        .simultaneousGesture(swipe(width: width, widgetHeader: true), including: hasHeader ? .all : .subviews)
        .toolbar {
          ToolbarItem(placement: .principal) {
            ViewerTitle(title: title, sources: renderer.sources.filter { !$0.hidden })
              .frame(minWidth: min(150, width * 0.4), minHeight: 44)
              .contentShape(Rectangle())
              .simultaneousGesture(swipe(width: width), including: panels.count > 1 ? .all : .subviews)
          }
        }
        .overlay(alignment: .topTrailing) {
          if !keyboard && panels.count > 1 && rects.count == panels.count && (panels[index].type != nil || dragging) {
            map.opacity(visible ? 1 : 0).allowsHitTesting(visible).accessibilityHidden(true)
              .animation(reduced ? nil : .easeOut(duration: 0.14), value: visible)
              .padding(.trailing, 10).padding(.top, 42)
          }
        }
    }
    .safeAreaInset(edge: .bottom, spacing: 0) {
      VStack(spacing: 0) {
        playback()
        if !keyboard && (panels.count > 1 || add != nil) { bar }
      }
    }
    .onChange(of: active) {
      position = nil
      scrubFirst = nil
      reveal()
    }
    .onChange(of: dragging) { if !dragging && position != nil { settle(index) } }
    .task(id: activity) {
      guard visible else { return }
      try? await Task.sleep(for: .milliseconds(1500))
      if !Task.isCancelled && position == nil { visible = false }
    }
    .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in
      keyboard = true
    }
    .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
      keyboard = false
    }
  }

  private func reveal() {
    visible = true
    activity += 1
  }

  private func settle(_ target: Int) {
    reveal()
    let next = panels.indices.contains(target) ? target : index
    position = nil
    scrubFirst = nil
    if next != index { focus(panels[next].id) }
  }

  private var hasHeader: Bool {
    let panel = panels[index]
    return panels.count > 1 && panel.type != nil && panel.type != "notepad" && !panel.needsEntries
  }

  private func swipe(width: CGFloat, widgetHeader: Bool = false) -> some Gesture {
    DragGesture(minimumDistance: 8)
      .updating($dragging) { _, state, _ in state = true }
      .onChanged { event in
        // Only the embedded renderer has a 36-point pane header.
        guard
          !widgetHeader
            || (event.startLocation.y < 36 && event.startLocation.x > 20 && event.startLocation.x < width - 20)
        else { return }
        guard panels.count > 1, width > 0,
          abs(event.translation.width) > abs(event.translation.height)
        else { return }
        if position == nil { reveal() }
        let raw = CGFloat(index) - event.translation.width / width
        let past = raw < 0 ? -raw : raw - last
        let resistance = 1 - 1 / (1 + 0.55 * max(0, past))
        position = past <= 0 ? raw : raw < 0 ? -resistance : last + resistance
      }
      .onEnded { event in
        guard position != nil else { return }
        guard abs(event.translation.width) > abs(event.translation.height) else {
          settle(index)
          return
        }
        let speed = event.velocity.width
        let delta = abs(speed) > 500 ? (speed < 0 ? 1 : -1) : Int((-event.translation.width / width).rounded())
        settle(index + delta)
      }
  }

  private func nextScrollStart(first: Int, end: Int) -> Int? {
    guard scrubFirst != nil, first < end else { return nil }
    let selected = Int(highlight.rounded())
    if selected == first && first > 0 { return first - 1 }
    if selected == end && end < panels.count - 1 { return first + 1 }
    return nil
  }

  private var bar: some View {
    GeometryReader { frame in
      let total = step * CGFloat(panels.count)
      let available = frame.size.width - (add == nil ? 0 : step + spacing)
      let count = min(panels.count, max(1, Int(available / step)))
      let first = min(panels.count - count, max(0, scrubFirst ?? (index - count / 2)))
      let end = first + count - 1
      let origin = -CGFloat(first) * step
      let next = nextScrollStart(first: first, end: end)
      HStack(spacing: spacing) {
        if panels.count > 1 {
          Picker(
            "Panes",
            selection: Binding(
              get: { Int(highlight.rounded()) },
              set: { if !dragging { settle($0) } }
            )
          ) {
            ForEach(Array(panels.enumerated()), id: \.element.id) { i, item in
              Entry.symbol(for: item.type)
                .accessibilityLabel("Pane \(i+1), \(item.label)")
                .tag(i)
            }
          }
          .pickerStyle(.segmented)
          .controlSize(.large)
          .frame(width: total)
          .animation(motion) { $0.offset(x: origin) }
          .frame(width: CGFloat(count) * step, alignment: .leading).clipShape(Capsule())
          .mask {
            let fade = 1 / CGFloat(max(2, count))
            LinearGradient(
              stops: [
                .init(color: first > 0 ? .black.opacity(0.25) : .black, location: 0),
                .init(color: .black, location: fade),
                .init(color: .black, location: 1 - fade),
                .init(color: end < panels.count - 1 ? .black.opacity(0.25) : .black, location: 1),
              ], startPoint: .leading, endPoint: .trailing)
          }
          .paneGlass()
          .contentShape(Rectangle())
          .simultaneousGesture(
            DragGesture(minimumDistance: 6)
              .updating($dragging) { _, state, _ in state = true }
              .onChanged { event in
                if position == nil { reveal() }
                scrubFirst = first
                position = min(CGFloat(end), max(CGFloat(first), (event.location.x - origin) / step - 0.5))
              }
              .onEnded { _ in settle(Int(highlight.rounded())) }
          )
          .task(id: next) {
            guard let next else { return }
            try? await Task.sleep(for: .milliseconds(350))
            guard !Task.isCancelled, dragging, let position else { return }
            scrubFirst = next
            self.position = position + CGFloat(next - first)
          }
        }
        if let add {
          if #available(iOS 26, *) {
            Button("Add pane", systemImage: "plus", action: add)
              .labelStyle(.iconOnly)
              .buttonStyle(.glass(.regular.tint(panels.count > 1 ? .primary.opacity(0.08) : nil)))
              .buttonBorderShape(.circle)
              .controlSize(.large)
          } else {
            Button(action: add) {
              Image(systemName: "plus").font(.system(size: 20, weight: .semibold))
                .frame(width: controlHeight, height: controlHeight)
                .background(.regularMaterial, in: Circle())
                .overlay(Circle().strokeBorder(.quaternary))
                .contentShape(Rectangle())
            }.accessibilityLabel("Add pane")
          }
        }
      }.buttonStyle(.plain).frame(maxWidth: .infinity)
    }.frame(height: step).padding(.horizontal, 16).padding(.bottom, 4)
  }

  private var map: some View {
    let first = Int(highlight)
    let a = rects[first]
    let b = rects[min(first + 1, rects.count - 1)]
    let t = highlight - CGFloat(first)
    let selected = PaneRect(
      paneId: active, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t,
      width: a.width + (b.width - a.width) * t, height: a.height + (b.height - a.height) * t)
    return ZStack(alignment: .topLeading) {
      ForEach(rects, id: \.paneId) { rect in
        tile(rect, .primary.opacity(0.22))
      }
      tile(selected, .accentColor)
    }.frame(width: mapSize.width, height: mapSize.height, alignment: .topLeading)
      .animation(motion, value: index)
      .contentShape(Rectangle())
      .onTapGesture { point in
        if let target = rects.firstIndex(where: { rect in
          CGRect(
            x: rect.x * mapSize.width, y: rect.y * mapSize.height, width: rect.width * mapSize.width,
            height: rect.height * mapSize.height
          ).contains(point)
        }) {
          settle(target)
        }
      }
      .padding(6).background(.regularMaterial, in: RoundedRectangle(cornerRadius: 9))
      .shadow(color: .black.opacity(0.16), radius: 5, y: 2)
  }

  private func tile(_ rect: PaneRect, _ color: Color) -> some View {
    RoundedRectangle(cornerRadius: 3).fill(color)
      .frame(width: max(1, rect.width * mapSize.width - 2), height: max(1, rect.height * mapSize.height - 2))
      .offset(x: rect.x * mapSize.width + 1, y: rect.y * mapSize.height + 1)
  }
}

extension View {
  @ViewBuilder fileprivate func paneGlass() -> some View {
    if #available(iOS 26, *) {
      glassEffect(.regular, in: Capsule())
    } else {
      self
    }
  }
}
