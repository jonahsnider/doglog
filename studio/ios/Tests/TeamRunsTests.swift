import Foundation
import Testing

@testable import Studio

struct TeamRunsTests {
  private func run(_ id: String, event: String?, kind: String, logs: [String], defaults: [String]) -> Cloud.Run {
    Cloud.Run(
      id: id, date: nil, section: "Today", match: nil, event: event, time: nil, matchCode: nil, shortDate: "",
      files: "", length: nil,
      logs: logs.map { Cloud.Log(id: $0, name: $0, size: 1, path: $0, localPath: nil) },
      searchText: (["Today"] + logs).joined(separator: " "), kind: kind,
      defaultLogs: defaults)
  }

  @Test func filtersCombineWithEachOtherAndTheSearch() {
    let day = Cloud.Day(
      date: "Today",
      runs: [
        run("q18", event: "CAPH", kind: "qualification", logs: ["a.wpilog"], defaults: ["a.wpilog"]),
        run("p1", event: "CAPH", kind: "practice", logs: ["b.wpilog"], defaults: ["b.wpilog"]),
        run("p2", event: "CASJ", kind: "practice", logs: ["c.wpilog"], defaults: ["c.wpilog"]),
      ])
    #expect(day.matching("", event: "CAPH", kind: "practice")?.runs.map(\.id) == ["p1"])
    #expect(day.matching("c.wpilog", kind: "practice")?.runs.map(\.id) == ["p2"])
    // A search that matches the day still respects the filters
    #expect(day.matching("today", event: "CASJ")?.runs.map(\.id) == ["p2"])
    #expect(day.matching("", event: "CASJ", kind: "qualification") == nil)
  }

  @Test func opensOnlyTheDefaultLogs() {
    let logs = ["a.wpilog", "a.part2.wpilog", "rio.hoot"]
    let run = run("q18", event: nil, kind: "other", logs: logs, defaults: ["a.wpilog", "a.part2.wpilog"])
    #expect(run.logsToOpen.map(\.id) == ["a.wpilog", "a.part2.wpilog"])
  }

  @Test func linksEncodePathsLikeTheWebApp() {
    #expect(
      CopyTeamLink.url("2027/shop/a b#1?.wpilog").absoluteString
        == "https://doglog.studio/logs/2027/shop/a%20b%231%3F.wpilog")
  }
}
