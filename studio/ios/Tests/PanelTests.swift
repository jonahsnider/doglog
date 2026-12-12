import Foundation
import Testing

@testable import Studio

struct PanelTests {
  private let a = Entry(name: "/A", widget: "field")
  private let b = Entry(name: "/B", widget: "field")
  private let c = Entry(name: "/C", widget: "field")

  private func bindings(_ panel: Panel) throws -> [[String: Any]] {
    let widget = try #require(panel.layout["widget"] as? [String: Any])
    return try #require(widget["bindings"] as? [[String: Any]])
  }

  @Test func partialLogDoesNotEraseMissingSeriesOrRetargetConnections() throws {
    var saved = Panel(entries: [a, b, c])
    let original =
      #"{"type":"field","bindings":[{"entry":"/A","hidden":true},{"entry":"/B","color":2},{"entry":"/C","connectedFrom":[0,1]}]}"#
    saved.update(from: try JSONDecoder().decode(RenderedWidget.self, from: Data(original.utf8)))
    var display = saved
    display.entries.removeFirst()
    let partial = try bindings(display)
    #expect(partial[1]["connectedFrom"] as? [Int] == [0])
    let edit = #"{"type":"field","bindings":[{"entry":"/B","color":3},{"entry":"/C"}]}"#
    saved.update(from: try JSONDecoder().decode(RenderedWidget.self, from: Data(edit.utf8)))
    let reopened = try JSONDecoder().decode(Panel.self, from: JSONEncoder().encode(saved))
    let restored = try bindings(reopened)
    #expect(restored[0]["hidden"] as? Bool == true)
    #expect(restored[1]["color"] as? Int == 3)
    #expect(restored[2]["connectedFrom"] as? [Int] == [0])
  }

  @Test func graphPaletteSlotsFollowPathsWhenReordered() throws {
    var graph = Panel(entries: [a, b, c], widget: "graph")
    let incoming =
      #"{"type":"graph","bindings":[{"entry":"/A","color":0,"hidden":true},{"entry":"/B","color":3,"role":"left"},{"entry":"/C"}]}"#
    graph.update(from: try JSONDecoder().decode(RenderedWidget.self, from: Data(incoming.utf8)))
    graph.setEntries([c, b, a], widget: "graph")
    let restored = try JSONDecoder().decode(Panel.self, from: JSONEncoder().encode(graph))
    let outgoing = try bindings(restored)
    #expect(outgoing[0]["color"] == nil)
    #expect(outgoing[1]["color"] as? Int == 3)
    #expect(outgoing[1]["role"] as? String == "left")
    #expect(outgoing[2]["color"] as? Int == 0)
    #expect(outgoing[2]["hidden"] as? Bool == true)
  }

  @Test func changingWidgetDropsIncompatibleOptionsAndLateChanges() throws {
    var panel = Panel(entries: [a])
    let field = #"{"type":"field","options":{"view":"3d"},"bindings":[{"entry":"/A","role":"robot"}]}"#
    let update = try JSONDecoder().decode(RenderedWidget.self, from: Data(field.utf8))
    panel.update(from: update)
    panel.setEntries([a], widget: "table")
    panel.update(from: update)
    let widget = try #require(panel.layout["widget"] as? [String: Any])
    #expect(widget["options"] == nil)
    #expect(try bindings(panel)[0]["role"] == nil)
  }
}
