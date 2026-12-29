import Foundation
import Testing

@testable import Studio

struct TeamFilesTests {
  private func log(_ path: String) -> Cloud.Log {
    Cloud.Log(id: path, name: String(path.split(separator: "/").last!), size: 1, path: path, localPath: nil)
  }

  @Test func listsOnlyImmediateChildren() throws {
    let url = try #require(Bundle(for: Fixture.self).url(forResource: "team-files", withExtension: "txt"))
    let logs = try String(contentsOf: url, encoding: .utf8).split(separator: "\n").map { log(String($0)) }
    let root = TeamFiles(logs: logs, folder: "", query: "")
    #expect(root.folders == ["2027", "2026"])
    #expect(root.logs.map(\.name) == ["root.wpilog"])
    let season = TeamFiles(logs: logs, folder: "2027", query: "")
    #expect(season.folders == ["CASJ", "CAPH"])
    #expect(season.logs.isEmpty)
    let event = TeamFiles(logs: logs, folder: "2027/CAPH", query: "")
    #expect(event.folders == ["Q10", "Q2", "Q1"])
    #expect(event.logs.map(\.name) == ["summary.wpilog"])
    let run = TeamFiles(logs: logs, folder: "2027/CAPH/Q2", query: "")
    #expect(run.logs.map(\.name) == ["robot10.wpilog", "robot2.wpilog"])
  }

  private final class Fixture {}

  @Test func searchesDescendantsWithoutIncludingSiblingFolders() {
    let logs = ["Q1/Robot/a.wpilog", "Q10/Robot/a.wpilog", "Q1/b.wpilog"].map(log)
    let results = TeamFiles(logs: logs, folder: "Q1", query: "robot")
    #expect(results.folders.isEmpty)
    #expect(results.logs == [logs[0]])
  }
}
