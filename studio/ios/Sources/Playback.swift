import SwiftUI
import WebKit

/// Studio owns the playback clock and maps the compressed timeline to log time.
@MainActor @Observable
final class Playback: NSObject, WKScriptMessageHandler {
  var percent = 0.0
  var elapsed = "0:00.00"
  var duration = "0:00.00"
  var speed = 1.0
  var speeds: [Double] = []
  var playing = false
  var live = false
  var following = false
  fileprivate var marks: [Mark] = []
  fileprivate var scrubbing = false
  fileprivate var preview: ScrubPreview?

  private weak var view: WKWebView?
  private var lastSeek = -Double.infinity

  private weak var values: EntryValues?

  func attach(_ renderer: Renderer) {
    values = renderer.values
    let view = renderer.view
    self.view = view
    view.configuration.userContentController.removeScriptMessageHandler(forName: "playback")
    view.configuration.userContentController.add(self, name: "playback")
  }

  func watch() {
    command("watchPlayback(state => window.webkit.messageHandlers.playback?.postMessage(state))")
  }

  func command(_ expression: String) {
    view?.evaluateJavaScript("window.studio.\(expression)", completionHandler: nil)
  }

  fileprivate func editing(_ active: Bool) {
    scrubbing = active
    preview = nil
    scrub(percent)
  }

  func scrub(_ value: Double) {
    percent = value
    let now = ProcessInfo.processInfo.systemUptime
    // Preview while dragging without queueing a WebKit call for every touch sample.
    guard !scrubbing || now - lastSeek >= 0.05 else { return }
    lastSeek = now
    view?.evaluateJavaScript("window.studio.seekPercent(\(value))") { [weak self] result, _ in
      guard let self, scrubbing, let result, let data = try? JSONSerialization.data(withJSONObject: result) else {
        return
      }
      preview = try? JSONDecoder().decode(ScrubPreview.self, from: data)
    }
  }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    guard let data = message.body as? [String: Any] else { return }
    if let duration = data["duration"] as? String {
      self.duration = duration
      speeds = data["speeds"] as? [Double] ?? []
      marks = (data["marks"] as? [[String: Any]] ?? []).compactMap(Mark.init)
    }
    if let position = data["percent"] as? Double {
      if !scrubbing { percent = position }
      values?.refresh()
      elapsed = data["elapsed"] as? String ?? elapsed
      live = data["live"] as? Bool ?? false
      following = data["following"] as? Bool ?? false
      playing = data["playing"] as? Bool ?? false
      speed = data["speed"] as? Double ?? speed
    }
  }
}

private struct Mark {
  let start: Double
  let end: Double
  let color: Color
  let row: CGFloat

  static func color(for kind: String) -> Color {
    switch kind {
    case "auto": .green
    case "teleop": .blue
    case "test": .purple
    case "estop", "error": .red
    case "warning": .orange
    case "shift": .yellow
    default: .secondary
    }
  }

  init?(_ data: [String: Any]) {
    guard let start = data["start"] as? Double, let end = data["end"] as? Double,
      let kind = data["kind"] as? String
    else { return nil }
    self.start = start / 100
    self.end = end / 100
    color = Self.color(for: kind)
    switch kind {
    case "enabled", "auto", "teleop", "test", "estop": row = 1
    case "error", "warning": row = 0
    case "shift": row = 2
    default: return nil
    }
  }
}

private struct ScrubPreview: Decodable {
  struct Item: Decodable {
    let kind: String
    let label: String
    let range: String
    let progress: String
  }
  let elapsed: String
  let items: [Item]
  let more: Int
}

private struct ScrubTooltip: View {
  let preview: ScrubPreview

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      Text(preview.elapsed).font(.subheadline.bold())
      ForEach(preview.items.indices, id: \.self) { index in
        let item = preview.items[index]
        HStack(alignment: .firstTextBaseline, spacing: 6) {
          Circle().fill(Mark.color(for: item.kind)).frame(width: 8, height: 8)
          VStack(alignment: .leading, spacing: 2) {
            Text(item.label).fontWeight(.medium).lineLimit(2)
            ViewThatFits(in: .horizontal) {
              HStack {
                Text(item.range).fixedSize()
                Spacer(minLength: 8)
                Text(item.progress).fixedSize()
              }
              VStack(alignment: .leading) {
                Text(item.range)
                Text(item.progress)
              }
            }.foregroundStyle(.secondary)
          }
        }
      }
      if preview.more > 0 { Text("\(preview.more) more alerts").foregroundStyle(.secondary) }
    }
    .font(.caption).monospacedDigit()
    .padding(.horizontal, 12).padding(.vertical, 8)
    .background(.thickMaterial, in: RoundedRectangle(cornerRadius: 12))
    .shadow(color: .black.opacity(0.15), radius: 5, y: 2)
    .fixedSize(horizontal: preview.items.isEmpty, vertical: true)
  }
}

private struct CursorSlider: View {
  let playback: Playback

  var body: some View {
    Slider(value: Binding(get: { playback.percent }, set: playback.scrub), in: 0...100) {
      Text("Playback position")
    } onEditingChanged: { editing in
      playback.editing(editing)
    }
    .accessibilityValue("\(playback.elapsed) of \(playback.duration)")
    .overlay {
      if playback.scrubbing, let preview = playback.preview {
        GeometryReader { geometry in
          let width = geometry.size.width
          let x = width * playback.percent / 100
          ScrubTooltip(preview: preview)
            .frame(maxWidth: preview.items.isEmpty ? nil : min(332, width))
            .alignmentGuide(.leading) { size in -max(0, min(width - size.width, x - size.width / 2)) }
            .alignmentGuide(.top) { size in size.height + 20 }
            .frame(width: width, height: geometry.size.height, alignment: .topLeading)
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
      }
    }
  }
}

private struct LiveButton: View {
  let playback: Playback

  var body: some View {
    Button {
      playback.command(playback.following ? "togglePlayback()" : "goLive()")
    } label: {
      HStack(spacing: 5) {
        Circle().fill(playback.following ? Color.red : Color.secondary).frame(width: 7, height: 7)
        Text(playback.following ? "Live" : "Go live")
      }
      .font(.subheadline.weight(.medium))
      .foregroundStyle(playback.following ? Color.primary : Color.accentColor)
      .frame(minHeight: 44)
      .contentShape(Rectangle())
    }
    .accessibilityHint(playback.following ? "Pause at the latest sample" : "Follow the latest samples")
  }
}

struct EntryCursor: View {
  let renderer: Renderer
  var body: some View {
    let playback = renderer.playback
    let available = renderer.tree?.entries.isEmpty == false
    HStack(spacing: 12) {
      if playback.live { LiveButton(playback: playback) }
      VStack(alignment: .leading) {
        Text(available ? playback.elapsed : "—")
        if !playback.live { Text(available ? playback.duration : "—").foregroundStyle(.secondary) }
      }
      .font(.footnote.monospaced())
      TimelineTrack(playback: playback).accessibilityHidden(!available)
    }
    .padding(.horizontal)
    .padding(.vertical, 4)
    .background(.bar)
    .disabled(!available)
  }
}

private struct TimelineTrack: View {
  let playback: Playback
  var body: some View {
    VStack(spacing: 0) {
      if !playback.marks.isEmpty {
        SwiftUI.Canvas { context, size in
          for mark in playback.marks {
            let rect = CGRect(
              x: mark.start * size.width, y: mark.row * 5,
              width: max(2, (mark.end - mark.start) * size.width), height: 4)
            context.fill(Path(roundedRect: rect, cornerRadius: 2), with: .color(mark.color))
          }
        }
        .frame(height: 14)
        .overlay {
          GeometryReader { geometry in
            Color.clear.contentShape(Rectangle())
              .gesture(
                DragGesture(minimumDistance: 0)
                  .onChanged { drag in
                    playback.scrubbing = true
                    playback.scrub(max(0, min(100, drag.location.x / max(1, geometry.size.width) * 100)))
                  }
                  .onEnded { _ in playback.editing(false) }
              )
          }
        }
        .accessibilityHidden(true)
      }
      CursorSlider(playback: playback)
    }
  }
}

struct PlaybackControls: View {
  let renderer: Renderer
  private var playback: Playback { renderer.playback }

  var body: some View {
    VStack(spacing: 0) {
      TimelineTrack(playback: playback)
      HStack(spacing: 0) {
        Button {
          playback.command("step(-1)")
        } label: {
          Image(systemName: "backward.frame.fill").frame(width: 44, height: 44)
        }.accessibilityLabel("Previous frame")
        Button {
          playback.command("togglePlayback()")
        } label: {
          Image(systemName: playback.playing ? "pause.fill" : "play.fill")
            .font(.title2).frame(width: 44, height: 44)
        }.accessibilityLabel(playback.playing ? "Pause" : "Play")
        Button {
          playback.command("step(1)")
        } label: {
          Image(systemName: "forward.frame.fill").frame(width: 44, height: 44)
        }.accessibilityLabel("Next frame")
        Spacer()
        HStack(spacing: 4) {
          Text(playback.elapsed)
          if !playback.live { Text("/ \(playback.duration)").foregroundStyle(.secondary) }
        }
        .font(.footnote.monospacedDigit())
        .lineLimit(1)
        .minimumScaleFactor(0.7)
        .accessibilityElement(children: .combine)
        Spacer()
        if playback.live { LiveButton(playback: playback) }
        Menu {
          Picker(
            "Playback speed", selection: Binding(get: { playback.speed }, set: { playback.command("setSpeed(\($0))") })
          ) {
            ForEach(playback.speeds, id: \.self) { speed in
              Text("\(speed.formatted())×").tag(speed)
            }
          }
        } label: {
          Text("\(playback.speed.formatted())×").font(.body.weight(.medium)).frame(minWidth: 48, minHeight: 44)
        }
        .accessibilityLabel("Playback speed")
        .accessibilityValue("\(playback.speed.formatted())×")
        Menu {
          TimelineOptions()
        } label: {
          Image(systemName: "ellipsis.circle").frame(width: 44, height: 44)
        }
        .accessibilityLabel("Timeline options")
      }
      .buttonStyle(.plain)
    }
    .padding(.horizontal)
    .padding(.top, 4)
    .onDisappear { playback.command("pausePlayback()") }
  }
}
