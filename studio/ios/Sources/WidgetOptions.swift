import SwiftUI
import WebKit

/// The controls for a widget's options. `native-option-types.ts` describes them and decides what they do.
struct WidgetOptions: Decodable, Identifiable {
  struct Section: Decodable {
    let title: String?
    let controls: [Control]
  }

  struct Control: Decodable, Identifiable {
    enum Kind: String, Decodable { case choice, value, button, buttons }
    enum Keyboard: String, Decodable { case url, time }

    struct Choice: Decodable, Identifiable {
      let id: String
      let label: String
      let cloud: Bool?
    }

    struct Schema: Decodable {
      let type: String
      let minimum: Double?
      let maximum: Double?
    }

    struct Slider: Decodable { let unit: String }

    struct Action: Decodable {
      let label: String
      let description: String
    }

    let id: String
    let label: String
    let kind: Kind
    let readOnly: Bool?
    let value: Value?
    let choices: [Choice]?
    let segmented: Bool?
    let schema: Schema?
    let slider: Slider?
    let keyboard: Keyboard?
    let destructive: Bool?
    let disabled: Bool?
    let closes: Bool?
    let buttons: [Action]?

    /// The value as text, for one that can't be changed
    var summary: String {
      if let choices { return choices.first { .text($0.id) == value }?.label ?? value?.text ?? "" }
      return (value?.text ?? "") + (slider?.unit ?? "")
    }
  }

  enum Value: Decodable, Equatable {
    case bool(Bool)
    case number(Double)
    case text(String)

    init(from decoder: any Decoder) throws {
      let container = try decoder.singleValueContainer()
      if let value = try? container.decode(Bool.self) {
        self = .bool(value)
      } else if let value = try? container.decode(Double.self) {
        self = .number(value)
      } else {
        self = .text(try container.decode(String.self))
      }
    }

    var text: String {
      switch self {
      case .bool(let value): value ? "On" : "Off"
      case .number(let value): value.formatted(.number.grouping(.never).locale(Locale(identifier: "en_US_POSIX")))
      case .text(let value): value
      }
    }

    fileprivate var javaScript: Any {
      switch self {
      case .bool(let value): value
      case .number(let value): value
      case .text(let value): value
      }
    }
  }

  struct Anchor: Decodable {
    let x, y, width, height: CGFloat
    var rect: CGRect { CGRect(x: x, y: y, width: width, height: height) }
  }

  let pane: String
  /// Why the options can't be changed
  let note: String?
  /// The button in the web view that opened them
  let anchor: Anchor?
  let sections: [Section]
  var id: String { pane }
}

extension Renderer {
  /// Returns what's wrong with the value, if anything. A preview isn't saved.
  fileprivate func setOption(_ id: String, in pane: String, to value: WidgetOptions.Value, preview: Bool = false) async
    -> String?
  {
    do {
      return try await view.callAsyncJavaScript(
        "return window.studio.setWidgetOption(pane, id, value, preview)",
        arguments: ["pane": pane, "id": id, "value": value.javaScript, "preview": preview], in: nil,
        contentWorld: .page) as? String
    } catch {
      return (error as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String ?? error.localizedDescription
    }
  }
}

struct WidgetOptionsForm: View {
  let options: WidgetOptions
  let popover: Bool
  @Environment(Renderer.self) private var renderer
  @Environment(\.dismiss) private var dismiss
  @State private var height: CGFloat = 320
  /// Runs once the options are gone, since it can show something else over the widget
  @State private var last: WidgetOptions.Control?

  var body: some View {
    NavigationStack {
      Form {
        if let note = options.note { Text(note).foregroundStyle(.secondary) }
        ForEach(options.sections.indices, id: \.self) { index in
          let section = options.sections[index]
          SwiftUI.Section {
            ForEach(section.controls) { control in
              OptionRow(control: control) { value, preview in
                if control.closes == true {
                  last = control
                  dismiss()
                  return nil
                }
                return await renderer.setOption(control.id, in: options.pane, to: value, preview: preview)
              }
            }
          } header: {
            if let title = section.title { Text(title) }
          }
        }
      }
      // Popovers and half-height sheets are see-through, which is hard to read over a dark video or 3D view
      .background(Color(.systemGroupedBackground))
      .onScrollGeometryChange(for: CGFloat.self) {
        $0.contentSize.height + $0.contentInsets.top + $0.contentInsets.bottom
      } action: {
        height = $1
      }
      .navigationTitle("Widget options")
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        if !popover {
          ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
        }
      }
    }
    .frame(idealWidth: popover ? 380 : nil, idealHeight: popover ? height : nil)
    .presentationDetents([.medium, .large])
    .onDisappear {
      let last = last
      Task {
        if let last { _ = await renderer.setOption(last.id, in: options.pane, to: .bool(true)) }
        _ = try? await renderer.view.callAsyncJavaScript(
          "window.studio.closeWidgetOptions(pane)", arguments: ["pane": options.pane], in: nil, contentWorld: .page)
      }
    }
  }
}

private struct OptionRow: View {
  let control: WidgetOptions.Control
  let set: (_ value: WidgetOptions.Value, _ preview: Bool) async -> String?
  /// What the user picked, until the widget has it
  @State private var picked: WidgetOptions.Value?
  @State private var problem: String?
  @State private var sliding = false
  @State private var saving = 0

  private var value: WidgetOptions.Value? { picked ?? control.value }

  var body: some View {
    row
    if let problem { Text(problem).font(.footnote).foregroundStyle(.red) }
  }

  private func pick(_ value: WidgetOptions.Value, preview: Bool = false) {
    picked = value
    Task {
      saving += 1
      problem = await set(value, preview)
      saving -= 1
      // Earlier picks finish while later ones are on their way.
      if problem != nil || (saving == 0 && !sliding) { picked = nil }
    }
  }

  @ViewBuilder private var row: some View {
    if control.readOnly == true {
      LabeledContent(control.label, value: control.summary)
    } else {
      switch control.kind {
      case .choice: choice
      case .value:
        switch control.schema?.type {
        case "boolean":
          Toggle(control.label, isOn: Binding(get: { value == .bool(true) }, set: { pick(.bool($0)) }))
        case "integer", "number": number
        default: OptionField(control: control, problem: $problem) { await set(.text($0), false) }
        }
      case .button:
        Button(control.label, role: control.destructive == true ? .destructive : nil) { pick(.bool(true)) }
          .disabled(control.disabled == true)
      case .buttons:
        ViewThatFits(in: .horizontal) {
          HStack { actions }
          VStack { actions }
        }
      }
    }
  }

  private var actions: some View {
    ForEach(Array((control.buttons ?? []).enumerated()), id: \.offset) { index, action in
      Button {
        Task { problem = await set(.number(Double(index)), false) }
      } label: {
        Text(action.label).font(.footnote).lineLimit(1).fixedSize().frame(maxWidth: .infinity)
      }
      .buttonStyle(.bordered)
      .accessibilityLabel(action.description)
    }
  }

  @ViewBuilder private var choice: some View {
    let picker = Picker(
      control.label, selection: Binding(get: { value?.text ?? "" }, set: { pick(.text($0)) })
    ) {
      ForEach(control.choices ?? []) { choice in
        if choice.cloud == true {
          Label(choice.label, systemImage: "cloud")
        } else {
          Text(choice.label)
        }
      }
    }
    if control.segmented == true { picker.pickerStyle(.segmented) } else { picker }
  }

  @ViewBuilder private var number: some View {
    let current: Double = if case .number(let number) = value { number } else { 0 }
    let range = (control.schema?.minimum ?? -.infinity)...(control.schema?.maximum ?? .infinity)
    if let slider = control.slider {
      let text = WidgetOptions.Value.number(current).text + slider.unit
      VStack {
        LabeledContent(control.label, value: text).accessibilityHidden(true)
        Slider(
          value: Binding(get: { current }, set: { if $0 != current { pick(.number($0), preview: sliding) } }),
          in: range, step: 1
        ) {
          Text(control.label)
        } onEditingChanged: { editing in
          sliding = editing
          if !editing, let picked { pick(picked) }
        }
        .accessibilityValue(text)
      }
    } else {
      LabeledContent(control.label) {
        HStack {
          OptionField(control: control, problem: $problem) { text in
            guard let number = Double(text) else { return "Enter a number." }
            return await set(.number(number), false)
          }
          Stepper(control.label, value: Binding(get: { current }, set: { pick(.number($0)) }), in: range).labelsHidden()
        }
      }
    }
  }
}

/// Uses the text once the user is done typing it.
private struct OptionField: View {
  let control: WidgetOptions.Control
  @Binding var problem: String?
  let save: (String) async -> String?
  @State private var text = ""
  @FocusState private var focused: Bool

  private var saved: String { control.value?.text ?? "" }

  var body: some View {
    if control.keyboard == .time {
      LabeledContent(control.label) { field.multilineTextAlignment(.trailing).monospacedDigit() }
    } else if control.keyboard == .url {
      field
    } else {
      field.multilineTextAlignment(.trailing)
    }
  }

  private var field: some View {
    TextField(control.label, text: $text)
      .keyboardType(
        control.keyboard == .url
          ? .URL : control.schema?.type == "string" && control.keyboard == nil ? .default : .numbersAndPunctuation
      )
      .textInputAutocapitalization(.never)
      .autocorrectionDisabled()
      .submitLabel(.done)
      .focused($focused)
      .onChange(of: saved, initial: true) { text = saved }
      .onChange(of: text) { if focused { problem = nil } }
      .onChange(of: focused) { if !focused { submit() } }
      .onDisappear(perform: submit)
  }

  private func submit() {
    guard !text.trimmingCharacters(in: .whitespaces).isEmpty else {
      text = saved
      return
    }
    guard text != saved else { return }
    let submitted = text
    Task { problem = await save(submitted) }
  }
}
