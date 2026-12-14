import SwiftUI
import Tauri

struct SettingsArgs: Decodable {
  let page: SettingsPage?
}

struct SettingsPage: Decodable {
  struct Values: Decodable {
    let robotTarget, name, theme: String
    let reduceLiveBandwidth, highContrast, reduceMotion, mediaControls, naturalScrolling: Bool
  }
  let values: Values
  let targetPlaceholder, targetDescription, version, appearance: String
  let invalidTarget, showScrolling: Bool
  let namePlaceholder: String?
}

/// Studio owns the preferences. Only the in-progress text edits need local state for the keyboard.
struct SettingsView: View {
  let page: SettingsPage
  let send: (JSObject) -> Void

  private func destination(_ title: String, _ symbol: String, _ color: Color, _ id: String, detail: String? = nil)
    -> some View
  {
    Button {
      send(["open": id])
    } label: {
      HStack {
        Image(systemName: symbol)
          .font(.system(size: 15, weight: .medium))
          .foregroundStyle(.white)
          .frame(width: 29, height: 29)
          .background(color, in: RoundedRectangle(cornerRadius: 7))
          .accessibilityHidden(true)
        VStack(alignment: .leading) {
          Text(title)
          if let detail {
            Text(detail).font(.subheadline).foregroundStyle(.secondary)
          }
        }
        Spacer()
        Image(systemName: "chevron.right").font(.footnote.bold()).foregroundStyle(.tertiary)
          .accessibilityHidden(true)
      }
      .contentShape(Rectangle())
    }.buttonStyle(.plain)
  }

  private func toggle(_ title: String, _ key: String, _ value: Bool) -> some View {
    Toggle(title, isOn: Binding(get: { value }, set: { send(["changes": [key: $0]]) }))
  }

  var body: some View {
    let values = page.values
    NavigationStack {
      Form {
        Section {
          destination("Cloud", "cloud.fill", .blue, "cloud", detail: "Account, team, and shared storage")
        }
        Section {
          SettingsTextField(title: "Robot connection", placeholder: page.targetPlaceholder, value: values.robotTarget) {
            send(["changes": ["robotTarget": $0]])
          }.keyboardType(.numbersAndPunctuation).textInputAutocapitalization(.never)
        } header: {
          Text("Robot")
        } footer: {
          Text(page.targetDescription).foregroundStyle(page.invalidTarget ? Color.red : .secondary)
        }
        Section {
          toggle("Reduce live bandwidth", "reduceLiveBandwidth", values.reduceLiveBandwidth)
        } footer: {
          Text("Update fields less often when they aren’t on the current dashboard.")
        }
        Section {
          destination("Robot projects", "cube.fill", .orange, "projects")
          destination("Simulator", "gamecontroller.fill", .indigo, "simulator")
          destination("AI agents", "sparkles", .teal, "agents")
        }
        Section {
          destination("Appearance", "paintpalette.fill", .purple, "appearance", detail: page.appearance)
          destination("Preferred units", "ruler.fill", .blue, "units")
          toggle("High contrast", "highContrast", values.highContrast)
          toggle("Reduce motion", "reduceMotion", values.reduceMotion)
        } footer: {
          Text("High contrast and reduced motion stay on when enabled in system settings.")
        }
        if let placeholder = page.namePlaceholder {
          Section {
            SettingsTextField(title: "Name", placeholder: placeholder, value: values.name) {
              send(["changes": ["name": $0]])
            }.textContentType(.name)
          } header: {
            Text("Sharing")
          } footer: {
            Text("Shown to others in shared dashboards.")
          }
        }
        Section {
          toggle("Media controls", "mediaControls", values.mediaControls)
          if page.showScrolling {
            toggle("Natural scrolling", "naturalScrolling", values.naturalScrolling)
          }
        } footer: {
          Text("Use system media controls to play, pause, and seek logs.")
        }
        Section {
          destination("About DogLog Studio", "info.circle.fill", .gray, "about")
          Link("GitHub", destination: URL(string: "https://github.com/jonahsnider/doglog")!)
          Link("By Jonah Snider", destination: URL(string: "https://jonahsnider.com")!)
        } footer: {
          Text(page.version).textSelection(.enabled)
        }
      }
      .scrollDismissesKeyboard(.interactively)
      .navigationTitle("Settings")
    }
    .preferredColorScheme(values.theme == "system" ? nil : values.theme == "dark" ? .dark : .light)
  }
}

private struct SettingsTextField: View {
  let title, placeholder, value: String
  let change: (String) -> Void
  @State private var draft: String?
  @FocusState private var focused: Bool

  var body: some View {
    LabeledContent(title) {
      TextField(
        title,
        text: Binding(
          get: { draft ?? value },
          set: {
            draft = $0
            change($0)
          }), prompt: Text(placeholder)
      )
      .focused($focused)
      .multilineTextAlignment(.trailing)
      .autocorrectionDisabled()
      .onChange(of: focused) { if !focused { draft = nil } }
    }
  }
}
