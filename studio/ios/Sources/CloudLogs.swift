import SwiftUI

struct CloudLogs: View {
  @Environment(Cloud.self) private var cloud
  @State private var files = false
  @State private var search = ""
  @State private var expanded: [String: Bool] = [:]
  @State private var event: String?
  @State private var kind: String?
  @State private var loadingOlder = false
  @State private var olderFailed = false
  var folder: String? = nil
  let open: (URL) -> Void

  var body: some View {
    let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
    let browsing = files || folder != nil
    let path = folder ?? ""
    List {
      if folder == nil {
        TeamUploads()
        Picker("View", selection: $files) {
          Text("Runs").tag(false)
          Text("Files").tag(true)
        }.pickerStyle(.segmented).listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
      }
      if browsing {
        let logs = (cloud.state?.days ?? []).flatMap(\.runs).flatMap(\.logs)
        let listing = TeamFiles(logs: logs, folder: path, query: query)
        if listing.folders.isEmpty && listing.logs.isEmpty && !loadingOlder {
          ContentUnavailableView(query.isEmpty ? "No files yet" : "No matching files", systemImage: "folder")
        }
        ForEach(listing.folders, id: \.self) { name in
          NavigationLink {
            CloudLogs(folder: path.isEmpty ? name : path + "/" + name, open: open)
          } label: {
            Label(name, systemImage: "folder")
          }
          .contextMenu { CopyTeamLink(path: path.isEmpty ? name : path + "/" + name) }
        }
        fileRows(listing.logs, showPath: !query.isEmpty)
      } else {
        let filtered = event != nil || kind != nil
        let days = (cloud.state?.days ?? []).compactMap { $0.matching(query, event: event, kind: kind) }
        let latest = days.first { $0.date != "No date" }?.id ?? days.first?.id
        ForEach(days) { day in
          let shown = !query.isEmpty || filtered || (expanded[day.id] ?? (day.id == latest))
          Section {
            if shown {
              ForEach(day.runs) { TeamRunRow(run: $0) }
            }
          } header: {
            if query.isEmpty && !filtered {
              Button {
                withAnimation { expanded[day.id] = !shown }
              } label: {
                header(day, expanded: shown)
                  .frame(minHeight: 44).contentShape(Rectangle())
              }
              .buttonStyle(.plain)
              .accessibilityValue(shown ? "Expanded" : "Collapsed")
            } else {
              header(day, expanded: nil)
            }
          }
        }
        if days.isEmpty && !loadingOlder {
          if filtered {
            ContentUnavailableView {
              Label("No matching runs", systemImage: "line.3.horizontal.decrease")
            } actions: {
              Button("Clear filters", action: clearFilters)
            }
          } else if !query.isEmpty {
            ContentUnavailableView("No runs match the search", systemImage: "magnifyingglass")
          } else {
            ContentUnavailableView(
              "No runs yet", systemImage: "icloud",
              description: Text("Check your connection and team storage in Cloud."))
          }
        }
      }
      if loadingOlder {
        ProgressView().frame(maxWidth: .infinity)
      } else if cloud.state?.hasOlder == true && ((path.isEmpty && query.isEmpty) || olderFailed) {
        Button(olderFailed ? "Try again" : "Load older runs") {
          Task { await older(query) }
        }
      }
    }
    .listSectionSpacing(.compact)
    .navigationTitle(path.split(separator: "/").last.map(String.init) ?? "Team logs")
    .searchable(
      text: $search, placement: .navigationBarDrawer(displayMode: .always),
      prompt: browsing ? "Search folders and files" : "Search by match, event, date, or file"
    )
    .toolbar {
      if !path.isEmpty {
        CopyTeamLink(path: path)
      } else if !browsing {
        filters
      }
    }
    .task(id: query) {
      olderFailed = false
      guard cloud.state?.hasOlder == true else { return }
      if query.isEmpty {
        if !path.isEmpty { await older(query) }
        return
      }
      do { try await Task.sleep(for: .milliseconds(350)) } catch { return }
      await older(query)
    }
  }

  private var filters: some View {
    let events = Set((cloud.state?.days ?? []).flatMap(\.runs).compactMap(\.event)).sorted()
    let active = event != nil || kind != nil
    return Menu {
      Picker("Event", selection: $event) {
        Text("All events").tag(String?.none)
        ForEach(events, id: \.self) { Text($0).tag(Optional($0)) }
      }.pickerStyle(.menu)
      Picker("Kind", selection: $kind) {
        Text("All kinds").tag(String?.none)
        ForEach(cloud.state?.runKinds ?? []) { Text($0.label).tag(Optional($0.value)) }
      }.pickerStyle(.menu)
      if active {
        Button("Clear filters", systemImage: "xmark", action: clearFilters)
      }
    } label: {
      Label("Filter runs", systemImage: "line.3.horizontal.decrease")
        .symbolVariant(active ? .circle.fill : .none)
    }
    .accessibilityValue(active ? "On" : "Off")
  }

  private func clearFilters() {
    event = nil
    kind = nil
  }

  private func header(_ day: Cloud.Day, expanded: Bool?) -> some View {
    let events = day.events
    return HStack {
      VStack(alignment: .leading, spacing: 2) {
        Text(day.date).font(.headline).foregroundStyle(Color.primary)
        if !events.isEmpty { Text(events).font(.subheadline).foregroundStyle(Color.secondary) }
      }
      Spacer()
      Text(day.runs.count == 1 ? "1 run" : "\(day.runs.count) runs").font(.subheadline).foregroundStyle(Color.secondary)
      if let expanded {
        Image(systemName: expanded ? "chevron.down" : "chevron.right").font(.caption.bold()).foregroundStyle(.tint)
          .frame(width: 14)
      }
    }.textCase(nil)
  }

  private func older(_ query: String) async {
    loadingOlder = true
    defer { loadingOlder = false }
    do {
      if query.isEmpty, let folder, !folder.isEmpty {
        _ = try await cloud.linked(CopyTeamLink.url(folder).path(percentEncoded: true))
      } else {
        try await cloud.loadOlder(search: query)
      }
    } catch { if !Task.isCancelled { olderFailed = true } }
  }

  private func fileRows(_ logs: [Cloud.Log], showPath: Bool = false) -> some View {
    ForEach(logs) { log in
      TeamLogRow(log: log, open: open) {
        VStack(alignment: .leading) {
          Text(showPath ? log.path ?? log.name : log.name).font(.subheadline)
          Text(size(log)).font(.caption).foregroundStyle(.secondary)
        }
      }
    }
  }

  private func size(_ log: Cloud.Log) -> String {
    ByteCountFormatter.string(fromByteCount: log.size, countStyle: .file)
  }
}

struct TeamFiles {
  let folders: [String]
  let logs: [Cloud.Log]

  init(logs: [Cloud.Log], folder: String, query: String) {
    let prefix = folder.isEmpty ? "" : folder + "/"
    var folders = Set<String>()
    let files = logs.filter { log in
      let path = log.path ?? log.name
      guard path.hasPrefix(prefix) else { return false }
      let relative = path.dropFirst(prefix.count)
      if !query.isEmpty { return relative.localizedCaseInsensitiveContains(query) }
      guard let slash = relative.firstIndex(of: "/") else { return true }
      folders.insert(String(relative[..<slash]))
      return false
    }
    self.folders = folders.sorted { $0.localizedStandardCompare($1) == .orderedDescending }
    self.logs = files.sorted { ($0.path ?? $0.name).localizedStandardCompare($1.path ?? $1.name) == .orderedDescending }
  }
}

/// A run's match code, filled by how much the match matters, or an icon for runs outside matches.
private struct RunBadge: View {
  let run: Cloud.Run

  var body: some View {
    let elimination = run.kind == "elimination"
    let shape = RoundedRectangle(cornerRadius: 8, style: .continuous)
    ZStack {
      Text(verbatim: "Q888").hidden().accessibilityHidden(true)
      if let code = run.matchCode {
        Text(code).foregroundStyle(elimination ? Color(.systemBackground) : .primary)
      } else {
        Image(systemName: "doc.text").foregroundStyle(.secondary).accessibilityHidden(true)
      }
    }
    .font(.footnote.weight(.semibold)).monospacedDigit().fixedSize()
    .padding(.horizontal, 6).padding(.vertical, 6)
    .background {
      switch run.kind {
      case "elimination": shape.fill(.tint)
      case "qualification": shape.fill(.tint.opacity(0.25))
      default: shape.fill(.fill.tertiary)
      }
    }
  }
}

private struct RunLabel: View {
  let run: Cloud.Run
  var recent = false
  var pending = false
  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    let stacked = typeSize.isAccessibilitySize
    let layout =
      stacked ? AnyLayout(VStackLayout(alignment: .leading)) : AnyLayout(HStackLayout(spacing: 12))
    layout {
      RunBadge(run: run).opacity(pending ? 0 : 1).overlay { if pending { ProgressView() } }
      VStack(alignment: .leading, spacing: 2) {
        line(trailing: recent ? run.shortDate : run.length) {
          HStack(alignment: .firstTextBaseline, spacing: 8) {
            if let title = run.time ?? (run.match == nil ? run.title : nil) {
              Text(title).fontWeight(.medium).monospacedDigit()
            }
            if let event = run.event { Text(event).font(.subheadline).foregroundStyle(.secondary) }
          }
        }
        let length = recent ? run.length : nil
        if !run.files.isEmpty || length != nil {
          line(trailing: length) { Text(run.files).font(.subheadline).foregroundStyle(.secondary) }
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .alignmentGuide(.listRowSeparatorLeading) { $0[.leading] }
    }
  }

  /// Moves the trailing text to its own line when it doesn't fit.
  @ViewBuilder private func line(trailing: String?, @ViewBuilder content: () -> some View) -> some View {
    if let trailing {
      let content = content()
      let end = Text(trailing).font(.subheadline).foregroundStyle(.secondary).monospacedDigit()
      ViewThatFits(in: .horizontal) {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
          content
          Spacer(minLength: 0)
          end
        }
        VStack(alignment: .leading, spacing: 2) {
          content
          end
        }
      }
    } else {
      content()
    }
  }
}

/// Copies the link to a file or folder in team storage.
struct CopyTeamLink: View {
  let path: String

  static func url(_ path: String) -> URL {
    var link = URLComponents()
    link.scheme = "https"
    link.host = "doglog.studio"
    link.path = "/logs/" + path
    return link.url!
  }

  var body: some View {
    Button("Copy link", systemImage: "link") { UIPasteboard.general.string = Self.url(path).absoluteString }
  }
}

/// A run opens its robot logs. Its menu offers the rest.
private struct TeamRunRow: View {
  @Environment(Cloud.self) private var cloud
  @Environment(\.recentActions) private var actions
  let run: Cloud.Run
  @State private var message: String?

  var body: some View {
    HStack {
      Button {
        actions.open(run.id, run.logsToOpen)
      } label: {
        RunLabel(run: run).padding(.vertical, 4).frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
          .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityHint("Opens the run without saving it to Files.")
      if actions.pending.contains(run.id) || run.logs.contains(where: { $0.id == cloud.downloading }) {
        ProgressView().frame(width: 44, height: 44)
      } else {
        Menu {
          menu
        } label: {
          Image(systemName: "ellipsis").foregroundStyle(Color.secondary).frame(width: 44, height: 44)
            .contentShape(Rectangle())
        }
        .accessibilityLabel("Actions for \(run.title)")
      }
    }
    .listRowInsets(.compactRow)
    .contextMenu { menu }
    .disabled(cloud.downloading != nil)
    .downloadMessage($message)
  }

  @ViewBuilder private var menu: some View {
    if run.logs.count > 1 {
      if run.logsToOpen.count < run.logs.count {
        Button("Open all logs", systemImage: "doc.on.doc") { actions.open(run.id, run.logs) }
      }
      Menu("Open one log", systemImage: "doc.text") {
        LogButtons(logs: run.logs) { actions.open(run.id, [$0]) }
      }
      Menu("Download to Files", systemImage: "arrow.down.circle") {
        LogButtons(logs: run.logs, action: download)
      }
    } else if let log = run.logs.first {
      Button("Download to Files", systemImage: "arrow.down.circle") { download(log) }
    }
    if let link = run.link {
      Button("Copy link", systemImage: "link") { UIPasteboard.general.string = link.absoluteString }
    }
  }

  private func download(_ log: Cloud.Log) {
    Task { message = await cloud.saveToFiles(log) }
  }
}

/// Menu items for a run's logs, with their sizes.
private struct LogButtons: View {
  let logs: [Cloud.Log]
  let action: (Cloud.Log) -> Void

  var body: some View {
    ForEach(logs) { log in
      Button {
        action(log)
      } label: {
        Text(log.name)
        Text(log.size.formatted(.byteCount(style: .file)))
      }
    }
  }
}

/// A run's logs that aren't open, below its last open log.
struct MoreRunLogs: View {
  @Environment(\.recentActions) private var actions
  let more: Cloud.MoreLogs

  var body: some View {
    let pending = actions.pending.contains(more.run)
    Menu {
      if more.logs.count > 1 {
        Button("Open all", systemImage: "doc.on.doc") { actions.open(more.run, more.logs) }
        Divider()
      }
      LogButtons(logs: more.logs) { actions.open(more.run, [$0]) }
    } label: {
      Label {
        VStack(alignment: .leading) {
          Text(more.title)
          Text(more.detail).font(.caption)
        }
      } icon: {
        if pending { ProgressView() } else { Image(systemName: "doc.badge.plus") }
      }
      .foregroundStyle(.secondary)
      .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
      .contentShape(Rectangle())
    }
    .disabled(pending)
  }
}

struct TeamLogRow<Content: View>: View {
  @Environment(Renderer.self) private var renderer
  @Environment(Cloud.self) private var cloud
  let log: Cloud.Log
  let open: (URL) -> Void
  @ViewBuilder let label: () -> Content
  @State private var message: String?

  var body: some View {
    HStack {
      Button {
        Task {
          if let file = renderer.openFile(log.id) {
            open(file)
            return
          }
          do { open(try await cloud.download(log)) } catch { message = "Couldn’t open the log." }
        }
      } label: {
        label().frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityHint("Opens the log without saving it to Files.")
      if cloud.downloading == log.id {
        ProgressView().frame(width: 44, height: 44)
      } else {
        Menu {
          menu
        } label: {
          Image(systemName: "ellipsis").frame(width: 44, height: 44).contentShape(Rectangle())
        }
        .accessibilityLabel("Actions for \(log.name)")
      }
    }
    .listRowInsets(.compactRow)
    .contextMenu { menu }
    .disabled(cloud.downloading != nil)
    .downloadMessage($message)
  }

  @ViewBuilder private var menu: some View {
    Button("Download to Files", systemImage: "arrow.down.circle") {
      Task { message = await cloud.saveToFiles(log) }
    }
    if let path = log.path { CopyTeamLink(path: path) }
  }
}

extension View {
  fileprivate func downloadMessage(_ message: Binding<String?>) -> some View {
    alert(
      "Team logs", isPresented: Binding(get: { message.wrappedValue != nil }, set: { _ in message.wrappedValue = nil })
    ) {
      Button("OK") {}
    } message: {
      Text(message.wrappedValue ?? "")
    }
  }
}

extension Cloud {
  /// Saves a team log and returns what to tell the user.
  fileprivate func saveToFiles(_ log: Log) async -> String {
    do {
      return "Saved \(try await download(log, save: true).lastPathComponent) to Files."
    } catch {
      return "Couldn’t download the log to Files."
    }
  }

  private struct DownloadedLog: Encodable {
    let name: String
    let path: String
    let size: Int
  }

  func refreshRuns() async {
    guard state != nil else { return }
    do {
      let local = try await Task.detached {
        let root = RobotDownloads.folder
        let keys: Set<URLResourceKey> = [.fileSizeKey, .isRegularFileKey]
        let files = FileManager.default.enumerator(
          at: root, includingPropertiesForKeys: Array(keys), options: .skipsHiddenFiles)
        var logs: [DownloadedLog] = []
        while let file = files?.nextObject() as? URL {
          guard LogFile.supports(file), let info = try? file.resourceValues(forKeys: keys),
            info.isRegularFile == true, let size = info.fileSize
          else { continue }
          logs.append(
            DownloadedLog(
              name: file.lastPathComponent, path: String(file.path.dropFirst(root.path.count + 1)), size: size))
        }
        return String(decoding: try JSONEncoder().encode(logs), as: UTF8.self)
      }.value
      try Task.checkCancellation()
      let result = try await view.callAsyncJavaScript(
        "return window.studioCloud.recentRuns(JSON.parse(local))", arguments: ["local": local], in: nil,
        contentWorld: .page)
      try Task.checkCancellation()
      guard let result else { throw URLError(.cannotParseResponse) }
      recentRuns = try JSONDecoder().decode([Run].self, from: JSONSerialization.data(withJSONObject: result))
    } catch {
      if !Task.isCancelled { recentRuns = [] }
    }
  }
}

struct RecentSources: View {
  @Environment(Renderer.self) private var renderer
  @Environment(Cloud.self) private var cloud
  @Environment(\.recentActions) private var actions

  var body: some View {
    let logs = renderer.recent.items
    if !logs.isEmpty {
      Section("Recently opened") {
        ForEach(logs.prefix(5)) { log in
          let pending = actions.pending.contains(log.id)
          Button {
            actions.reopen(log)
          } label: {
            Label {
              Text(log.name)
            } icon: {
              if pending { ProgressView() } else { Image(systemName: "doc.text") }
            }
          }.disabled(pending)
        }
      }
    }
    if let runs = cloud.recentRuns {
      if !runs.isEmpty {
        Section("Recent runs") {
          ForEach(runs.prefix(5)) { run in row(run, recent: true) }
          if runs.count > 5 {
            NavigationLink("See all") {
              let sections = Dictionary(grouping: runs, by: \.section)
              let headings = runs.compactMap { run in sections[run.section]?.first?.id == run.id ? run.section : nil }
              List {
                ForEach(headings, id: \.self) { section in
                  Section(section) {
                    ForEach(sections[section] ?? []) { run in row(run) }
                  }
                }
              }.navigationTitle("Runs")
            }
          }
        }
      }
    } else if !cloud.failed {
      Section("Recent runs") {
        ForEach(0..<3, id: \.self) { _ in Text("Loading run").redacted(reason: .placeholder) }
      }
    }
  }

  private func row(_ run: Cloud.Run, recent: Bool = false) -> some View {
    let pending = actions.pending.contains(run.id)
    return Button {
      actions.open(run.id, run.logs)
    } label: {
      RunLabel(run: run, recent: recent, pending: pending)
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .disabled(pending)
  }
}
