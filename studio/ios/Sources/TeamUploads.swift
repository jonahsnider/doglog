import SwiftUI

struct UploadState: Decodable {
  let type: String
  let name: String?
  let uploaded: Int?
  let size: Int?

  var title: String { "Uploading " + (name ?? "log") }
}

extension Cloud {
  var canUpload: Bool {
    state?.storageReady == true && state?.upload?.type != "read-only"
  }

  func upload(_ urls: [URL]) {
    guard canUpload, !uploading, !urls.isEmpty else { return }
    uploading = true
    Task {
      defer { uploading = false }
      do {
        uploadMessage = try await storage.upload(urls, view: view)
      } catch {
        uploadMessage =
          (error as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String ?? error.localizedDescription
      }
    }
  }
}

struct TeamUploads: View {
  @Environment(Cloud.self) private var cloud
  @State private var choosing = false

  var body: some View {
    if cloud.canUpload {
      Section {
        Button("Upload to team", systemImage: "icloud.and.arrow.up") { choosing = true }
          .disabled(cloud.uploading)
        if cloud.uploading {
          if let state = cloud.state?.upload, let size = state.size, size > 0 {
            ProgressView(state.title, value: Double(state.uploaded ?? 0), total: Double(size))
          } else {
            ProgressView("Uploading…")
          }
        }
      }
      .fileImporter(isPresented: $choosing, allowedContentTypes: LogFile.types, allowsMultipleSelection: true) {
        result in
        do { cloud.upload(try result.get()) } catch { cloud.uploadMessage = error.localizedDescription }
      }
    }
  }
}
