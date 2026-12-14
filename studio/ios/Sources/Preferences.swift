import SwiftUI

/// The native app owns these defaults. Send the embed its options when opening a dashboard.
struct Preferences: DynamicProperty {
  @AppStorage("theme") var theme = "system"
  @AppStorage("visualizationPalette") var visualizationPalette = "default"
  @AppStorage("timelineAlerts") var timelineAlerts = true
  @AppStorage("timelineShifts") var timelineShifts = true
  @AppStorage("timelineCompress") var timelineCompress = true

  var colorScheme: ColorScheme? {
    switch theme {
    case "dark": .dark
    case "light": .light
    default: nil
    }
  }

  var options: [String: Any] {
    [
      "theme": theme, "themePreset": "neutral", "visualizationPalette": visualizationPalette,
      "timelineAlerts": timelineAlerts, "timelineShifts": timelineShifts, "timelineCompress": timelineCompress,
    ]
  }
}

struct PreferencesView: View {
  @Environment(Cloud.self) private var cloud
  private var preferences = Preferences()

  var body: some View {
    Form {
      Section {
        NavigationLink {
          CloudPage()
        } label: {
          LabeledContent {
            if let state = cloud.state, state.signedIn {
              Text(state.team ?? state.account ?? "Signed in").lineLimit(1)
            }
          } label: {
            Label("DogLog Cloud", systemImage: "icloud")
          }
        }
      }

      Section("Appearance") {
        Picker("Theme", selection: preferences.$theme) {
          Text("System").tag("system")
          Text("Light").tag("light")
          Text("Dark").tag("dark")
        }
        .pickerStyle(.segmented)
        Picker("Visualization colors", selection: preferences.$visualizationPalette) {
          Text("Default").tag("default")
          Text("Red–green (protan)").tag("protan")
          Text("Red–green (deutan)").tag("deutan")
          Text("Blue–yellow (tritan)").tag("tritan")
        }
        .pickerStyle(.navigationLink)
      }

      Section("Timeline") {
        Toggle("Show alerts", isOn: preferences.$timelineAlerts)
        Toggle("Show active hub shifts", isOn: preferences.$timelineShifts)
        Toggle("Skip idle time", isOn: preferences.$timelineCompress)
      }
    }
    .navigationTitle("Settings")
  }
}
