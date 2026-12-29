import SwiftUI

struct CloudLogs: View {
  @Environment(Cloud.self) private var cloud
  @State private var files = false
  @State private var search = ""
  @State private var expanded: [String: Bool] = [:]
  @State private var failed = false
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
        }
        fileRows(listing.logs, showPath: !query.isEmpty)
      } else {
        let days = (cloud.state?.days ?? []).compactMap { $0.matching(query) }
        let latest = days.first { $0.date != "No date" }?.id ?? days.first?.id
        ForEach(days) { day in
          let shown = !query.isEmpty || (expanded[day.id] ?? (day.id == latest))
          Section {
            if shown {
              ForEach(day.runs) { run in
                if run.logs.count == 1, let log = run.logs.first {
                  TeamLogRow(log: log, open: open) { RunLabel(run: run) }
                } else {
                  DisclosureGroup {
                    Button("Open all logs") {
                      Task {
                        do {
                          for log in run.logs { open(try await cloud.download(log)) }
                        } catch { failed = true }
                      }
                    }.disabled(cloud.downloading != nil)
                    fileRows(run.logs)
                  } label: {
                    RunLabel(run: run)
                  }
                }
              }
            }
          } header: {
            if query.isEmpty {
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
          if !query.isEmpty {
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
    .navigationTitle(path.split(separator: "/").last.map(String.init) ?? "Team logs")
    .searchable(
      text: $search, placement: .navigationBarDrawer(displayMode: .always),
      prompt: browsing ? "Search folders and files" : "Search by match, event, date, or file"
    )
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
    .alert("Couldn’t open all logs", isPresented: $failed) {
      Button("OK") {}
    } message: {
      Text("Check your connection and access to team storage, then try again.")
    }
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
        var link = URLComponents()
        link.path = "/logs/" + folder
        _ = try await cloud.linked(link.percentEncodedPath)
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

private struct RunLabel: View {
  let run: Cloud.Run
  var recent = false
  var pending = false
  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    let matchTime = run.match == nil ? nil : run.time
    let detail = [run.files, recent && matchTime != nil ? run.length : nil].compactMap { $0 }.filter { !$0.isEmpty }
      .joined(separator: "\u{2003}")
    let top = recent ? run.shortDate : run.length
    let bottom = recent ? (matchTime ?? run.length) : matchTime
    HStack {
      if pending {
        ProgressView()
      }
      let stacked = typeSize.isAccessibilitySize
      let layout = stacked ? AnyLayout(VStackLayout(alignment: .leading)) : AnyLayout(HStackLayout())
      layout {
        VStack(alignment: .leading) {
          if let code = run.matchCode {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
              ZStack(alignment: .trailing) {
                Text(verbatim: "Q888").hidden().accessibilityHidden(true)
                Text(code)
              }
              .fontWeight(.medium).monospacedDigit().fixedSize().layoutPriority(1)
              if let event = run.event { Text(event).font(.subheadline).foregroundStyle(.secondary) }
            }
          } else {
            Text(run.title)
          }
          if !detail.isEmpty { Text(detail).font(.subheadline).foregroundStyle(.secondary) }
        }.frame(maxWidth: .infinity, alignment: .leading)
        VStack(alignment: stacked ? .leading : .trailing) {
          if let top { Text(top) }
          if let bottom { Text(bottom) }
        }.font(.subheadline).foregroundStyle(.secondary)
      }
    }
  }
}

struct TeamLogRow<Content: View>: View {
  @Environment(Cloud.self) private var cloud
  let log: Cloud.Log
  let open: (URL) -> Void
  @ViewBuilder let label: () -> Content
  @State private var message: String?

  var body: some View {
    HStack {
      Button {
        transfer(save: false)
      } label: {
        label().frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityHint("Opens the log without saving it to Files.")
      if cloud.downloading == log.id {
        ProgressView().frame(width: 44, height: 44)
      } else {
        Button {
          transfer(save: true)
        } label: {
          Image(systemName: "arrow.down.circle").frame(width: 44, height: 44).contentShape(Rectangle())
        }
        .buttonStyle(.borderless)
        .accessibilityLabel("Download \(log.name) to Files")
      }
    }
    .listRowInsets(.compactRow)
    .disabled(cloud.downloading != nil)
    .alert("Team logs", isPresented: Binding(get: { message != nil }, set: { _ in message = nil })) {
      Button("OK") {}
    } message: {
      Text(message ?? "")
    }
  }

  private func transfer(save: Bool) {
    Task {
      do {
        let file = try await cloud.download(log, save: save)
        if save {
          message = "Saved \(file.lastPathComponent) to Files."
        } else {
          open(file)
        }
      } catch {
        message = save ? "Couldn’t download the log to Files." : "Couldn’t open the log."
      }
    }
  }
}

extension Cloud {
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
      actions.open(run)
    } label: {
      RunLabel(run: run, recent: recent, pending: pending)
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .disabled(pending)
  }
}
