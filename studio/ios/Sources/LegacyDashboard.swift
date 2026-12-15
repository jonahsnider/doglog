import Foundation

// Read the original native library once per app launch. Imported IDs are tracked alongside Studio documents.
struct LegacyPanel: Decodable {
  var entries: [Entry]
  var widget: String
  private struct Style: Hashable, Codable {
    let role: String?
    let color: Int?
    let hidden: Bool?
    let robot: String?
    var sources: [String]
  }

  private var styles: [String: Style]?
  private var options: [String: String] = [:]

  var layout: [String: Any] {
    let bindings = entries.map { entry -> [String: Any] in
      var binding: [String: Any] = ["entry": entry.name]
      guard let style = styles?[entry.name] else { return binding }
      binding["role"] = style.role
      binding["color"] = style.color
      binding["hidden"] = style.hidden
      binding["robot"] = style.robot
      let indexes = style.sources.compactMap { source in entries.firstIndex { $0.name == source } }
      if !indexes.isEmpty { binding["connectedFrom"] = indexes }
      return binding
    }
    var widget: [String: Any] = ["type": self.widget, "bindings": bindings]
    if !options.isEmpty { widget["options"] = options }
    return ["kind": "pane", "widget": widget]
  }
}

struct LegacyDashboard: Decodable {
  let id: UUID
  var title: String
  var panels: [LegacyPanel]

}
