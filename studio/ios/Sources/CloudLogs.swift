import SwiftUI

struct CloudLogs: View {
  @Environment(Cloud.self) private var cloud
  @State private var files = false
  @State private var search = ""
  @State private var expanded: [String: Bool] = [:]
  @State private var failed = false
  @State private var loadingOlder = false
  @State private var olderFailed = false
  let open: (URL) -> Void

  var body: some View {
    let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
    let days = (cloud.state?.days ?? []).compactMap { $0.matching(query) }
    let latest = days.first { $0.date != "No date" }?.id ?? days.first?.id
    List {
      TeamUploads()
      Picker("View", selection: $files) {
        Text("Runs").tag(false)
        Text("Files").tag(true)
      }.pickerStyle(.segmented).listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
      if files {
        let logs = (cloud.state?.days ?? []).flatMap(\.runs).flatMap(\.logs)
        let folders = Dictionary(
          grouping: logs.filter { query.isEmpty || ($0.path ?? $0.name).localizedCaseInsensitiveContains(query) }
        ) { log in
          (log.path ?? log.name).split(separator: "/").dropLast().joined(separator: "/")
        }
        if folders.isEmpty && !loadingOlder {
          ContentUnavailableView(query.isEmpty ? "No files yet" : "No matching files", systemImage: "folder")
        }
        ForEach(folders.keys.sorted { $0.localizedStandardCompare($1) == .orderedDescending }, id: \.self) { folder in
          let logs = (folders[folder] ?? []).sorted { $0.name.localizedStandardCompare($1.name) == .orderedDescending }
          if folder.isEmpty {
            fileRows(logs)
          } else {
            DisclosureGroup(
              isExpanded: Binding(
                get: { !query.isEmpty || expanded["folder:" + folder] == true },
                set: { expanded["folder:" + folder] = $0 })
            ) {
              fileRows(logs)
            } label: {
              Label(folder, systemImage: "folder")
            }
          }
        }
      } else {
        ForEach(days) { day in
          let shown = !query.isEmpty || (expanded[day.id] ?? (day.id == latest))
          Section {
            if shown {
              ForEach(day.runs) { run in
                if run.logs.count == 1, let log = run.logs.first {
                  TeamLogRow(log: log, open: open) { summary(run) }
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
                    summary(run)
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
      } else if cloud.state?.hasOlder == true && (query.isEmpty || olderFailed) {
        Button(olderFailed ? "Try again" : "Load older runs") {
          Task { await older(query) }
        }
      }
    }
    .navigationTitle("Team logs")
    .searchable(
      text: $search, placement: .navigationBarDrawer(displayMode: .always),
      prompt: files ? "Search folders and files" : "Search by match, event, date, or file"
    )
    .task(id: query) {
      olderFailed = false
      guard !query.isEmpty, cloud.state?.hasOlder == true else { return }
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
    }.frame(minHeight: 44).contentShape(Rectangle()).textCase(nil)
  }

  private func older(_ query: String) async {
    loadingOlder = true
    defer { loadingOlder = false }
    do { try await cloud.loadOlder(search: query) } catch { if !Task.isCancelled { olderFailed = true } }
  }

  private func fileRows(_ logs: [Cloud.Log]) -> some View {
    ForEach(logs) { log in
      TeamLogRow(log: log, open: open) {
        VStack(alignment: .leading) {
          Text(log.name).font(.subheadline)
          Text(size(log)).font(.caption).foregroundStyle(.secondary)
        }
      }
    }
  }

  private func size(_ log: Cloud.Log) -> String {
    ByteCountFormatter.string(fromByteCount: log.size, countStyle: .file)
  }

  private func summary(_ run: Cloud.Run) -> some View {
    let duration = run.duration.map {
      Duration.seconds($0).formatted(.units(allowed: [.hours, .minutes, .seconds], width: .narrow))
    }
    let files = run.logs.count > 1 ? "\(run.logs.count) logs" : run.logs.first.map(size)

    return Label {
      VStack(alignment: .leading, spacing: 3) {
        Text(run.title).font(.body.weight(.medium)).lineLimit(2)
        if let date = run.date, date != run.section { Text(date).font(.caption).foregroundStyle(.secondary) }
        HStack {
          if run.match != nil, let time = run.time { Text(time) }
          if let duration { Text(duration) }
          if let files { Text(files) }
        }
        .font(.subheadline).foregroundStyle(.secondary)
      }
    } icon: {
      Image(systemName: run.symbol).foregroundStyle(.tint)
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
          ForEach(runs.prefix(5)) { run in row(run) }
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
        ForEach(0..<3, id: \.self) { _ in Label("Loading run", systemImage: "clock").redacted(reason: .placeholder) }
      }
    }
  }

  private func row(_ run: Cloud.Run) -> some View {
    let pending = actions.pending.contains(run.id)
    return Button {
      actions.open(run)
    } label: {
      Label {
        VStack(alignment: .leading) {
          Text(run.title)
          Text([run.date, run.match == nil ? nil : run.time].compactMap { $0 }.joined(separator: ", "))
            .font(.caption).foregroundStyle(.secondary)
        }
      } icon: {
        if pending { ProgressView() } else { Image(systemName: run.symbol) }
      }
    }.disabled(pending)
  }
}
