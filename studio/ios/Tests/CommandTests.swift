import Foundation
import SwiftUI
import Testing

@testable import Studio

struct CommandTests {
  private final class Fixture {}

  private func fixture<T: Decodable>(_ name: String) throws -> T {
    let url = try #require(Bundle(for: Fixture.self).url(forResource: name, withExtension: "json"))
    return try JSONDecoder().decode(T.self, from: Data(contentsOf: url))
  }

  private struct Search: Decodable {
    struct Item: Decodable {
      let label: String
      let keywords: [String]?
    }
    let items: [Item]
    let best: [String: String]
    let none: [String]
    struct Highlight: Decodable {
      let query: String
      let label: String
      /// Start and end offsets, one pair after another
      let ranges: [Int]?
    }
    let highlights: [Highlight]
  }

  @Test func searchRunsTheSameCommandAsTheWeb() throws {
    let search: Search = try fixture("command-search")
    func matches(_ query: String) -> [String] {
      CommandSearch.matches(search.items, query: query) { ($0.label, $0.keywords ?? []) }.map(\.label)
    }
    for (query, label) in search.best { #expect(matches(query).first == label, "\(query)") }
    for query in search.none { #expect(matches(query).isEmpty, "\(query)") }
    #expect(matches("").count == search.items.count)
    for highlight in search.highlights {
      let ranges = highlight.ranges ?? []
      let offsets = stride(from: 0, to: ranges.count, by: 2)
        .flatMap { ranges[$0]..<ranges[$0 + 1] }
      #expect(CommandSearch.highlights(highlight.label, query: highlight.query) == Set(offsets), "\(highlight.query)")
    }
  }

  private struct BestSplit: Decodable {
    let name: String
    let size: [CGFloat]
    let pane: [CGFloat]
    let right: Bool
    let down: Bool
    let direction: String
  }

  @Test func bestFitSplitsAlongTheLongerSide() throws {
    let cases: [BestSplit] = try fixture("best-split")
    for split in cases {
      let pane = DashboardPane(id: "pane", type: nil, entries: [], right: split.right, down: split.down)
      let row = DashboardRow(
        id: "drive", scope: nil, title: "Drive", folder: false, depth: 0,
        rects: [PaneRect(paneId: "pane", x: 0, y: 0, width: split.pane[0], height: split.pane[1])], panes: [pane])
      let size = CGSize(width: split.size[0], height: split.size[1])
      #expect(row.bestSplit(pane, in: size) == split.direction, "\(split.name)")
    }
  }

  @Test func shortcutsReadLikeTheMenus() {
    #expect(KeyboardShortcut("d", modifiers: [.command, .shift]).label == "⇧⌘D")
    #expect(KeyboardShortcut(.leftArrow, modifiers: [.command, .shift]).label == "⇧⌘←")
    #expect(KeyboardShortcut(.return).label == "⌘↩\u{FE0E}")
  }

  private struct Targets: Decodable {
    let valid: [String: String]
    let invalid: [String]
  }

  @Test func robotTargetsMatchTheWeb() throws {
    let targets: Targets = try fixture("robot-targets")
    for (target, host) in targets.valid { #expect(RobotDownloads.address(target) == host, "\(target)") }
    for target in targets.invalid { #expect(RobotDownloads.address(target) == nil, "\(target)") }
  }

  @Test func blankRobotTargetFollowsTheTeam() {
    let inherited = RobotTarget(" ", team: 581)
    #expect(inherited.host == "10.5.81.2")
    #expect(inherited.saved.isEmpty)
    #expect(inherited.placeholder == "581")
    let entered = RobotTarget(" 254 ", team: 581)
    #expect(entered.saved == "254")
    #expect(entered.host == "10.2.54.2")
    #expect(entered.description == "Connect uses 10.2.54.2. Clear to use team 581.")
    #expect(RobotTarget("", team: nil).host == nil)
    #expect(RobotTarget("", team: nil).valid)
    #expect(!RobotTarget("25600", team: 581).valid)
    #expect(RobotTarget("", team: 30000).host == nil)
  }
}
