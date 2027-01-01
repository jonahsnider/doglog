import SwiftUI

/// Match each word independently. Offsets are relative to the full path, including its slashes.
private struct EntryQuery {
  let words: [Substring]
  var allowAbbreviations = false

  init(_ search: String) {
    words = search.lowercased().split { !$0.isLetter && !$0.isNumber }
  }

  func match(_ path: String, aliases: String?) -> Set<Int>? {
    guard !words.isEmpty else { return [] }
    let name = path.lowercased()
    var positions = Set<Int>()
    for word in words {
      if let indexes = offsets(of: word, in: name) {
        positions.formUnion(indexes)
      } else if let aliases, offsets(of: word, in: aliases.lowercased()) != nil {
        // Device IDs and types can match without highlighting the displayed path.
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
    if !allowAbbreviations {
      // Allow separators inside the word, like `module_states` for `modulestates`.
      let letters = name.enumerated().filter { $0.element.isLetter || $0.element.isNumber }
      let plain = String(letters.map(\.element))
      guard let range = plain.range(of: word, options: .backwards) else { return nil }
      let start = plain.distance(from: plain.startIndex, to: range.lowerBound)
      return letters[start..<(start + word.count)].map(\.offset)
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

    var contextOnly = false
    var highlights: Set<Int> = []
    /// The entry and the ones below it.
    var entries: [Entry] { [entry].compactMap { $0 } + children.flatMap(\.entries) }

    fileprivate func filtered(query: EntryQuery, widget: String?, tree: EntryTree, matchedParent: Int? = nil) -> Node? {
      let positions = entry.flatMap { entry -> Set<Int>? in
        if let widget, !tree.accepts(entry, widget: widget) { return nil }
        return query.match(id, aliases: tree.searchAliases[entry.name])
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
        contextOnly: contextOnly,
        highlights: branches.reduce(into: positions ?? []) { $0.formUnion($1.highlights) })
    }

    func title(_ text: String) -> Text {
      let start = id.count - text.count
      return Text(text, highlights: Set(highlights.map { $0 - start }))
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
  private let searchAliases: [String: String]
  private let fieldRoots: [String: String]
  /// The names of the sources that have each entry only some visible sources have.
  let sources: [String: [String]]
  /// Entries that can be tuned on the connected robot.
  let tunable: Set<String>

  init(
    _ entries: [Entry], searchAliases: [String: String], compatible: [String: [String]],
    fieldRoots: [String: String] = [:], sources: [String: [String]] = [:], tunable: Set<String> = [], limit: Int,
    defaultsStore: UserDefaults = .standard
  ) {
    self.defaultsStore = defaultsStore
    placements = defaultsStore.dictionary(forKey: Self.storageKey) as? [String: String] ?? [:]
    self.limit = limit
    self.compatible = compatible
    self.searchAliases = searchAliases
    self.fieldRoots = fieldRoots
    self.sources = sources
    self.tunable = tunable
    self.entries = entries
    rebuild()
  }

  func accepts(_ entry: Entry, widget: String) -> Bool {
    compatible[entry.name]?.contains(widget) == true
  }

  /// The names a new widget keeps. Ones missing from the log might fit it.
  func retained(_ names: [String], widget: String) -> [String] {
    names.filter { compatible[$0]?.contains(widget) != false }
  }

  func limit(for widget: String?) -> Int { widget == "tuning" ? .max : widget == "value" ? 1 : limit }

  func widgetChoices(for selected: [Entry]) -> [String] {
    guard let first = selected.first else { return [] }
    return (compatible[first.name] ?? []).filter { widget in
      selected.count <= limit(for: widget) && selected.dropFirst().allSatisfy { accepts($0, widget: widget) }
    }
  }

  // A dot-prefixed group moves as a unit, including any dot-prefixed children.
  private func hiddenByDefault(_ path: String) -> Bool {
    guard let dot = path.range(of: "/.") else { return false }
    return dot.lowerBound == path.lastIndex(of: "/")
  }

  func placement(_ path: String) -> Placement? {
    if let saved = placements[path] { return Placement(rawValue: saved) }
    return hiddenByDefault(path) ? .hidden : nil
  }

  func move(_ path: String, to placement: Placement?) {
    placements[path] = placement?.rawValue ?? (hiddenByDefault(path) ? "main" : nil)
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

    var pins: [Node] = []
    func build(_ parent: String, parentHidden: Bool) -> (main: [Node], hidden: [Node]) {
      var main: [Node] = []
      var hidden: [Node] = []
      let paths = (children[parent] ?? []).sorted { $0.localizedStandardCompare($1) == .orderedAscending }
      for path in paths {
        let label = path.hasSuffix("/") ? "/" : String(path.split(separator: "/").last ?? "")
        let destination = placement(path)
        let isHidden = destination == .hidden || (parentHidden && destination != .pinned)
        let branches = build(path, parentHidden: isHidden)

        func node(_ children: [Node], contextOnly: Bool = false) -> Node {
          let entry = contextOnly ? nil : values[path]
          let pinned = !contextOnly && destination == .pinned
          if destination == nil || contextOnly, entry == nil, children.count == 1, var only = children.first,
            !only.children.isEmpty
          {
            only.label = label + "/" + only.label
            return only
          }
          let count = children.reduce(entry == nil ? 0 : 1) { $0 + $1.count }
          return Node(
            id: path, label: pinned ? path : label, entry: entry, children: children, count: count,
            contextOnly: contextOnly)
        }

        if !isHidden && !branches.hidden.isEmpty {
          hidden.append(node(branches.hidden, contextOnly: true))
        }
        let own = isHidden ? branches.hidden : branches.main
        guard !own.isEmpty || values[path] != nil else { continue }
        if destination == .pinned {
          pins.append(node(own))
        } else if isHidden {
          hidden.append(node(own))
        } else {
          main.append(node(own))
        }
      }
      return (main, hidden)
    }

    let roots = build("", parentHidden: false)
    pins.sort { $0.id.localizedStandardCompare($1.id) == .orderedAscending }
    let result = Sections(pinned: pins, main: roots.main, hidden: roots.hidden)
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
    var query = EntryQuery(search)
    if widget == nil && query.words.isEmpty { return sections }

    func results() -> Sections {
      func filter(_ nodes: [Node]) -> [Node] {
        nodes.compactMap { $0.filtered(query: query, widget: widget, tree: self) }
      }
      return Sections(pinned: filter(sections.pinned), main: filter(sections.main), hidden: filter(sections.hidden))
    }

    let exact = results()
    guard exact.isEmpty, !query.words.isEmpty else { return exact }
    query.allowAbbreviations = true
    return results()
  }
}

struct EntryRows<Leaf: View>: View {
  let tree: EntryTree
  let sections: EntryTree.Sections
  // Keep manual expansion stable when a checkmark changes.
  @State var defaults: Set<String>
  let search: String
  var selected: [Entry] = []
  var reveal: String?
  var openDashboard: ((String) -> Void)?
  /// Left out while the dashboard is locked.
  var groupActions: EntryGroupActions?
  /// The list presents this. A sheet on these rows would be presented once per section.
  @Binding var metadata: EntryMetadata?
  @ViewBuilder let leaf: (Entry, Text) -> Leaf
  @State private var toggled: Set<String> = []
  @State private var searchToggled: Set<String> = []

  private struct Row: Identifiable {
    let node: EntryTree.Node
    let depth: Int
    let open: Bool?
    var id: String { (open == nil ? "entry:" : "group:") + node.id }
  }

  private func visible(_ nodes: [EntryTree.Node], hidden: Bool) -> [Row] {
    let browsing = EntryQuery(search).words.isEmpty
    var rows: [Row] = []
    func append(_ nodes: [EntryTree.Node], depth: Int) {
      for node in nodes {
        if node.children.isEmpty {
          rows.append(Row(node: node, depth: depth, open: nil))
          continue
        }
        let key = hidden ? "hidden:" + node.id : node.id
        let open =
          browsing
          ? (!hidden && defaults.contains(node.id)) != toggled.contains(key)
          : tree.expandsInSearch(node) != searchToggled.contains(key)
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

  var body: some View {
    Group {
      if !sections.pinned.isEmpty {
        Section("Pinned") { rows(sections.pinned, in: .pinned) }
      }
      Section {
        rows(sections.main, in: nil)
      } header: {
        if !sections.main.isEmpty && !(sections.pinned.isEmpty && selected.isEmpty) { Text("Entries") }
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
    .onChange(of: reveal, initial: true) {
      guard let reveal else { return }
      func contains(_ nodes: [EntryTree.Node]) -> Bool {
        nodes.contains { $0.entry?.name == reveal || contains($0.children) }
      }
      let hidden = contains(sections.hidden)
      if hidden { showHidden = true }
      for path in defaults where reveal == path || reveal.hasPrefix(path + "/") {
        if hidden { toggled.insert("hidden:" + path) } else { toggled.remove(path) }
      }
    }
  }

  private func rows(_ nodes: [EntryTree.Node], in section: EntryTree.Placement?) -> some View {
    ForEach(visible(nodes, hidden: section == .hidden)) { row in
      let node = row.node
      let indent = CGFloat(min(row.depth, 7) * 16)
      if let open = row.open {
        let key = section == .hidden ? "hidden:" + node.id : node.id
        let active = selected.contains { $0.name.hasPrefix(node.id + "/") || $0.name == node.id }
        let group = Button {
          withAnimation(.snappy) {
            if EntryQuery(search).words.isEmpty {
              if !toggled.insert(key).inserted { toggled.remove(key) }
            } else if !searchToggled.insert(key).inserted {
              searchToggled.remove(key)
            }
          }
        } label: {
          HStack {
            Label {
              node.title(node.label)
            } icon: {
              Image(systemName: "chevron.right")
                .font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                .rotationEffect(.degrees(open ? 90 : 0))
            }
            if active { Circle().fill(.tint).frame(width: 6, height: 6) }
            Spacer()
            Text(node.count, format: .number).foregroundStyle(.secondary).font(.subheadline)
          }
          .frame(minHeight: 44)
          .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .padding(.leading, indent)
        .accessibilityValue(open ? "Expanded" : "Collapsed")
        if node.contextOnly {
          group
        } else {
          group.modifier(
            EntryActions(
              tree: tree, path: node.id, section: section,
              group: node.entry == nil ? node.entries : [], groupActions: groupActions))
        }
      } else if let entry = node.entry {
        let label = row.depth == 0 && section == .pinned ? node.id : entry.title
        leaf(entry, node.title(label)).padding(.leading, indent)
          .modifier(
            EntryActions(
              tree: tree, path: node.id, section: section, inspect: { metadata = $0 },
              entry: entry, openDashboard: openDashboard))
      }
    }
    .listRowInsets(.compactRow)
  }
}
