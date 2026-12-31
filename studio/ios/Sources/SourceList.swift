import SwiftUI

struct SourceList<Actions: View>: View {
  @Environment(\.dynamicTypeSize) private var typeSize
  @Environment(Cloud.self) private var cloud
  let renderer: Renderer
  let openLog: () -> Void
  let connect: () -> Void
  @ViewBuilder let sourceActions: (_ primary: Bool) -> Actions
  @State private var confirmingClose = false
  @State private var downloading = false
  @State private var saved: URL?
  @State private var offset: SourceOffset?
  @Environment(\.editMode) private var editMode
  @Environment(\.colorScheme) private var colorScheme

  private var saving: Bool { downloading || renderer.savingRecording }

  var body: some View {
    let sources = renderer.sources
    let visible = renderer.visibleSources
    let editing = editMode?.wrappedValue.isEditing == true
    Section {
      ForEach(sources) { source in
        let solo = visible.count == 1 && !source.hidden
        VStack(spacing: 0) {
          HStack {
            Button {
              renderer.sourceAction(.toggle, source)
            } label: {
              HStack {
                Label {
                  VStack(alignment: .leading) {
                    Text(source.title).lineLimit(1).truncationMode(.middle)
                    if let detail = source.detail {
                      Text(detail).font(.caption).foregroundStyle(.secondary)
                    }
                    if source.remote, source.status != "disconnected" {
                      if let problem = cloud.relay.error {
                        Text(problem).font(.caption).foregroundStyle(.orange)
                      }
                      if let provider = cloud.relay.provider {
                        Text(provider.details).font(.caption).foregroundStyle(.secondary)
                        if provider.degraded {
                          Text("Poor connection").font(.caption).foregroundStyle(.orange)
                        }
                      }
                    }
                  }
                } icon: {
                  Image(
                    systemName: source.hidden
                      ? "square" : source.host == nil ? "doc.text" : "antenna.radiowaves.left.and.right"
                  )
                  .foregroundStyle(source.hidden ? Color.secondary : Color.accentColor)
                }
                Spacer()
                if visible.count > 1, let index = visible.firstIndex(of: source) {
                  SourceSample(index: index)
                }
              }
              .frame(minHeight: 44)
              .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .foregroundStyle(source.hidden ? Color.secondary : Color.primary)
            .accessibilityValue(source.hidden ? "Hidden" : "Visible")
            .accessibilityHint(source.hidden ? "Show source" : "Hide source")
            .disabled(editing)
            if !editing {
              Menu {
                actions(source, solo: solo)
              } label: {
                Image(systemName: "ellipsis").frame(width: 44, height: 44).contentShape(Rectangle())
              }
              .accessibilityLabel("Actions for \(source.title)")
            }
          }
          .contextMenu { actions(source, solo: solo) }
          if !editing, let more = cloud.moreLogs.first(where: { $0.source == source.id }) { MoreRunLogs(more: more) }
        }
        .listRowInsets(.compactRow)
        .listRowBackground(renderer.highlightedSource == source.id ? Color.accentColor.opacity(0.16) : nil)
        .moveDisabled(source.host != nil)
        .swipeActions {
          if source.file != nil {
            Button("Close log", systemImage: "xmark") { renderer.sourceAction(.close, source) }.tint(.gray)
          }
        }
      }
      .onMove { offsets, destination in
        guard let from = offsets.first else { return }
        // The insertion offset includes the row being moved.
        let index = destination > from ? destination - 1 : destination
        let firstLog = renderer.live == nil ? 0 : 1
        if from != index && from >= firstLog {
          renderer.sourceAction(.move, sources[from], index: max(0, index - firstLog))
        }
      }
      if sources.isEmpty {
        emptyActions
          .listRowInsets(EdgeInsets())
          .listRowBackground(Color.clear)
      } else {
        Menu {
          sourceActions(true)
        } label: {
          Label {
            Text("Add a source").fixedSize(horizontal: false, vertical: true)
          } icon: {
            if !typeSize.isAccessibilitySize { Image(systemName: "plus") }
          }
          .frame(maxWidth: .infinity, minHeight: 44, maxHeight: .infinity, alignment: .leading)
          .padding(.horizontal, 20)
          .contentShape(Rectangle())
        }
        .listRowInsets(EdgeInsets())
      }
    } header: {
      if sources.count(where: { $0.file != nil }) > 1 || editing {
        HStack {
          Text("Sources")
          Spacer()
          EditButton().textCase(nil)
        }
      }
    }
    .alert("Saved to Files", isPresented: Binding(get: { saved != nil }, set: { _ in saved = nil })) {
      Button("OK") {}
    } message: {
      Text(saved?.lastPathComponent ?? "")
    }
    .sheet(item: $offset) { offset in
      TimeSheet(
        title: "Time offset", label: "Offset", action: "Save", initial: offset.value, prompt: offset.automatic,
        allowsBlank: true
      ) { try await renderer.setOffset(of: offset.source, to: $0) }
    }
    .confirmationDialog("Discard live history?", isPresented: $confirmingClose, titleVisibility: .visible) {
      Button("Close session", role: .destructive) {
        if let live = renderer.live { renderer.sourceAction(.close, live) }
      }
    } message: {
      Text("This deletes the session recording. Copies saved to Files are kept.")
    }
  }

  private var emptyActions: some View {
    ViewThatFits(in: .horizontal) {
      HStack {
        openButton()
        connectButton("Connect to robot")
        moreMenu
      }
      HStack {
        openButton()
        connectButton("Connect")
        moreMenu
      }
      VStack {
        openButton(wraps: true)
        connectButton("Connect to robot", wraps: true)
        moreMenu
      }
    }
    .buttonBorderShape(.capsule)
    .controlSize(.large)
  }

  private func openButton(wraps: Bool = false) -> some View {
    Button(action: openLog) {
      Text("Open log").fixedSize(horizontal: !wraps, vertical: true).frame(maxWidth: .infinity)
        // White is hard to read on the light accent used in dark mode.
        .foregroundStyle(colorScheme == .dark ? Color.black : .white)
    }
    .buttonStyle(.borderedProminent)
  }

  private func connectButton(_ title: String, wraps: Bool = false) -> some View {
    Button(action: connect) { Text(title).fixedSize(horizontal: !wraps, vertical: true).frame(maxWidth: .infinity) }
      .buttonStyle(.bordered)
      .accessibilityLabel("Connect to robot")
  }

  private var moreMenu: some View {
    Menu {
      sourceActions(false)
    } label: {
      Image(systemName: "ellipsis").frame(minHeight: 22)
    }
    .buttonStyle(.bordered)
    .accessibilityLabel("More sources")
  }

  @ViewBuilder
  private func actions(_ source: LogSource, solo: Bool) -> some View {
    Section {
      Button(source.hidden ? "Show" : "Hide", systemImage: source.hidden ? "eye" : "eye.slash") {
        renderer.sourceAction(.toggle, source)
      }
      if renderer.sources.count > 1 {
        Button(solo ? "Show others" : "Hide others", systemImage: solo ? "eye" : "eye.slash") {
          renderer.sourceAction(.solo, source)
        }
      }
    } header: {
      if let file = source.file, file.lastPathComponent != source.title { Text(file.lastPathComponent) }
    }
    if let file = source.file {
      if LogFile.isTemporary(file) {
        Button("Download to Files", systemImage: "arrow.down.circle") {
          downloading = true
          Task {
            defer { downloading = false }
            do { saved = try await Task.detached { try LogFile.importCopy(of: file) }.value } catch {
              renderer.error = error.localizedDescription
            }
          }
        }.disabled(saving)
      } else if cloud.canUpload {
        Button("Upload to team", systemImage: "icloud.and.arrow.up") { cloud.upload([file]) }
          .disabled(cloud.uploading)
      }
      ShareLink(item: file)
      if source.hasOffset {
        Button("Time offset…", systemImage: "clock.arrow.2.circlepath") {
          Task {
            do {
              let current = try await renderer.offset(of: source)
              offset = SourceOffset(source: source, value: current.value, automatic: current.automatic)
            } catch { renderer.error = error.localizedDescription }
          }
        }
      }
      Divider()
      Button("Close log", systemImage: "xmark") { renderer.sourceAction(.close, source) }
    } else {
      if source.status != "connecting" {
        ForEach([true, false], id: \.self) { compressed in
          Button(
            compressed ? "Save compressed WPILOG" : "Save uncompressed WPILOG", systemImage: "square.and.arrow.down"
          ) {
            Task {
              do { saved = try await renderer.saveRecording(compressed: compressed) } catch {
                renderer.error = error.localizedDescription
              }
            }
          }.disabled(saving)
        }
        Divider()
      }
      if source.status == "disconnected" {
        Button("Reconnect to robot", systemImage: "arrow.clockwise") { renderer.sourceAction(.reconnect, source) }
      } else {
        Button(source.status == "connecting" ? "Cancel connection" : "Disconnect", systemImage: "stop.circle") {
          renderer.sourceAction(.disconnect, source)
        }
      }
      if renderer.sources.count > 1 {
        Button("Line up logs with latest enable", systemImage: "arrow.left.and.right") {
          renderer.sourceAction(.lineUp, source)
        }
      }
      if source.status != "connecting" {
        Button("Close session", systemImage: "xmark", role: .destructive) { confirmingClose = true }.disabled(saving)
      }
    }
  }

}

private struct SourceOffset: Identifiable {
  let source: LogSource
  let value: String
  let automatic: String
  var id: String { source.id }
}

private struct SourceSample: View {
  let index: Int
  var body: some View {
    let patterns: [[CGFloat]] = [[], [6, 4], [1.5, 3], [8, 3, 1.5, 3]]
    HStack(spacing: 5) {
      Path { path in
        path.move(to: CGPoint(x: 1, y: 6))
        path.addLine(to: CGPoint(x: 25, y: 6))
      }
      .stroke(style: StrokeStyle(lineWidth: 2, lineCap: .round, dash: patterns[index % patterns.count]))
      .frame(width: 26, height: 12)
      .accessibilityHidden(true)
      Text(index + 1, format: .number).font(.subheadline.monospacedDigit())
    }
  }
}

extension EdgeInsets {
  /// The controls already provide a 44-point tap target.
  static let compactRow = EdgeInsets(top: 2, leading: 20, bottom: 2, trailing: 20)
}

struct ViewerTitle: View {
  let title: String
  let sources: [LogSource]
  @State private var showingSources = false

  var body: some View {
    VStack(spacing: 1) {
      Text(title).font(.headline).truncationMode(.tail)
      if sources.count > 1 {
        Button {
          showingSources = true
        } label: {
          HStack(spacing: 4) {
            Text("\(sources.count) sources")
            Image(systemName: "chevron.down").font(.caption2)
          }
        }
        .accessibilityHint("Show source names and line styles")
        .popover(isPresented: $showingSources) {
          VStack(alignment: .leading, spacing: 14) {
            ForEach(Array(sources.enumerated()), id: \.element.id) { index, source in
              HStack {
                SourceSample(index: index)
                VStack(alignment: .leading) {
                  Text(source.title)
                  if let detail = source.detail {
                    Text(detail).font(.caption).foregroundStyle(.secondary)
                  }
                }
                .lineLimit(nil).fixedSize(horizontal: false, vertical: true)
              }
            }
          }
          .font(.subheadline).padding()
          .presentationCompactAdaptation(.popover)
        }
      } else if let source = sources.first {
        Text(source.title).foregroundStyle(.secondary)
      }
    }
    .font(.caption)
    .lineLimit(1).truncationMode(.middle)
  }
}
