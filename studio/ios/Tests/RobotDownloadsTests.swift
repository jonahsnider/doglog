import Foundation
import Testing

@testable import Studio

struct RobotDownloadsTests {
  @Test func confinesDownloadsToRunFolders() throws {
    let name = "WPILIB_20270315_143000_CAPH_Q12.2.wpilog"
    let url = try RobotDownloads.destination("2027/CAPH/Q12", name)
    #expect(url.path == RobotDownloads.folder.path + "/2027/CAPH/Q12/" + name)
    for dir in ["/tmp", "../Documents", "2027/../Q12", "2027/./Q12", "2027//Q12"] {
      #expect(throws: CocoaError.self) { try RobotDownloads.destination(dir, name) }
    }
    #expect(throws: CocoaError.self) { try RobotDownloads.destination("2027/CAPH/Q12", "../" + name) }
    #expect(throws: CocoaError.self) { try RobotDownloads.destination("2027/CAPH/Q12", "settings.json") }
  }

  @Test func groupsSplitLogsByRunEvenWhenTheirDirectoriesCoincide() {
    let first = RobotDownloads.Log(name: "one.wpilog", label: "Q2", dir: "shared", run: "Q2", size: 4, path: "/one")
    let second = RobotDownloads.Log(name: "two.wpilog", label: "Q1", dir: "shared", run: "Q1", size: 3, path: "/two")
    let extra = RobotDownloads.Log(name: "one.hoot", label: "Q2", dir: "shared", run: "Q2", size: 2, path: "/extra")
    let runs = RobotDownloads.Run.group([first, second, extra])
    #expect(runs.map(\.logs) == [[first, extra], [second]])
  }

  @Test func resumesBeforePublishingToFiles() throws {
    let id = UUID().uuidString
    let log = RobotDownloads.Log(name: id + ".wpilog", label: "Q2", dir: id, run: id, size: 4, path: "/" + id)
    let transfer = try RobotDownloads.Transfer(log, host: id)
    let fm = FileManager.default
    try fm.createDirectory(at: transfer.staging.deletingLastPathComponent(), withIntermediateDirectories: true)
    defer {
      try? fm.removeItem(at: transfer.staging.deletingLastPathComponent())
      try? fm.removeItem(at: transfer.destination.deletingLastPathComponent())
    }
    try Data([1, 2]).write(to: transfer.staging)
    #expect(throws: CocoaError.self) { try transfer.finish() }
    #expect(!fm.fileExists(atPath: transfer.destination.path))
    let resumed = try RobotDownloads.Transfer(log, host: id)
    #expect(resumed.offset == 2)
    #expect(try RobotDownloads.Transfer(log, host: "another").offset == 0)
    let other = RobotDownloads.Log(name: log.name, label: "Q2", dir: id, run: id, size: 4, path: "/usb/" + id)
    #expect(try RobotDownloads.Transfer(other, host: id).offset == 0)
    let file = try FileHandle(forWritingTo: resumed.staging)
    try file.seek(toOffset: resumed.offset)
    try file.write(contentsOf: Data([3, 4]))
    try file.close()
    try resumed.finish()
    #expect(resumed.saved)
    #expect(resumed.offset == 0)
    try Data([5, 6, 7, 8]).write(to: resumed.staging)
    #expect(throws: CocoaError.self) { try resumed.finish() }
    #expect(try Data(contentsOf: resumed.destination) == Data([1, 2, 3, 4]))
  }

  @Test func updatesGrowingLogsWithoutRenamingThem() throws {
    let id = UUID().uuidString
    let name = "WPILIB_20270315_143000_CAPH_Q12.2.wpilog"
    let small = RobotDownloads.Log(name: name, label: "Q12", dir: id, run: id, size: 2, path: "/logs/" + name)
    let large = RobotDownloads.Log(name: name, label: "Q12", dir: id, run: id, size: 4, path: small.path)
    let original = try RobotDownloads.Transfer(small, host: id)
    let update = try RobotDownloads.Transfer(large, host: id)
    let fm = FileManager.default
    let directory = original.destination.deletingLastPathComponent()
    try fm.createDirectory(at: original.staging.deletingLastPathComponent(), withIntermediateDirectories: true)
    defer {
      try? fm.removeItem(at: original.staging.deletingLastPathComponent())
      try? fm.removeItem(at: directory)
    }
    try Data([1, 2]).write(to: original.staging)
    try original.finish()
    #expect(!update.saved)
    try Data([1, 2, 3, 4]).write(to: update.staging)
    try update.finish()
    #expect(update.saved)
    #expect(original.saved)
    #expect(try Data(contentsOf: original.destination) == Data([1, 2, 3, 4]))
    #expect(try fm.contentsOfDirectory(atPath: directory.path) == [name])
  }

  @Test func requiresFreshRobotStatus() {
    let now = ContinuousClock.now
    var state = RobotDownloads.RobotState()
    #expect(state.stale(at: now))
    state.lastUpdate = now
    #expect(!state.stale(at: now + .seconds(2)))
    #expect(state.stale(at: now + .seconds(3)))
    state.lastUpdate = now + .seconds(4)
    #expect(!state.stale(at: now + .seconds(4)))
  }
}
