import SwiftUI

/// Device preferences and the effective units from Studio travel together to the viewer.
struct Preferences: DynamicProperty {
  @AppStorage("theme") var theme = "system"
  @AppStorage("visualizationPalette") var visualizationPalette = "default"
  @AppStorage("timelineAlerts") var timelineAlerts = true
  @AppStorage("timelineShifts") var timelineShifts = true
  @AppStorage("timelineCompress") var timelineCompress = true

  @AppStorage("highContrast") var highContrast = false
  @AppStorage("reduceMotion") var reduceMotion = false
  @AppStorage("mediaControls") var mediaControls = false
  @AppStorage("reduceLiveBandwidth") var reduceLiveBandwidth = false
  @Environment(\.colorSchemeContrast) var systemContrast
  @Environment(\.accessibilityReduceMotion) var systemReduceMotion

  static let themes = [(id: "system", label: "System"), (id: "light", label: "Light"), (id: "dark", label: "Dark")]

  var colorScheme: ColorScheme? {
    switch theme {
    case "dark": .dark
    case "light": .light
    default: nil
    }
  }

  @MainActor func options(_ cloud: Cloud) -> [String: Any] {
    [
      "units": cloud.state?.units ?? [:],
      "crashIdentity": cloud.state?.crashIdentity.map {
        ["userId": $0.userId, "teamId": $0.teamId].compactMapValues { $0 }
      } as Any? ?? NSNull(),
      "cloudRobots": cloud.state?.cloudRobots as Any? ?? NSNull(),
      "highContrast": systemContrast == .increased || highContrast,
      "reduceMotion": systemReduceMotion || reduceMotion,
      "mediaControls": mediaControls, "reduceLiveBandwidth": reduceLiveBandwidth,
      "theme": theme, "themePreset": "neutral", "visualizationPalette": visualizationPalette,
      "timelineAlerts": timelineAlerts, "timelineShifts": timelineShifts, "timelineCompress": timelineCompress,
    ]
  }
}

/// What the user typed to connect to a robot. Blank follows the team's default number.
struct RobotTarget {
  /// What to save, so a team's default isn't copied into the setting
  let saved: String
  let host: String?
  private let team: Int?

  init(_ text: String, team: Int?) {
    saved = text.trimmingCharacters(in: .whitespacesAndNewlines)
    self.team = team.flatMap { RobotDownloads.address(String($0)) == nil ? nil : $0 }
    host = RobotDownloads.address(saved.isEmpty ? self.team.map(String.init) ?? "" : saved)
  }

  var valid: Bool { saved.isEmpty || host != nil }
  var placeholder: String { team.map(String.init) ?? "581 or 10.5.81.2" }
  var description: String {
    let clear = saved.isEmpty ? nil : team.map { "Clear to use team \($0)." }
    let status =
      host.map { "Connect uses \($0)" }
      ?? (saved.isEmpty ? "Team number or IP address of the robot" : "Enter a team number or an IP address")
    return clear.map { "\(status). \($0)" } ?? status
  }
}

struct TimelineOptions: View {
  private var preferences = Preferences()

  var body: some View {
    Toggle("Show alerts", isOn: preferences.$timelineAlerts)
    Toggle("Show active hub shifts", isOn: preferences.$timelineShifts)
    Toggle("Skip idle time", isOn: preferences.$timelineCompress)
  }
}

struct PreferencesView: View {
  @AppStorage("lastTarget") private var lastTarget = ""
  @Environment(Cloud.self) private var cloud
  @State private var draft: String?
  @State private var name: String?
  private enum Field { case target, name }
  @FocusState private var editing: Field?
  private var preferences = Preferences()

  var body: some View {
    let text = draft ?? lastTarget
    let target = RobotTarget(text, team: cloud.state?.teamNumber)
    Form {
      Section {
        TextField(
          "Team number or IPv4 address", text: Binding(get: { text }, set: { draft = $0 }),
          prompt: Text(target.placeholder)
        )
        .keyboardType(.decimalPad)
        .focused($editing, equals: .target)
        if target.saved != lastTarget {
          Button("Save connection") {
            editing = nil
            lastTarget = target.saved
            draft = nil
          }
          .disabled(!target.valid)
        }
      } header: {
        Text("Robot connection")
      } footer: {
        Text(target.description)
      }
      Section {
        Toggle("Reduce live bandwidth", isOn: preferences.$reduceLiveBandwidth)
      } footer: {
        Text("Update fields outside the current dashboard less often.")
      }
      if let projects = cloud.state?.robotProjects, !projects.isEmpty {
        Section("Robot projects") {
          ForEach(projects) { project in
            Label {
              VStack(alignment: .leading) {
                Text(project.name)
                Text(project.robots.joined(separator: ", ")).font(.subheadline).foregroundStyle(.secondary)
              }
            } icon: {
              Image(systemName: "icloud").accessibilityLabel("Cloud project")
            }
            .accessibilityElement(children: .combine)
          }
        }
      }
      Section("Appearance") {
        Picker("Theme", selection: preferences.$theme) {
          ForEach(Preferences.themes, id: \.id) { Text($0.label).tag($0.id) }
        }
        .pickerStyle(.segmented)
      }
      if let state = cloud.state {
        Section("Preferred units") {
          ForEach(state.unitChoices, id: \.key) { choice in
            Picker(
              choice.label,
              selection: Binding(
                get: { state.units[choice.key] ?? "auto" },
                set: { cloud.setUnit(choice.key, value: $0) }
              )
            ) {
              Text("Automatic (\(choice.automatic))").tag("auto")
              ForEach(choice.values, id: \.self) { unit in
                Text(unit == "logged" ? "As logged" : unit).tag(unit)
              }
            }
            .disabled(state.unitsReadOnly)
          }
        }
      }
      Section("Accessibility") {
        Toggle(
          "High contrast in widgets",
          isOn: preferences.systemContrast == .increased ? .constant(true) : preferences.$highContrast
        )
        .disabled(preferences.systemContrast == .increased)
        Picker("Visualization colors", selection: preferences.$visualizationPalette) {
          Text("Default").tag("default")
          Text("Red–green (protan)").tag("protan")
          Text("Red–green (deutan)").tag("deutan")
          Text("Blue–yellow (tritan)").tag("tritan")
        }
        .pickerStyle(.navigationLink)
        Toggle("Reduce motion", isOn: preferences.systemReduceMotion ? .constant(true) : preferences.$reduceMotion)
          .disabled(preferences.systemReduceMotion)
      }
      if let state = cloud.state, !state.signedIn {
        Section {
          TextField("Name", text: Binding(get: { name ?? state.sharingName }, set: { name = $0 }))
            .focused($editing, equals: .name)
          if let name, name != state.sharingName {
            Button("Save name") {
              editing = nil
              cloud.setSharingName(name)
            }
          }
        } header: {
          Text("Sharing")
        } footer: {
          Text("Shown to others in shared dashboards")
        }
      }
      Section("Timeline") {
        TimelineOptions()
        Toggle("Media controls", isOn: preferences.$mediaControls)
      }
      Section {
        NavigationLink("About DogLog Studio") { AboutPage() }
        Link("GitHub", destination: URL(string: "https://github.com/jonahsnider/doglog")!)
        Link("Made by Jonah Snider", destination: URL(string: "https://jonahsnider.com")!)
      } footer: {
        Text("DogLog Studio \(About.version)" + (About.bundled?.commit.map { " (\($0))" } ?? ""))
          .textSelection(.enabled)
      }
    }
    .navigationTitle("Settings")
    .scrollDismissesKeyboard(.immediately)
    .toolbar {
      ToolbarItem(placement: .keyboard) {
        Button("Done") { editing = nil }
      }
    }
    .onChange(of: cloud.state?.sharingName) { name = nil }
    .onChange(of: cloud.state?.signedIn) { name = nil }
    .onChange(of: lastTarget) { _, _ in draft = nil }
  }
}
