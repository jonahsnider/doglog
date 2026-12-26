import SwiftUI

struct SourceList<Actions: View>: View {
  @Environment(\.dynamicTypeSize) private var typeSize
  @Environment(Cloud.self) private var cloud
  let renderer: Renderer
  @ViewBuilder let sourceActions: () -> Actions
  @State private var confirmingClose = false
  @State private var saving = false
  @State private var saved: URL?
  @Environment(\.editMode) private var editMode

  var body: some View {
    let sources = renderer.sources
    let visible = sources.filter { !$0.hidden }
    let editing = editMode?.wrappedValue.isEditing == true
    Section {
      Menu {
        sourceActions()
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
      ForEach(sources) { source in
        let solo = visible.count == 1 && !source.hidden
        HStack {
          Button {
            renderer.sourceAction(.toggle, source)
          } label: {
            HStack {
              Label {
                VStack(alignment: .leading) {
                  Text(source.title).lineLimit(1).truncationMode(.middle)
                  if source.host != nil {
                    Text(source.statusLabel).font(.caption).foregroundStyle(.secondary)
                  }
                  if source.remote, source.status != "disconnected" {
                    if let problem = cloud.relay.error {
                      Text(problem).font(.caption).foregroundStyle(.orange)
                    }
                    if let provider = cloud.relay.provider {
                      Text(provider.details).font(.caption).foregroundStyle(.secondary)
                      if provider.degraded == true {
                        Text("Some updates dropped").font(.caption).foregroundStyle(.orange)
                      }
                    }
                  }
                  if visible.count > 1 && source == visible.first && source.host == nil {
                    Text("Time base").font(.caption).foregroundStyle(.secondary)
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
        .listRowInsets(.compactRow)
        .moveDisabled(source.host != nil)
        .contextMenu { actions(source, solo: solo) }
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
    } header: {
      HStack {
        Text("Sources")
        Spacer()
        if sources.count(where: { $0.file != nil }) > 1 || editing { EditButton().textCase(nil) }
      }
    }
    .alert("Saved to Files", isPresented: Binding(get: { saved != nil }, set: { _ in saved = nil })) {
      Button("OK") {}
    } message: {
      Text(saved?.lastPathComponent ?? "")
    }
    .confirmationDialog("Discard live history?", isPresented: $confirmingClose, titleVisibility: .visible) {
      Button("Close session", role: .destructive) {
        if let live = renderer.live { renderer.sourceAction(.close, live) }
      }
    } message: {
      Text("This deletes the session recording. Copies saved to Files are kept.")
    }
    if visible.isEmpty { RecentSources() }
  }

  @ViewBuilder
  private func actions(_ source: LogSource, solo: Bool) -> some View {
    Button(source.hidden ? "Show" : "Hide", systemImage: source.hidden ? "eye" : "eye.slash") {
      renderer.sourceAction(.toggle, source)
    }
    if renderer.sources.count > 1 {
      Button(solo ? "Show others" : "Hide others", systemImage: solo ? "eye" : "eye.slash") {
        renderer.sourceAction(.solo, source)
      }
    }
    if let file = source.file {
      if LogFile.isTemporary(file) {
        Button("Download to Files", systemImage: "arrow.down.circle") {
          saving = true
          Task {
            defer { saving = false }
            do { saved = try await Task.detached { try LogFile.importCopy(of: file) }.value } catch {
              renderer.error = error.localizedDescription
            }
          }
        }.disabled(saving)
      } else if cloud.canUpload, !file.path.hasPrefix(Bundle.main.bundlePath + "/") {
        Button("Upload to team", systemImage: "icloud.and.arrow.up") { cloud.upload([file]) }
          .disabled(cloud.uploading)
      }
      ShareLink(item: file)
      Divider()
      Button("Close log", systemImage: "xmark") { renderer.sourceAction(.close, source) }
    } else {
      if source.status != "connecting" {
        Button(saving ? "Saving…" : "Save as WPILOG", systemImage: "square.and.arrow.down") {
          saving = true
          Task {
            defer { saving = false }
            do { saved = try await renderer.saveRecording() } catch { renderer.error = error.localizedDescription }
          }
        }.disabled(saving)
        Divider()
      }
      if source.status == "disconnected" {
        Button("Reconnect to robot", systemImage: "arrow.clockwise") { renderer.sourceAction(.reconnect, source) }
      } else {
        Button(source.status == "connecting" ? "Cancel connection" : "Disconnect", systemImage: "stop.circle") {
          renderer.sourceAction(.disconnect, source)
        }
      }
      if source.status != "connecting" {
        Button("Close session", systemImage: "xmark", role: .destructive) { confirmingClose = true }.disabled(saving)
      }
    }
  }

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
  /// The 44-point actions button already gives these rows their height.
  static let compactRow = EdgeInsets(top: 4, leading: 20, bottom: 4, trailing: 20)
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
                Text(source.title).lineLimit(nil).fixedSize(horizontal: false, vertical: true)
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

extension Relay.Provider {
  fileprivate var details: String {
    var parts = [name]
    if let relayed { parts.append(relayed ? "Relayed" : "Direct") }
    if let bytesPerSecond {
      parts.append(ByteCountFormatter.string(fromByteCount: Int64(bytesPerSecond), countStyle: .file) + "/s")
    }
    if let delayMs { parts.append("\(Int(delayMs)) ms delay") }
    if let rttMs { parts.append("\(Int(rttMs)) ms round trip") }
    return parts.joined(separator: ", ")
  }
}
