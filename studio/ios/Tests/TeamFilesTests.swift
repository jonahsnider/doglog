import Testing

@testable import Studio

struct TeamFilesTests {
  private func log(_ path: String) -> Cloud.Log {
    Cloud.Log(id: path, name: String(path.split(separator: "/").last!), size: 1, path: path, localPath: nil)
  }

  @Test func listsOnlyImmediateChildren() {
    let logs = ["root.wpilog", "2027/Q2/a.wpilog", "2027/Q10/b.wpilog", "2027/Q2/c.wpilog", "2027/d.wpilog"].map(log)
    let root = TeamFiles(logs: logs, folder: "", query: "")
    #expect(root.folders == ["2027"])
    #expect(root.logs.map(\.name) == ["root.wpilog"])
    let season = TeamFiles(logs: logs, folder: "2027", query: "")
    #expect(season.folders == ["Q10", "Q2"])
    #expect(season.logs.map(\.name) == ["d.wpilog"])
  }

  @Test func searchesDescendantsWithoutIncludingSiblingFolders() {
    let logs = ["Q1/Robot/a.wpilog", "Q10/Robot/a.wpilog", "Q1/b.wpilog"].map(log)
    let results = TeamFiles(logs: logs, folder: "Q1", query: "robot")
    #expect(results.folders.isEmpty)
    #expect(results.logs == [logs[0]])
  }
}
