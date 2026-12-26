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
  @Environment(\.colorSchemeContrast) var systemContrast
  @Environment(\.accessibilityReduceMotion) var systemReduceMotion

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
      "highContrast": systemContrast == .increased || highContrast,
      "reduceMotion": systemReduceMotion || reduceMotion,
      "mediaControls": mediaControls,
      "theme": theme, "visualizationPalette": visualizationPalette,
      "timelineAlerts": timelineAlerts, "timelineShifts": timelineShifts, "timelineCompress": timelineCompress,
    ]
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
  @AppStorage("downloadLogs") private var downloading = false
  @AppStorage("lastTarget") private var lastTarget = ""
  @Environment(Cloud.self) private var cloud
  @State private var draft: String?
  @State private var name: String?
  private enum Field { case target, name }
  @FocusState private var editing: Field?
  private var preferences = Preferences()

  var body: some View {
    let initial = lastTarget.isEmpty ? cloud.state?.teamNumber.map(String.init) ?? "" : lastTarget
    let target = draft ?? initial
    Form {
      Section {
        TextField(
          "Team number or IPv4 address", text: Binding(get: { target }, set: { draft = $0 == initial ? nil : $0 })
        )
        .keyboardType(.decimalPad)
        .focused($editing, equals: .target)
        .disabled(downloading)
        if target != lastTarget {
          Button("Save connection") {
            editing = nil
            lastTarget = target
            draft = nil
          }
          .disabled(downloading || (!target.isEmpty && RobotDownloads.address(target) == nil))
        }
      } header: {
        Text("Robot connection")
      } footer: {
        if let address = RobotDownloads.address(target) {
          Text("Connect uses \(address)")
        } else if !target.isEmpty {
          Text("Enter a team number or IPv4 address.")
        }
      }
      Section("Appearance") {
        Picker("Theme", selection: preferences.$theme) {
          Text("System").tag("system")
          Text("Light").tag("light")
          Text("Dark").tag("dark")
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
    .onChange(of: initial) { _, _ in draft = nil }
  }
}
