import SwiftUI
import WebKit

/// Ranks commands by how directly they match. Android has the same order, see `test-fixtures/command-search.json`.
enum CommandSearch {
  private static func words(_ text: String) -> [Substring] { text.split { !$0.isLetter && !$0.isNumber } }

  private static func rank(_ label: String, keywords: [String], query: String) -> Int? {
    if label == query { return 0 }
    if label.hasPrefix(query) { return 1 }
    if label.contains(" " + query) { return 2 }
    if label.contains(query) { return 3 }
    let wanted = words(query)
    let known = words(([label] + keywords).joined(separator: " ").lowercased())
    guard !wanted.isEmpty, wanted.allSatisfy({ word in known.contains { $0.hasPrefix(word) } }) else { return nil }
    return 4
  }

  private static func abbreviates(_ label: String, query: String) -> Bool {
    var remaining = query.filter { !$0.isWhitespace }[...]
    for character in label where remaining.first == character { remaining.removeFirst() }
    return remaining.isEmpty
  }

  /// The best matches first. Abbreviations only match when nothing else does.
  static func matches<Item>(
    _ items: [Item], query: String, text: (Item) -> (label: String, keywords: [String])
  ) -> [Item] {
    let query = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    guard !query.isEmpty else { return items }
    let ranked = items.enumerated().compactMap { index, item -> (rank: Int, index: Int, item: Item)? in
      let (label, keywords) = text(item)
      return rank(label.lowercased(), keywords: keywords, query: query).map { ($0, index, item) }
    }
    if ranked.isEmpty { return items.filter { abbreviates(text($0).label.lowercased(), query: query) } }
    return ranked.sorted { ($0.rank, $0.index) < ($1.rank, $1.index) }.map(\.item)
  }

  /// Where the matched characters are. A label found only by its keywords has none.
  static func highlights(_ label: String, query: String) -> Set<Int> {
    let label = label.map { $0.lowercased() }
    let query = query.trimmingCharacters(in: .whitespacesAndNewlines).map { $0.lowercased() }
    func inWord(_ character: String) -> Bool { character.allSatisfy { $0.isLetter || $0.isNumber } }
    func startsWord(_ index: Int) -> Bool { index == 0 || !inWord(label[index - 1]) }
    func places(_ text: [String]) -> [Int] { label.indices.filter { label[$0...].starts(with: text) } }
    guard !query.isEmpty else { return [] }
    let found = places(query)
    if let start = found.first(where: startsWord) ?? found.first { return Set(start..<start + query.count) }
    var offsets: Set<Int> = []
    for word in query.split(whereSeparator: { !inWord($0) }) {
      if let start = places(Array(word)).first(where: startsWord) { offsets.formUnion(start..<start + word.count) }
    }
    if !offsets.isEmpty { return offsets }
    var remaining = query.filter(inWord)[...]
    for (offset, character) in label.enumerated() where remaining.first == character {
      offsets.insert(offset)
      remaining.removeFirst()
    }
    return remaining.isEmpty ? offsets : []
  }
}

extension Text {
  init(_ text: String, highlights: Set<Int>) {
    var result = AttributedString(text)
    var index = result.startIndex
    for offset in 0..<text.count {
      let end = result.characters.index(after: index)
      if highlights.contains(offset) {
        result[index..<end].foregroundColor = .accentColor
        result[index..<end].inlinePresentationIntent = .stronglyEmphasized
      }
      index = end
    }
    self.init(result)
  }
}

extension KeyboardShortcut {
  /// As menus show it, ex. ⇧⌘D
  var label: String {
    let symbols: [(EventModifiers, String)] = [(.control, "⌃"), (.option, "⌥"), (.shift, "⇧"), (.command, "⌘")]
    let name =
      switch key {
      case .leftArrow: "←"
      case .upArrow: "↑"
      case .return: "↩\u{FE0E}"
      default: String(key.character).uppercased()
      }
    return symbols.filter { modifiers.contains($0.0) }.map(\.1).joined() + name
  }
}

struct CommandPalette: View {
  /// Where the menu bar lists a command
  enum Group {
    case openLog, file, recent, palette, dashboard, page, settings, switchDashboard, widget, appearance

    fileprivate var kind: Kind {
      switch self {
      case .switchDashboard: .dashboard
      case .page, .settings: .page
      case .widget: .widget
      case .recent: .log
      case .openLog, .file, .palette, .dashboard, .appearance: .command
      }
    }
  }

  /// In the order the palette lists them
  fileprivate enum Kind: Int {
    case dashboard, page, widget, command, log

    var label: String {
      switch self {
      case .dashboard: "Dashboard"
      case .page: "Page"
      case .widget: "Widget"
      case .command: "Command"
      case .log: "Log"
      }
    }
  }

  struct Item: Identifiable {
    let group: Group
    let id = UUID()
    let title: String
    let icon: String
    var shortcut: KeyboardShortcut? = nil
    var keywords: [String] = []
    /// The current choice, or what the command acts on
    var detail: String? = nil
    var checked = false
    /// Choosing it lists these instead of running it
    var items: [Item] = []
    var run: () -> Void = {}

    fileprivate var label: String { title.hasSuffix("…") ? String(title.dropLast()) : title }
  }

  private struct Match: Identifiable {
    let item: Item
    var parent: String? = nil
    var id: UUID { item.id }
    var label: String { parent.map { "\($0) › \(item.label)" } ?? item.label }

    /// Include nested choices, so searching finds them without opening their item.
    static func all(_ items: [Item], parent: String? = nil) -> [Match] {
      items.flatMap { item in
        let match = Match(item: item, parent: parent)
        return [match] + all(item.items, parent: match.label)
      }
    }
  }

  let items: [Item]
  let recent: [Item]
  let widgetItems: () async -> [Item]
  @Binding var selection: Item?
  @State private var widget: [Item] = []
  @State private var pages: [Item] = []
  @Environment(\.dismiss) private var dismiss
  @State private var query = ""
  @FocusState private var focused: Bool

  private var matches: [Match] {
    let searching = !query.trimmingCharacters(in: .whitespaces).isEmpty
    let page = pages.last
    // Search finds recent logs under Open recent.
    let listed =
      page?.items
      ?? (items + widget + (searching ? [] : recent)).enumerated()
      .sorted { ($0.element.group.kind.rawValue, $0.offset) < ($1.element.group.kind.rawValue, $1.offset) }
      .map(\.element)
    guard searching else { return listed.map { Match(item: $0) } }
    return CommandSearch.matches(Match.all(listed), query: query) { ($0.label, $0.item.keywords) }
  }

  var body: some View {
    let matches = matches
    let page = pages.last
    NavigationStack {
      List(matches) { match in
        Button {
          choose(match.item)
        } label: {
          HStack {
            Label {
              Text(match.label, highlights: CommandSearch.highlights(match.label, query: query))
            } icon: {
              Image(systemName: match.item.icon)
            }
            Spacer()
            if let detail = match.item.detail { Text(detail).foregroundStyle(.secondary).lineLimit(1) }
            // Phones hide shortcuts, like the web's phone layout.
            if let shortcut = match.item.shortcut, UIDevice.current.userInterfaceIdiom == .pad {
              Text(shortcut.label).foregroundStyle(.secondary)
            }
            if match.item.checked { Image(systemName: "checkmark").accessibilityHidden(true) }
            if page == nil { Text(match.item.group.kind.label).foregroundStyle(.secondary) }
            if !match.item.items.isEmpty {
              Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(.tertiary)
                .accessibilityHidden(true)
            }
          }
        }
        .accessibilityAddTraits(match.item.checked ? .isSelected : [])
      }
      .overlay { if matches.isEmpty { ContentUnavailableView.search(text: query) } }
      .navigationTitle(page?.label ?? "Command palette")
      .navigationBarTitleDisplayMode(.inline)
      .searchable(
        text: $query, placement: .navigationBarDrawer(displayMode: .always),
        prompt: page.map { "\($0.label)…" } ?? "Search commands, dashboards, and logs"
      )
      .searchFocused($focused)
      .onAppear { focused = true }
      .task { widget = await widgetItems() }
      .onSubmit(of: .search) {
        let current = query.isEmpty ? matches.first { $0.item.checked } : nil
        if let first = current ?? matches.first { choose(first.item) }
      }
      .toolbar {
        ToolbarItem(placement: .cancellationAction) {
          Button(page == nil ? "Cancel" : "Back") {
            if page == nil {
              dismiss()
            } else {
              query = ""
              pages.removeLast()
            }
          }.keyboardShortcut(.cancelAction)
        }
      }
    }
  }

  private func choose(_ item: Item) {
    if item.items.isEmpty {
      selection = item
      dismiss()
    } else {
      query = ""
      pages.append(item)
    }
  }
}

extension Renderer {
  private struct WidgetCommand: Decodable {
    let id: String
    let label: String
    let detail: String?
    let checked: Bool
    let items: [WidgetCommand]?
  }

  /// The options and actions of a widget on screen, from the same list as the web's command palette.
  func widgetCommands(_ pane: String) async -> [CommandPalette.Item] {
    let result = try? await view.callAsyncJavaScript(
      "return window.studio.widgetCommands(pane)", arguments: ["pane": pane], in: nil, contentWorld: .page)
    guard let result, let data = try? JSONSerialization.data(withJSONObject: result),
      let commands = try? JSONDecoder().decode([WidgetCommand].self, from: data)
    else { return [] }
    return commands.map { item($0, pane: pane) }
  }

  private func item(_ command: WidgetCommand, pane: String) -> CommandPalette.Item {
    CommandPalette.Item(
      group: .widget, title: command.label, icon: "slider.horizontal.3", detail: command.detail,
      checked: command.checked, items: (command.items ?? []).map { item($0, pane: pane) }
    ) { [weak self] in
      Task { await self?.runWidgetCommand(command.id, pane: pane) }
    }
  }

  private func runWidgetCommand(_ id: String, pane: String) async {
    do {
      _ = try await view.callAsyncJavaScript(
        "window.studio.runWidgetCommand(pane, id)", arguments: ["pane": pane, "id": id], in: nil, contentWorld: .page)
    } catch {
      self.error = (error as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String ?? error.localizedDescription
    }
  }
}
