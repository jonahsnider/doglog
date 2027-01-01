import Foundation
import Testing

@testable import Studio

final class LogFileTests {
  private let folder = FileManager.default.temporaryDirectory.appending(
    component: UUID().uuidString, directoryHint: .isDirectory)
  private var library: URL { folder.appending(component: "library", directoryHint: .isDirectory) }

  @Test func builtInLogFormats() throws {
    struct Formats: Decodable {
      let valid: [String]
      let invalid: [String]
    }
    let url = try #require(Bundle(for: LogFileTests.self).url(forResource: "log-formats", withExtension: "json"))
    let formats = try JSONDecoder().decode(Formats.self, from: Data(contentsOf: url))
    for name in formats.valid { #expect(LogFile.supports(folder.appending(component: name))) }
    for name in formats.invalid { #expect(!LogFile.supports(folder.appending(component: name))) }
  }

  @Test func compressedDownloadNames() {
    let name = "WPILIB_20261118_003735.wpilog (1).zst"
    #expect(LogFile.downloadName(name, ext: "wpilog.zst") == name)
    #expect(LogFile.downloadName("match.WPILOG.zst", ext: "wpilog.zst") == "match.WPILOG.zst")
    #expect(LogFile.downloadName("match.zst", ext: "wpilog.zst") == "match.wpilog.zst")
  }

  init() throws {
    try FileManager.default.createDirectory(at: library, withIntermediateDirectories: true)
  }

  deinit {
    try? FileManager.default.removeItem(at: folder)
  }

  @Test @MainActor func recentFilesReopenInPlaceInMostRecentOrder() throws {
    let suite = UUID().uuidString
    let defaults = try #require(UserDefaults(suiteName: suite))
    defer { defaults.removePersistentDomain(forName: suite) }
    let history = RecentLogs(defaults: defaults)
    for number in 0...10 {
      let file = folder.appending(component: "\(number).wpilog")
      try Data([UInt8(number)]).write(to: file)
      let log = try LocalLog(file)
      #expect(log.url == file)
      history.remember(log.url)
    }
    let first = folder.appending(component: "1.wpilog")
    history.remember(first)
    let restored = RecentLogs(defaults: defaults)
    #expect(restored.items.map(\.name) == [1, 10, 9, 8, 7, 6, 5, 4, 3, 2].map { "\($0).wpilog" })
    let saved = try #require(restored.items.first)
    try Data([42]).write(to: first)
    #expect(try Data(contentsOf: saved.resolve()) == Data([42]))
    try FileManager.default.removeItem(at: first)
    #expect(throws: Error.self) { try LocalLog(saved.resolve()) }
    #expect(restored.items.first?.name == "1.wpilog")
  }

  @Test func teamLogsWithTheSameNameOpenSeparately() {
    func file(_ folder: String) -> URL { URL(filePath: "/tmp/\(folder)/robot.wpilog") }
    let sources = ["q12", "local"].map { LogSource(id: $0, file: file($0), hidden: false) }
    func opened(_ folder: String, as teamLog: String?) -> String? {
      var teamLogs = [file("q12"): "id-q12"]
      if let teamLog { teamLogs[file(folder)] = teamLog }
      return Renderer.openSource(for: file(folder), in: sources, teamLogs: teamLogs)?.id
    }
    #expect(opened("again", as: "id-q12") == "q12")
    #expect(opened("q13", as: "id-q13") == nil)
    // Other logs still match by name, or by file once a run names one
    #expect(opened("copy", as: nil) == "local")
    #expect(opened("local", as: "id-q13") == "local")
  }

  @Test func onlyRemoteLogsUseTemporaryStorage() throws {
    let remote = LogFile.temporaryFolder()
    try FileManager.default.createDirectory(at: remote, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: remote) }
    let file = remote.appending(component: "match.wpilog")
    try Data([12]).write(to: file)
    #expect(LogFile.isTemporary(file))
    let downloaded = try LogFile.importCopy(of: file, into: library)
    #expect(!LogFile.isTemporary(downloaded))
    #expect(try Data(contentsOf: downloaded) == Data([12]))
  }

  @Test func sameFilenameKeepsEachCopyAndTheOriginal() throws {
    let source = folder.appending(component: "Match 14.WPILOG")
    for number in 1...3 {
      try Data([UInt8(number)]).write(to: source)
      let imported = try LogFile.importCopy(of: source, into: library)
      #expect(imported.lastPathComponent == (number == 1 ? "Match 14.WPILOG" : "Match 14 \(number).WPILOG"))
      #expect(try Data(contentsOf: source) == Data([UInt8(number)]))
    }
    #expect(try Data(contentsOf: library.appending(component: "Match 14.WPILOG")) == Data([1]))
    #expect(try Data(contentsOf: library.appending(component: "Match 14 2.WPILOG")) == Data([2]))
    #expect(try Data(contentsOf: library.appending(component: "Match 14 3.WPILOG")) == Data([3]))
  }

  @Test func reopeningALibraryFileDoesNotDuplicateIt() throws {
    let file = library.appending(component: "Practice.hoot")
    try Data([1, 2]).write(to: file)
    #expect(try LogFile.importCopy(of: file, into: library) == file)
    #expect(try FileManager.default.contentsOfDirectory(atPath: library.path) == ["Practice.hoot"])
  }

  @Test func onlyLocalLogFilesCanBeOpened() {
    #expect(LogFile.supports(folder.appending(component: "match.REVLOG")))
    #expect(LogFile.supports(folder.appending(component: "match.WPILOGXZ")))
    #expect(!LogFile.supports(folder.appending(component: "match.wpilog", directoryHint: .isDirectory)))
    #expect(LogFile.supports(folder.appending(component: "match.wpilog (1).zst")))
    #expect(!LogFile.supports(folder.appending(component: "match.zst")))
    #expect(!LogFile.supports(folder.appending(component: "match.csv")))
    #expect(!LogFile.supports(URL(string: "https://example.org/match.wpilog")!))
  }
}

@Test func linksKeepEncodedPathsAndURLQueries() throws {
  let path = "/logs/CAPH/Q12/Robot%20%231.wpilog"
  for prefix in ["https://doglog.studio/", "doglog://"] {
    let file = try #require(URL(string: prefix + path.dropFirst()))
    #expect(StudioLink(file) == .team(path))
    let shared = try #require(URL(string: prefix + "shared/1234567890abcdef"))
    #expect(StudioLink(shared) == .dashboard("1234567890abcdef"))
    let open = try #require(URL(string: prefix + "open?url=https%3A%2F%2Fexample.org%2Fdownload%3Fa%3D1%26b%3D2"))
    let target = try #require(URL(string: "https://example.org/download?a=1&b=2"))
    #expect(StudioLink(open) == .remote(target))
  }
}

@Test func cloudLinksKeepTheInviteAndKey() throws {
  let url = try #require(URL(string: "https://doglog.studio/cloud?invite=abc#secret=key"))
  #expect(StudioLink(url) == .cloud(url))
  #expect(StudioLink(URL(string: "doglog://cloud")!) == nil)
}

@Test func linksRejectUnrelatedPagesAndLocalFiles() throws {
  for raw in ["https://doglog.studio/settings", "https://doglog.studio@other.example/logs/example", "doglog://sign-in"]
  {
    let url = try #require(URL(string: raw))
    #expect(StudioLink(url) == nil)
  }
  for raw in ["doglog://open?url=file:///private/log.wpilog", "https://doglog.studio/import/old", "doglog://open"] {
    let url = try #require(URL(string: raw))
    #expect(StudioLink(url) == .unsupported)
  }
  #expect(StudioLink.logURL("localhost:581/log.wpilog")?.scheme == "https")
  #expect(StudioLink.logURL("http://10.5.81.2/log.wpilog")?.scheme == "http")
}
