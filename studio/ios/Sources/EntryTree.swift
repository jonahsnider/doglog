import SwiftUI

/// Match each word independently. Offsets are relative to the full path, including its slashes.
private struct EntryQuery {
  let words: [Substring]

  init(_ search: String) {
    words = search.lowercased().split { !$0.isLetter && !$0.isNumber }
  }

  func match(_ path: String, type: String?) -> Set<Int>? {
    guard !words.isEmpty else { return [] }
    let name = path.lowercased()
    var positions = Set<Int>()
    for word in words {
      if let indexes = offsets(of: word, in: name) {
        positions.formUnion(indexes)
      } else if let type, offsets(of: word, in: type.lowercased()) != nil {
        // Struct and protobuf types can match, but aren't part of the displayed path.
        continue
      } else {
        return nil
      }
    }
    return positions
  }

  private func offsets(of word: Substring, in name: String) -> [Int]? {
    // Prefer a contiguous match near the leaf over scattered initials in its parents.
    if let range = name.range(of: word, options: .backwards) {
      let start = name.distance(from: name.startIndex, to: range.lowerBound)
      return Array(start..<(start + word.count))
    }
    var remaining = word
    var offsets: [Int] = []
    for (offset, character) in name.enumerated() where remaining.first == character {
      offsets.append(offset)
      remaining.removeFirst()
      if remaining.isEmpty { return offsets }
    }
    return nil
  }
}

/// Rebuild the hierarchy only when the log or a path's placement changes.
@Observable final class EntryTree {
  enum Placement: String { case pinned, hidden }

  struct Sections {
    var pinned: [Node] = []
    var main: [Node] = []
    var hidden: [Node] = []
    var isEmpty: Bool { pinned.isEmpty && main.isEmpty && hidden.isEmpty }
  }

  struct Node: Identifiable {
    let id: String
    var label: String
    let entry: Entry?
    let children: [Node]
    let count: Int

    var highlights: Set<Int> = []

    fileprivate func filtered(query: EntryQuery, widget: String?, tree: EntryTree, matchedParent: Int? = nil) -> Node? {
      let positions = entry.flatMap { entry -> Set<Int>? in
        if let widget, !tree.accepts(entry, widget: widget) { return nil }
        return query.match(id, type: tree.searchTypes[entry.name])
      }
      // A parent match shouldn't also list every element of an array or field of a struct.
      let matching = positions.flatMap { offsets -> Entry? in
        if let matchedParent, let root = tree.fieldRoots[id], matchedParent >= root.count,
          offsets.allSatisfy({ $0 < matchedParent })
        {
          return nil
        }
        return entry
      }
      let parent = !query.words.isEmpty && positions != nil ? id.count : matchedParent
      let branches = children.compactMap {
        $0.filtered(query: query, widget: widget, tree: tree, matchedParent: parent)
      }
      guard matching != nil || !branches.isEmpty else { return nil }
      return Node(
        id: id, label: label, entry: matching, children: branches,
        count: branches.reduce(matching == nil ? 0 : 1) { $0 + $1.count },
        highlights: branches.reduce(into: positions ?? []) { $0.formUnion($1.highlights) })
    }

    func title(_ text: String) -> Text {
      guard !highlights.isEmpty else { return Text(text) }
      let start = id.count - text.count
      var result = AttributedString(text)
      var index = result.startIndex
      for offset in 0..<text.count {
        let end = result.characters.index(after: index)
        if highlights.contains(start + offset) {
          result[index..<end].foregroundColor = .accentColor
          result[index..<end].inlinePresentationIntent = .stronglyEmphasized
        }
        index = end
      }
      return Text(result)
    }
  }

  let entries: [Entry]
  let limit: Int
  private var sections = Sections()
  private(set) var defaults: Set<String> = []
  private static let storageKey = "entryPlacements"
  private let defaultsStore: UserDefaults
  private var placements: [String: String]

  let compatible: [String: [String]]
  private let searchTypes: [String: String]
  private let fieldRoots: [String: String]

  init(
    _ entries: [Entry], searchTypes: [String: String], compatible: [String: [String]],
    fieldRoots: [String: String] = [:], limit: Int,
    defaultsStore: UserDefaults = .standard
  ) {
    self.defaultsStore = defaultsStore
    placements = defaultsStore.dictionary(forKey: Self.storageKey) as? [String: String] ?? [:]
    self.limit = limit
    self.compatible = compatible
    self.searchTypes = searchTypes
    self.fieldRoots = fieldRoots
    self.entries = entries
    rebuild()
  }

  func accepts(_ entry: Entry, widget: String) -> Bool {
    compatible[entry.name]?.contains(widget) == true
  }

  /// Offer a few graphable siblings without making the user search the entire log again.
  func graphSuggestions(for selected: [Entry]) -> [Entry] {
    guard selected.count < limit, let first = selected.first(where: { accepts($0, widget: "graph") }) else { return [] }
    let folder = first.name.dropLast(first.title.count)
    let names = Set(selected.map(\.name))
    var candidates: [Entry] = []
    func visit(_ nodes: [Node]) {
      for node in nodes {
        if let entry = node.entry, !names.contains(entry.name), entry.name.dropLast(entry.title.count) == folder,
          accepts(entry, widget: "graph")
        {
          candidates.append(entry)
        }
        if folder.hasPrefix(node.id + "/") { visit(node.children) }
      }
    }
    visit(sections.main)
    visit(sections.pinned)
    let roles = /actual|measured|setpoint|target|desired|reference|goal|commanded/
    func signal(_ entry: Entry) -> String {
      entry.title.lowercased().replacing(roles, with: "").filter { $0.isLetter || $0.isNumber }
    }
    let base = signal(first)
    func priority(_ entry: Entry) -> Int {
      if !base.isEmpty && signal(entry) == base { return 0 }
      return entry.title.lowercased().contains(roles) ? 1 : 2
    }
    return Array(
      candidates.sorted {
        let left = priority($0)
        let right = priority($1)
        return left == right ? $0.title.localizedStandardCompare($1.title) == .orderedAscending : left < right
      }.prefix(5))
  }

  func widgetChoices(for selected: [Entry]) -> [String] {
    guard let first = selected.first else { return [] }
    return (compatible[first.name] ?? []).filter { widget in
      selected.dropFirst().allSatisfy { accepts($0, widget: widget) }
    }
  }

  func placement(_ path: String) -> Placement? {
    placements[path].flatMap(Placement.init)
  }

  func move(_ path: String, to placement: Placement?) {
    placements[path] = placement?.rawValue
    defaultsStore.set(placements, forKey: Self.storageKey)
    rebuild()
  }

  private func rebuild() {
    var children: [String: Set<String>] = [:]
    var values: [String: Entry] = [:]
    for entry in entries {
      var path = ""
      for part in entry.name.split(separator: "/", omittingEmptySubsequences: false).dropFirst(
        entry.name.hasPrefix("/") ? 1 : 0)
      {
        let next = path + "/" + part
        children[path, default: []].insert(next)
        path = next
      }
      values[path] = entry
    }

    var result = Sections()
    func build(_ path: String) -> Node? {
      let label = path.hasSuffix("/") ? "/" : String(path.split(separator: "/").last ?? "")
      let branches = (children[path] ?? []).sorted { $0.localizedStandardCompare($1) == .orderedAscending }.compactMap(
        build)
      guard !branches.isEmpty || values[path] != nil else { return nil }
      let destination = placement(path)
      if destination == nil, values[path] == nil, branches.count == 1, var only = branches.first, !only.children.isEmpty
      {
        only.label = label + "/" + only.label
        return only
      }
      let count = branches.reduce(values[path] == nil ? 0 : 1) { $0 + $1.count }
      let node = Node(
        id: path, label: destination == nil ? label : path, entry: values[path], children: branches, count: count)
      switch destination {
      case .pinned: result.pinned.append(node)
      case .hidden: result.hidden.append(node)
      case nil: return node
      }
      return nil
    }

    result.main = (children[""] ?? []).sorted { $0.localizedStandardCompare($1) == .orderedAscending }.compactMap(build)
    result.pinned.sort { $0.id.localizedStandardCompare($1.id) == .orderedAscending }
    result.hidden.sort { $0.id.localizedStandardCompare($1.id) == .orderedAscending }
    sections = result
    let groups = result.main.filter { !$0.children.isEmpty }
    var expanded = Set<String>()
    if groups.count == 1 { expanded.insert(groups[0].id) }
    let outputs = [
      "/Robot", "/Telemetry", "/NT:/Telemetry", "/RealOutputs", "/AdvantageKit/RealOutputs",
      "/NT:/AdvantageKit/RealOutputs",
    ]
    func expandOutputs(_ nodes: [Node]) {
      for node in nodes where !node.children.isEmpty {
        if outputs.contains(where: { node.id == $0 || node.id.hasPrefix($0 + "/") }) {
          expanded.insert(node.id)
        } else if outputs.contains(where: { $0.hasPrefix(node.id + "/") && children[$0] != nil }) {
          expanded.insert(node.id)
          expandOutputs(node.children)
        }
      }
    }
    expandOutputs(groups)
    defaults = expanded
  }

  func expanded(for selected: [Entry]) -> Set<String> {
    var expanded = defaults
    for entry in selected {
      for index in entry.name.indices.dropFirst() where entry.name[index] == "/" {
        expanded.insert(String(entry.name[..<index]))
      }
      expanded.insert(entry.name)
    }
    return expanded
  }

  /// A widget may accept individual fields but not their parent. Leave that group closed
  /// until the search mentions a field below it.
  func expandsInSearch(_ node: Node) -> Bool {
    var first = node
    while let child = first.children.first { first = child }
    guard let root = fieldRoots[first.id], root.count <= node.id.count else { return true }
    return node.highlights.contains { $0 >= node.id.count }
  }

  func matching(_ search: String, widget: String? = nil) -> Sections {
    let query = EntryQuery(search)
    if query.words.isEmpty && widget == nil { return sections }
    func filter(_ nodes: [Node]) -> [Node] {
      nodes.compactMap { $0.filtered(query: query, widget: widget, tree: self) }
    }
    return Sections(pinned: filter(sections.pinned), main: filter(sections.main), hidden: filter(sections.hidden))
  }
}

struct EntryRows<Leaf: View>: View {
  let tree: EntryTree
  let sections: EntryTree.Sections
  let defaults: Set<String>
  let search: String
  var selected: [Entry] = []
  var dashboards: [Dashboard] = []
  var edit: ((Dashboard) -> Void)?
  @ViewBuilder let leaf: (Entry, Text) -> Leaf
  @State private var toggled: Set<String> = []
  @State private var searchToggled: Set<String> = []

  private struct Row: Identifiable {
    let node: EntryTree.Node
    let depth: Int
    let open: Bool?
    var id: String { (open == nil ? "entry:" : "group:") + node.id }
  }

  private func visible(_ nodes: [EntryTree.Node]) -> [Row] {
    let browsing = EntryQuery(search).words.isEmpty
    var rows: [Row] = []
    func append(_ nodes: [EntryTree.Node], depth: Int) {
      for node in nodes {
        if node.children.isEmpty {
          rows.append(Row(node: node, depth: depth, open: nil))
          continue
        }
        let open =
          browsing
          ? defaults.contains(node.id) != toggled.contains(node.id)
          : tree.expandsInSearch(node) != searchToggled.contains(node.id)
        rows.append(Row(node: node, depth: depth, open: open))
        if open {
          if node.entry != nil { rows.append(Row(node: node, depth: depth + 1, open: nil)) }
          append(node.children, depth: depth + 1)
        }
      }
    }
    append(nodes, depth: 0)
    return rows
  }

  @State private var showHidden = false
  @State private var details: Entry?

  var body: some View {
    Group {
      if !sections.pinned.isEmpty {
        Section("Pinned") { rows(sections.pinned, in: .pinned) }
      }
      Section {
        rows(sections.main, in: nil)
      } header: {
        if !sections.main.isEmpty { Text("Entries") }
      }
      if !sections.hidden.isEmpty {
        Section {
          DisclosureGroup(isExpanded: $showHidden) {
            rows(sections.hidden, in: .hidden)
          } label: {
            Label("Hidden", systemImage: "eye.slash")
          }
        }
      }
    }
    .onChange(of: search, initial: true) {
      searchToggled.removeAll()
      showHidden = !EntryQuery(search).words.isEmpty
    }
    .sheet(item: $details) { entry in EntryDetails(path: entry.name) }
  }

  private func rows(_ nodes: [EntryTree.Node], in section: EntryTree.Placement?) -> some View {
    ForEach(visible(nodes)) { row in
      let node = row.node
      let indent = CGFloat(min(row.depth, 7) * 16)
      if let open = row.open {
        let active = selected.contains { $0.name.hasPrefix(node.id + "/") || $0.name == node.id }
        Button {
          withAnimation(.snappy) {
            if EntryQuery(search).words.isEmpty {
              if !toggled.insert(node.id).inserted { toggled.remove(node.id) }
            } else if !searchToggled.insert(node.id).inserted {
              searchToggled.remove(node.id)
            }
          }
        } label: {
          HStack {
            Label {
              node.title(node.label)
            } icon: {
              Image(systemName: open ? "folder.fill" : "folder")
            }
            if active { Circle().fill(.tint).frame(width: 6, height: 6) }
            Spacer()
            Text(node.count, format: .number).foregroundStyle(.secondary).font(.subheadline)
            Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
              .rotationEffect(.degrees(open ? 90 : 0))
          }
          .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .padding(.leading, indent)
        .accessibilityValue(open ? "Expanded" : "Collapsed")
        .modifier(EntryActions(tree: tree, path: node.id, section: section))
      } else if let entry = node.entry {
        let label = row.depth == 0 && section != nil ? node.id : entry.title
        leaf(entry, node.title(label)).padding(.leading, indent)
          .modifier(
            EntryActions(
              tree: tree, path: node.id, section: section, inspect: { details = entry },
              entry: entry, dashboards: dashboards, edit: edit))
      }
    }
  }
}
