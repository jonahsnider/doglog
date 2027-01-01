import Foundation
import Testing

@testable import Studio

@MainActor
final class EntryTreeTests {
  private let suite = "EntryTreeTests.\(UUID().uuidString)"

  deinit {
    UserDefaults.standard.removePersistentDomain(forName: suite)
  }

  private func tree(_ entries: [Entry], aliases: [String: String] = [:], fieldRoots: [String: String] = [:])
    -> EntryTree
  {
    EntryTree(
      entries, searchAliases: aliases,
      compatible: Dictionary(uniqueKeysWithValues: entries.map { ($0.name, [$0.widget]) }),
      fieldRoots: fieldRoots, limit: 30, defaultsStore: UserDefaults(suiteName: suite)!)
  }

  @Test func dotPrefixedEntriesAndGroupsStartHidden() {
    let names = ["/.metadata/.version", "/Alerts/.type", "/Alerts/errors"]
    let entries = names.map { Entry(name: $0, widget: "graph") }
    let browser = tree(entries)
    let sections = browser.matching("")
    #expect(sections.main.map(\.id) == ["/Alerts"])
    #expect(sections.main.first?.children.map(\.label) == ["errors"])
    #expect(sections.hidden.map(\.id) == ["/.metadata", "/Alerts"])
    #expect(sections.hidden.first?.children.map(\.label) == [".version"])
    #expect(browser.matching(".type").hidden.first?.children.map(\.id) == ["/Alerts/.type"])

    browser.move("/Alerts/.type", to: nil)
    browser.move("/.metadata", to: .pinned)
    let restored = tree(entries).matching("")
    #expect(restored.hidden.isEmpty)
    #expect(restored.main.first?.children.contains { $0.label == ".type" } == true)
    #expect(restored.pinned.map(\.id) == ["/.metadata"])
  }

  @Test func childPlacementOverridesParentAcrossLogs() {
    let angle = Entry(name: "/Robot/Arm/Angle", widget: "graph")
    let speed = Entry(name: "/Robot/Arm/Speed", widget: "graph")
    let battery = Entry(name: "/Robot/Battery", widget: "graph")
    let first = tree([angle, speed, battery])
    first.move("/Robot/Arm", to: .hidden)
    first.move(angle.name, to: .pinned)

    // An intermediate log lacks the entire Arm group. Changing its pins must preserve those paths.
    let other = tree([battery])
    #expect(other.matching("").hidden.isEmpty)
    #expect(other.matching("").pinned.isEmpty)
    other.move(battery.name, to: .pinned)

    let restored = tree([angle, speed, battery])
    let sections = restored.matching("")
    #expect(sections.main.isEmpty)
    #expect(sections.pinned.compactMap(\.entry) == [angle, battery])
    #expect(sections.hidden.map(\.id) == ["/Robot/Arm"])
    #expect(sections.hidden.first?.children.compactMap(\.entry) == [speed])

    restored.move(angle.name, to: nil)
    let inherited = tree([angle, speed]).matching("")
    #expect(inherited.pinned.isEmpty)
    #expect(inherited.main.isEmpty)
    #expect(inherited.hidden.first?.children.compactMap(\.entry) == [angle, speed])
  }

  @Test func movingAGroupAlsoMovesItsOwnValue() {
    let pose = Entry(name: "/Drive/Pose", widget: "field")
    let x = Entry(name: "/Drive/Pose/X", widget: "graph")
    let y = Entry(name: "/Drive/Pose/Y", widget: "graph")
    let source = tree([pose, x, y])
    source.move(pose.name, to: .pinned)
    source.move(x.name, to: .hidden)

    let all = source.matching("")
    #expect(all.main.isEmpty)
    #expect(all.pinned.first?.entry == pose)
    #expect(all.pinned.first?.count == 2)
    #expect(all.pinned.first?.children.compactMap(\.entry) == [y])
    #expect(all.hidden.first?.children.compactMap(\.entry) == [x])

    let graph = source.matching("", widget: "graph")
    #expect(graph.pinned.first?.entry == nil)
    #expect(graph.pinned.first?.children.compactMap(\.entry) == [y])
    #expect(graph.pinned.first?.count == 1)

    source.move(pose.name, to: nil)
    #expect(source.matching("").main.first?.entry == pose)
    #expect(source.matching("").hidden.first?.children.compactMap(\.entry) == [x])
  }

  @Test func searchKeepsPlacementsAndPrunesIncompatibleEntries() {
    let left = Entry(name: "/Elevator/Left/StatorCurrent", widget: "graph")
    let right = Entry(name: "/Elevator/Right/StatorCurrent", widget: "graph")
    let pose = Entry(name: "/Elevator/EstimatedPose", widget: "field")
    let source = tree([left, right, pose], aliases: [pose.name: "Pose2d"])
    source.move(left.name, to: .pinned)
    source.move("/Elevator/Right", to: .hidden)

    let currents = source.matching("elv_statcur", widget: "graph")
    #expect(currents.pinned.compactMap(\.entry) == [left])
    #expect(currents.hidden.first?.children.compactMap(\.entry) == [right])
    #expect(currents.main.isEmpty)
    #expect(source.matching("elv_statcur", widget: "field").isEmpty)
    #expect(source.matching("pose2d").main.first?.children.compactMap(\.entry) == [pose])
    #expect(source.matching("pose2d", widget: "graph").isEmpty)
  }

  @Test func searchMatchesDeviceAndSignalTogether() {
    let speed = Entry(name: "/Shooter/Left/Velocity", widget: "graph")
    let source = tree([speed], aliases: [speed.name: "TalonFX-11"])
    #expect(!source.matching("talonfx-11 velocity").isEmpty)
    #expect(source.matching("talonfx-12").isEmpty)
  }

  @Test func scatteredLettersOnlyMatchWithoutAWholeWord() {
    let pose = Entry(name: "/Localization/EstimatedPose", widget: "field")
    let pole = Entry(name: "/AutoAlign/PoleSelection", widget: "graph")
    let states = Entry(name: "/Swerve/ModuleStates", widget: "swerve")
    let snake = Entry(name: "/Swerve/module_states", widget: "swerve")
    let source = tree([pose, pole, states, snake])

    #expect(source.matching("pose").main.map(\.id) == ["/Localization"])
    // The compatible entries decide, so a hidden match doesn't leave the picker empty.
    #expect(source.matching("pose", widget: "graph").main.map(\.id) == ["/AutoAlign"])
    let other = Entry(name: "/Vision/EstPose", widget: "field")
    #expect(tree([pose, other]).matching("localization estpose").main.map(\.id) == ["/Localization"])
    #expect(source.matching("estpose").main.map(\.id) == ["/Localization"])
    #expect(source.matching("modulestates").main.first?.children.compactMap(\.entry) == [snake, states])
  }

  @Test func searchingAnArrayHidesElementsUntilTheirNamesMatch() {
    let states = Entry(name: "/Drive/ModuleStates", widget: "swerve")
    let module = Entry(name: states.name + "/1", widget: "table")
    let speed = Entry(name: module.name + "/speed", widget: "graph")
    let source = tree([states, module, speed], fieldRoots: [module.name: states.name, speed.name: states.name])

    let array = source.matching("modulestates").main.first
    #expect(array?.entry == states)
    #expect(array?.children.isEmpty == true)
    let element = source.matching("modulestates 1").main.first?.children.first
    #expect(element?.entry == module)
    #expect(element?.children.isEmpty == true)
    let field = source.matching("modulestates 1 speed").main.first?.children.first?.children.first
    #expect(field?.entry == speed)
    #expect(source.matching("").main.first?.count == 3)
  }

  @Test func fieldGroupsInFilteredSearchOpenOnlyForMatchesBelowThem() throws {
    let pose = Entry(name: "/Vision/botpose", widget: "table")
    let x = Entry(name: pose.name + "/0", widget: "graph")
    let z = Entry(name: pose.name + "/2", widget: "graph")
    let source = tree([pose, x, z], fieldRoots: [x.name: pose.name, z.name: pose.name])

    let group = try #require(source.matching("vision", widget: "graph").main.first)
    #expect(!source.expandsInSearch(group))
    #expect(group.children.compactMap(\.entry) == [x, z])

    let specific = try #require(source.matching("vision botpose 2", widget: "graph").main.first)
    #expect(source.expandsInSearch(specific))
    #expect(specific.children.compactMap(\.entry) == [z])
  }

  @Test func choicesRequireEveryBindingToBeCompatible() {
    let angle = Entry(name: "/Angle", widget: "graph")
    let state = Entry(name: "/State", widget: "graph")
    let source = EntryTree(
      [angle, state], searchAliases: [:],
      compatible: [
        angle.name: ["graph", "histogram", "table"],
        state.name: ["graph", "table", "console"],
      ], limit: 30, defaultsStore: UserDefaults(suiteName: suite)!)
    #expect(source.widgetChoices(for: [angle, state]) == ["graph", "table"])
    #expect(source.matching("", widget: "histogram").main.compactMap(\.entry) == [angle])
    #expect(source.widgetChoices(for: [angle, Entry(name: "/Missing", widget: "graph")]).isEmpty)
  }

  @Test func changingWidgetsDropsOnlyEntriesKnownNotToFit() {
    let speed = Entry(name: "/Speed", widget: "graph")
    let pose = Entry(name: "/Computed/Pose", widget: "field")
    #expect(
      tree([speed, pose]).retained([speed.name, pose.name, "/Missing"], widget: "graph") == [speed.name, "/Missing"])
  }
}
