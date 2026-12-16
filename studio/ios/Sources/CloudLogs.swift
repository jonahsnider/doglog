import SwiftUI

struct CloudLogs: View {
  @Environment(Cloud.self) private var cloud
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
      ForEach(days) { day in
        let shown = !query.isEmpty || (expanded[day.id] ?? (day.id == latest))
        Section {
          if shown {
            ForEach(day.runs) { run in
              if run.logs.count == 1, let log = run.logs.first {
                download(log) { summary(run) }
              } else {
                DisclosureGroup {
                  ForEach(run.logs) { log in
                    download(log) {
                      VStack(alignment: .leading) {
                        Text(log.name).font(.subheadline)
                        Text(size(log)).font(.caption).foregroundStyle(.secondary)
                      }
                    }
                  }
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
            description: Text("Check your connection and team storage in Settings → DogLog Cloud."))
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
      prompt: "Search by match, event, date, or file"
    )
    .task(id: query) {
      olderFailed = false
      guard !query.isEmpty, cloud.state?.hasOlder == true else { return }
      do { try await Task.sleep(for: .milliseconds(350)) } catch { return }
      await older(query)
    }
    .alert("Couldn’t download log", isPresented: $failed) {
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

  private func download(_ log: Cloud.Log, @ViewBuilder label: () -> some View) -> some View {
    Button {
      Task {
        do { open(try await cloud.download(log)) } catch { failed = true }
      }
    } label: {
      HStack {
        label()
        Spacer()
        if cloud.downloading == log.id {
          ProgressView()
        } else {
          Image(systemName: "icloud.and.arrow.down").foregroundStyle(.tint)
        }
      }.contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityHint("Download and open \(log.name)")
    .disabled(cloud.downloading != nil)
  }
}
