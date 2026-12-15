import SwiftUI

/// The bar scrubs in pane order. The minimap uses the desktop layout, including its saved sizes.
struct PaneSwitcher<Content: View, Playback: View>: View {
  let panels: [DashboardPane]
  let rects: [PaneRect]
  let active: String
  let focus: (String) -> Void
  let add: (() -> Void)?
  @ViewBuilder let content: () -> Content
  @ViewBuilder let playback: () -> Playback
  @Environment(\.accessibilityReduceMotion) private var reduced
  @GestureState private var dragging = false
  @State private var position: CGFloat?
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
    VStack(spacing: 0) {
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
                Entry.symbol(for: item.type ?? "").font(.largeTitle).foregroundStyle(.tint)
                Text(item.label).font(.headline)
              }.offset(x: (CGFloat(target) - shown) * width).accessibilityHidden(true)
            }
          }
        }.frame(width: width, height: frame.size.height).clipped()
          .simultaneousGesture(swipe(width: width))
          .overlay(alignment: .topTrailing) {
            if !keyboard && panels.count > 1 && rects.count == panels.count && (panels[index].type != nil || dragging) {
              map.opacity(visible ? 1 : 0).allowsHitTesting(visible).accessibilityHidden(true)
                .animation(reduced ? nil : .easeOut(duration: 0.14), value: visible)
                .padding(.trailing, 10).padding(.top, 42)
            }
          }
      }
      VStack(spacing: 0) {
        playback()
        if !keyboard && (panels.count > 1 || add != nil) { bar }
      }.background(.bar)
    }
    .onChange(of: active) {
      position = nil
      reveal()
    }
    .onChange(of: dragging) { if !dragging && position != nil { settle(index) } }
    .task(id: activity) {
      guard visible else { return }
      try? await Task.sleep(for: .milliseconds(1500))
      if !Task.isCancelled && !dragging { visible = false }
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
    withAnimation(motion) { position = nil }
    if next != index { focus(panels[next].id) }
  }

  private func swipe(width: CGFloat) -> some Gesture {
    DragGesture(minimumDistance: 8)
      .updating($dragging) { _, state, _ in state = true }
      .onChanged { event in
        guard panels.count > 1, event.startLocation.y < 36, event.startLocation.x > 20,
          event.startLocation.x < width - 20,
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
        let speed = event.velocity.width
        let delta = abs(speed) > 500 ? (speed < 0 ? 1 : -1) : Int((-event.translation.width / width).rounded())
        settle(index + delta)
      }
  }

  private var bar: some View {
    GeometryReader { frame in
      let total = step * CGFloat(panels.count)
      let width = min(total, max(0, frame.size.width - (add == nil ? 0 : controlHeight + spacing)))
      let origin = min(0, max(width - total, width / 2 - (CGFloat(index) + 0.5) * step))
      HStack(spacing: spacing) {
        if panels.count > 1 {
          HStack(spacing: 0) {
            ForEach(Array(panels.enumerated()), id: \.element.id) { i, item in
              Button {
                settle(i)
              } label: {
                Entry.symbol(for: item.type ?? "").font(.system(size: 20, weight: .medium))
                  .frame(width: step, height: controlHeight).contentShape(Rectangle())
              }.accessibilityLabel("Pane \(i+1), \(item.label)")
                .accessibilityAddTraits(item.id == active ? .isSelected : [])
            }
          }
          .background(alignment: .leading) {
            Capsule().fill(.primary.opacity(0.13)).frame(width: step - 8, height: controlHeight - 8)
              .offset(x: 4 + highlight * step)
          }
          .offset(x: origin)
          .frame(width: width, alignment: .leading).clipShape(Capsule())
          .paneGlass()
          .contentShape(Rectangle())
          .highPriorityGesture(
            DragGesture(minimumDistance: 6)
              .updating($dragging) { _, state, _ in state = true }
              .onChanged { event in
                if position == nil { reveal() }
                position = min(last, max(0, (event.location.x - origin) / step - 0.5))
              }
              .onEnded { _ in settle(Int(highlight.rounded())) }
          )
          .animation(motion, value: index)
        }
        if let add {
          Button(action: add) {
            Image(systemName: "plus").font(.system(size: 20, weight: .semibold))
              .frame(width: controlHeight, height: controlHeight).paneGlass().contentShape(Rectangle())
          }.accessibilityLabel("Add pane")
        }
      }.buttonStyle(.plain).frame(maxWidth: .infinity)
    }.frame(height: controlHeight).padding(.horizontal, 16).padding(.bottom, 4)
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
      background(.regularMaterial, in: Capsule()).overlay(Capsule().strokeBorder(.quaternary))
    }
  }
}
