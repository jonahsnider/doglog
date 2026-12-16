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
}
