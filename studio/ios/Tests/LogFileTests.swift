import Foundation
import Testing

@testable import Studio

final class LogFileTests {
  private let folder = FileManager.default.temporaryDirectory.appending(
    component: UUID().uuidString, directoryHint: .isDirectory)
  private var library: URL { folder.appending(component: "library", directoryHint: .isDirectory) }

  init() throws {
    try FileManager.default.createDirectory(at: library, withIntermediateDirectories: true)
  }

  deinit {
    try? FileManager.default.removeItem(at: folder)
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
