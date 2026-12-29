import Foundation
import Testing

@testable import Studio

@Test func legacyDashboardKeepsFieldConnectionsAndStyles() throws {
  let json = #"""
    {"id":"90782E2B-6794-4B96-AB5A-519B426963EE","title":"Drive","panels":[
    {"widget":"field","entries":[{"name":"/A","widget":"field"},{"name":"/B","widget":"field"}],
    "options":{"view":"3d"},"styles":{"/A":{"hidden":true,"color":3,"sources":[]},"/B":{"role":"ghost","sources":["/A"]}}}]}
    """#
  let saved = try JSONDecoder().decode(LegacyDashboard.self, from: Data(json.utf8))
  let widget = try #require(saved.panels.first?.layout["widget"] as? [String: Any])
  let entries = try #require(widget["bindings"] as? [[String: Any]])
  #expect(entries[0]["hidden"] as? Bool == true)
  #expect(entries[0]["color"] as? Int == 3)
  #expect(entries[1]["connectedFrom"] as? [Int] == [0])
  #expect(entries[1]["role"] as? String == "ghost")
  #expect((widget["options"] as? [String: String])?["view"] == "3d")
}

@Test func sharedLinksOnlyOpenVerifiedTeamDashboards() throws {
  let url = try #require(URL(string: "https://doglog.studio/shared/1234567890abcdef"))
  let id = try #require(DashboardRow.linkID(url))
  #expect(id == "1234567890abcdef")
  let other = try #require(URL(string: "https://example.org/shared/1234567890abcdef"))
  #expect(DashboardRow.linkID(other) == nil)
  let row = DashboardRow(id: id, scope: "cloud:team", title: "Drive", folder: false, depth: 0)
  #expect(!DashboardRow.canOpen(id, in: [row], scope: nil))
  #expect(!DashboardRow.canOpen(id, in: [row], scope: "cloud:other"))
  #expect(DashboardRow.canOpen(id, in: [row], scope: "cloud:team"))
}

@Test func foldersCannotMoveIntoThemselvesOrTheirContents() {
  func folder(_ id: String, parent: String? = nil, scope: String? = nil) -> DashboardRow {
    DashboardRow(id: id, scope: scope, title: id, folder: true, parent: parent, depth: 0)
  }
  let outer = folder("outer")
  let dashboard = DashboardRow(id: "drive", scope: nil, title: "Drive", folder: false, parent: "inner", depth: 2)
  let rows = [
    outer, folder("inner", parent: "outer"), folder("deepest", parent: "inner"), dashboard, folder("other"),
    folder("shared", scope: "cloud:team"),
  ]
  #expect(outer.destinations(in: rows).map(\.id) == ["other"])
  #expect(rows[1].destinations(in: rows).map(\.id) == ["outer", "other"])
  #expect(dashboard.destinations(in: rows).map(\.id) == ["outer", "inner", "deepest", "other"])
}

@Test func checklistFollowsFocusAndRecoversWhenThePaneCloses() {
  let first = DashboardPane(id: "first", type: "graph", entries: ["/A"], right: true, down: true)
  let second = DashboardPane(id: "second", type: "graph", entries: ["/B"], right: true, down: true)
  var row = DashboardRow(
    id: "drive", scope: nil, title: "Drive", folder: false, depth: 0,
    focus: second.id, panes: [first, second])
  #expect(row.activePane?.entries == ["/B"])
  row.panes = [first]
  #expect(row.activePane?.entries == ["/A"])
  row.panes = []
  #expect(row.activePane == nil)
}

@Test func entryChangeWaitsForTheResultingDashboardAndPane() {
  let first = DashboardPane(id: "first", type: "value", entries: ["/A"], right: true, down: true)
  let second = DashboardPane(id: "second", type: "graph", entries: ["/B"], right: true, down: true)
  var row = DashboardRow(
    id: "drive", scope: nil, title: "Drive", folder: false, depth: 0,
    focus: first.id, panes: [first, second])
  var change = EntryChange(name: "/B", checked: true)
  #expect(!change.applied(to: row))
  change.dashboardID = row.id
  #expect(!change.applied(to: row))
  row.focus = second.id
  #expect(change.applied(to: row))
  #expect(!EntryChange(name: "/B", checked: false, dashboardID: row.id).applied(to: row))
  #expect(!EntryChange(name: "/B", checked: true, dashboardID: "other").applied(to: row))
}

@Test func closingSelectsTheNextOpenDashboard() {
  func neighbor(_ id: String?, _ after: [String]) -> String? {
    DashboardRow.neighbor(of: id, before: ["a", "b", "c", "d"], after: after)
  }
  #expect(neighbor("b", ["a", "c", "d"]) == "c")
  #expect(neighbor("d", ["a", "b", "c"]) == "c")
  // Closed with others in its folder
  #expect(neighbor("b", ["c", "d"]) == "c")
  #expect(neighbor("c", ["a", "b"]) == "b")
  #expect(neighbor("a", []) == nil)
  #expect(neighbor(nil, ["a", "b"]) == "a")
}

@Test func nestedDashboardsListTheFoldersToExpand() {
  func row(_ id: String, folder: Bool = true, parent: String? = nil) -> DashboardRow {
    DashboardRow(id: id, scope: nil, title: id, folder: folder, parent: parent, depth: 0)
  }
  let drive = row("drive", folder: false, parent: "week")
  let rows = [row("season"), row("week", parent: "season"), drive, row("other")]
  #expect(drive.ancestors(in: rows) == ["week", "season"])
  #expect(rows[0].ancestors(in: rows).isEmpty)
}
