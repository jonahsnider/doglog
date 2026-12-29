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
  fileprivate var viewStart = 0.0
  fileprivate var viewEnd = 1.0
  fileprivate var hasModes = false
  fileprivate var marks: [Mark] = []
  /// Where the data ends on the track, before room for new live samples or a log's unreadable end.
  fileprivate var end = 100.0
  fileprivate var sections: [Double] = []
  fileprivate var scrubbing = false
  fileprivate var preview: ScrubPreview?

  private weak var view: WKWebView?
  private var target = 0.0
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

  fileprivate func endScrub(commit: Bool) {
    guard scrubbing else { return }
    scrubbing = false
    preview = nil
    if commit { scrub(target) }
  }

  func goToTime(_ text: String) async throws -> String? {
    try await view?.callAsyncJavaScript(
      "return window.studio.goToTime(text)", arguments: ["text": text], in: nil, contentWorld: .page) as? String
  }

  /// The start of a robot mode within 6 points of a touch, or the touch itself. Both are percents of the track.
  fileprivate func snap(_ value: Double, width: Double) -> Double {
    let nearest = sections.min { abs($0 - value) < abs($1 - value) }
    guard let nearest, abs(nearest - value) / 100 * width <= 6 else { return value }
    return nearest
  }

  /// `slop` is how far from the cursor the preview looks for alerts, as a percent of the track.
  func scrub(_ value: Double, slop: Double = 0) {
    target = value
    percent = min(value, end)
    let now = ProcessInfo.processInfo.systemUptime
    // Preview while dragging without queueing a WebKit call for every touch sample.
    guard !scrubbing || now - lastSeek >= 0.05 else { return }
    lastSeek = now
    view?.evaluateJavaScript("window.studio.seekPercent(\(value),\(slop))") { [weak self] result, _ in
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
      hasModes = data["hasModes"] as? Bool ?? false
      end = data["end"] as? Double ?? 100
      sections = data["sections"] as? [Double] ?? []
      marks = (data["marks"] as? [[String: Any]] ?? []).compactMap(Mark.init)
    }
    if let position = data["percent"] as? Double {
      viewStart = (data["viewStart"] as? Double ?? 0) / 100
      viewEnd = (data["viewEnd"] as? Double ?? 100) / 100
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
  let kind: String

  static func color(for kind: String) -> Color {
    switch kind {
    case "auto": .green
    case "teleop": .blue
    case "test": .purple
    case "estop", "error", "unread": .red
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
    self.kind = kind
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
  /// The source the items are from, named while several are visible.
  let source: String?
  let items: [Item]
  let more: Int
}

private struct ScrubTooltip: View {
  let preview: ScrubPreview

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      Text(preview.elapsed).font(.subheadline.bold())
      if let source = preview.source, !preview.items.isEmpty {
        Text(source).foregroundStyle(.secondary).lineLimit(1).truncationMode(.middle)
      }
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

  @GestureState private var dragging = false
  static let inset: CGFloat = 13

  // Keep the grip above the alert lane so only the playhead crosses the data.
  private var thumb: some View {
    Capsule()
      .fill(.primary)
      .frame(width: 1.5, height: 30)
      .overlay(Capsule().stroke(Color(uiColor: .systemBackground), lineWidth: 0.5))
      .overlay(alignment: .top) {
        Capsule().fill(.primary)
          .frame(width: dragging ? 10 : 16, height: 6)
          .offset(y: -5)
      }
  }

  var body: some View {
    GeometryReader { geometry in
      let width = max(1, geometry.size.width - Self.inset * 2)
      thumb
        .position(x: Self.inset + width * playback.percent / 100, y: geometry.size.height / 2)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .contentShape(Rectangle())
        .gesture(
          DragGesture(minimumDistance: 0)
            .updating($dragging) { _, active, _ in active = true }
            .onChanged { drag in
              playback.scrubbing = true
              let touch = max(0, min(100, (drag.location.x - Self.inset) / width * 100))
              playback.scrub(playback.snap(touch, width: width), slop: 4 / width * 100)
            }
            .onEnded { _ in playback.endScrub(commit: true) }
        )
    }
    .frame(height: 44)
    .onChange(of: dragging) { if !dragging { playback.endScrub(commit: false) } }
    .onDisappear { playback.endScrub(commit: false) }
    .accessibilityRepresentation {
      Slider(value: Binding(get: { playback.percent }, set: { playback.scrub($0) }), in: 0...100) {
        Text("Playback position")
      }
      .accessibilityValue("\(playback.elapsed) of \(playback.duration)")
    }
    .overlay {
      if playback.scrubbing, let preview = playback.preview {
        GeometryReader { geometry in
          let width = geometry.size.width
          let x = Self.inset + (width - Self.inset * 2) * playback.percent / 100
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

/// A sheet for typing a time. It stays open with a message until `save` accepts the text.
struct TimeSheet: View {
  let title: String
  let label: String
  let action: String
  let initial: String
  var prompt = ""
  var allowsBlank = false
  /// Returns what's wrong with the text, if anything.
  let save: (String) async throws -> String?
  @Environment(\.dismiss) private var dismiss
  @State private var text = ""
  @State private var selection: TextSelection?
  @State private var problem: String?
  @FocusState private var focused: Bool

  private var blank: Bool { text.trimmingCharacters(in: .whitespaces).isEmpty }

  var body: some View {
    NavigationStack {
      Form {
        Section {
          TextField(label, text: $text, selection: $selection, prompt: Text(prompt))
            .keyboardType(.numbersAndPunctuation).autocorrectionDisabled()
            .submitLabel(.done)
            .focused($focused)
            .onSubmit(submit)
            .onChange(of: text) { problem = nil }
        } footer: {
          if let problem {
            Text(problem).foregroundStyle(.red)
          } else if allowsBlank {
            Text("Leave blank to line up automatically")
          }
        }
      }
      .navigationTitle(title)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
        ToolbarItem(placement: .confirmationAction) { Button(action, action: submit).disabled(blank && !allowsBlank) }
      }
      .onAppear {
        text = initial
        selection = TextSelection(range: text.startIndex..<text.endIndex)
        focused = true
      }
    }
    .presentationDetents([.medium, .large])
  }

  private func submit() {
    guard text != initial else {
      dismiss()
      return
    }
    guard !blank || allowsBlank else { return }
    Task {
      do {
        problem = try await save(text)
        if problem == nil { dismiss() } else { focused = true }
      } catch { problem = error.localizedDescription }
    }
  }
}

/// The current time, which opens a sheet for typing one to go to.
private struct TimeButton<Label: View>: View {
  let playback: Playback
  @ViewBuilder let label: Label
  @State private var time: String?

  var body: some View {
    Button {
      time = playback.elapsed
    } label: {
      label.frame(minHeight: 44).contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityElement(children: .combine)
    .accessibilityHint("Go to time")
    .sheet(isPresented: Binding(get: { time != nil }, set: { if !$0 { time = nil } })) {
      TimeSheet(title: "Go to time", label: "Time", action: "Go", initial: time ?? "", save: playback.goToTime)
    }
  }
}

struct EntryCursor: View {
  let renderer: Renderer
  var body: some View {
    let playback = renderer.playback
    let available = renderer.tree?.entries.isEmpty == false
    HStack(spacing: 12) {
      if playback.live { LiveButton(playback: playback) }
      TimeButton(playback: playback) {
        VStack(alignment: .leading) {
          Text(available ? playback.elapsed : "—")
          if !playback.live { Text(available ? playback.duration : "—").foregroundStyle(.secondary) }
        }
        .font(.footnote.monospaced())
      }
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
    CursorSlider(playback: playback)
      .background {
        SwiftUI.Canvas { context, size in
          let track = Path(roundedRect: CGRect(x: 0, y: 8, width: size.width, height: 8), cornerRadius: 4)
          context.fill(track, with: .color(Color(uiColor: .systemGray6)))
          var data = context
          data.clip(to: track)
          data.fill(
            Path(CGRect(x: 0, y: 8, width: size.width * playback.end / 100, height: 8)),
            with: .color(Color(uiColor: .systemGray4)))
          if !playback.hasModes {
            let played = CGRect(x: 0, y: 8, width: size.width * playback.percent / 100, height: 8)
            context.fill(Path(roundedRect: played, cornerRadius: 4), with: .color(.accentColor))
          }
          for mark in playback.marks {
            let x = mark.start * size.width
            let width = (mark.end - mark.start) * size.width
            switch mark.kind {
            case "error", "warning", "shift":
              let shift = mark.kind == "shift"
              let length = max(6, width - (shift ? 2 : 0))
              let rect = CGRect(
                x: min(x + (shift ? 1 : 0), size.width - length), y: shift ? 18 : 0, width: length, height: 6)
              context.fill(Path(roundedRect: rect, cornerRadius: 3), with: .color(mark.color))
            case "gap", "compressed", "unread":
              let rect = CGRect(x: x, y: 8, width: max(3, width), height: 8)
              let unread = mark.kind == "unread"
              data.fill(Path(rect), with: .color(unread ? .red.opacity(0.2) : Color(uiColor: .systemBackground)))
              if mark.kind != "gap" {
                var stripes = data
                stripes.clip(to: Path(rect))
                var path = Path()
                for start in stride(from: x - 8, to: x + width, by: 4) {
                  path.move(to: CGPoint(x: start, y: 16))
                  path.addLine(to: CGPoint(x: start + 8, y: 8))
                }
                stripes.stroke(path, with: .color(unread ? .red : Color(uiColor: .systemGray4)), lineWidth: 2)
              }
            default:
              context.fill(Path(CGRect(x: x, y: 8, width: max(1, width), height: 8)), with: .color(mark.color))
            }
          }
          if playback.viewStart > 0 || playback.viewEnd < 1 {
            let width = max(4, (playback.viewEnd - playback.viewStart) * size.width)
            let x = min(playback.viewStart * size.width, size.width - width)
            let rect = CGRect(x: x, y: 0, width: width, height: size.height)
            let path = Path(roundedRect: rect, cornerRadius: 4)
            context.fill(path, with: .color(.primary.opacity(0.08)))
            context.stroke(path, with: .color(.primary.opacity(0.6)), lineWidth: 1)
          }
        }
        .frame(height: 24)
        .padding(.horizontal, CursorSlider.inset)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
      }
  }
}

struct PlaybackControls: View {
  let renderer: Renderer
  @Environment(\.verticalSizeClass) private var verticalSizeClass
  private var playback: Playback { renderer.playback }

  var body: some View {
    Group {
      if verticalSizeClass == .compact {
        HStack(spacing: 12) {
          play
          time
          TimelineTrack(playback: playback)
          options
        }
      } else {
        VStack(spacing: 0) {
          TimelineTrack(playback: playback)
          HStack(spacing: 0) {
            play
            time.padding(.leading, 8)
            Spacer()
            options
          }
        }
      }
    }
    .buttonStyle(.plain)
    .padding(.horizontal)
    .padding(.top, 4)
    .disabled(renderer.tree?.entries.isEmpty != false)
    .onDisappear { playback.command("pausePlayback()") }
  }

  private var play: some View {
    Button {
      playback.command("togglePlayback()")
    } label: {
      Image(systemName: playback.playing ? "pause.fill" : "play.fill")
        .font(.title2).frame(width: 44, height: 44).contentShape(Rectangle())
    }.accessibilityLabel(playback.playing ? "Pause" : "Play")
  }

  private var time: some View {
    TimeButton(playback: playback) {
      HStack(spacing: 4) {
        Text(playback.elapsed)
        if !playback.live { Text("/ \(playback.duration)").foregroundStyle(.secondary) }
      }
      .font(.footnote.monospacedDigit())
      .lineLimit(1)
      .minimumScaleFactor(0.7)
    }
  }

  private var options: some View {
    HStack(spacing: 0) {
      if playback.live { LiveButton(playback: playback) }
      Menu {
        Menu("Playback speed") {
          Picker(
            "Playback speed", selection: Binding(get: { playback.speed }, set: { playback.command("setSpeed(\($0))") })
          ) {
            ForEach(playback.speeds, id: \.self) { speed in
              Text("\(speed.formatted())×").tag(speed)
            }
          }
        }
        Divider()
        TimelineOptions()
      } label: {
        Image(systemName: "ellipsis").font(.title2.weight(.semibold)).frame(width: 44, height: 44).contentShape(
          Rectangle())
      }
      .accessibilityLabel("Playback options")
      .accessibilityValue("\(playback.speed.formatted())×")
    }
  }
}
