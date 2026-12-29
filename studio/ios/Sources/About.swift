import SwiftUI

/// Generated with the renderer, see `ios/about.ts`
struct About: Decodable {
  struct Thanks: Decodable {
    let name: String
    let reason: String
  }

  let description: String
  let copyright: String
  let commit: String?
  let thanks: [Thanks]

  static let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
  static let bundled: About? = {
    guard let url = Bundle.main.url(forResource: "about", withExtension: "json", subdirectory: "Renderer"),
      let data = try? Data(contentsOf: url)
    else { return nil }
    return try? JSONDecoder().decode(About.self, from: data)
  }()
}

struct AboutPage: View {
  var body: some View {
    List {
      Section {
        VStack(spacing: 8) {
          Image("AppIcon-60x60").resizable().frame(width: 72, height: 72)
            .clipShape(RoundedRectangle(cornerRadius: 16)).accessibilityHidden(true)
          Text("DogLog Studio").font(.title2.bold())
          if let about = About.bundled { Text(about.description).foregroundStyle(.secondary) }
          Text("v\(About.version)").foregroundStyle(.secondary)
        }
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity)
        .listRowBackground(Color.clear)
      }
      if let about = About.bundled {
        Section {
          ForEach(about.thanks, id: \.name) { person in
            VStack(alignment: .leading) {
              Text(person.name)
              Text(person.reason).font(.subheadline).foregroundStyle(.secondary)
            }
          }
        } header: {
          Text("Thanks to")
        } footer: {
          Text(about.copyright)
        }
      }
    }
    .textSelection(.enabled)
    .navigationTitle("About")
    .navigationBarTitleDisplayMode(.inline)
  }
}
