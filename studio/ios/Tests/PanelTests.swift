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
