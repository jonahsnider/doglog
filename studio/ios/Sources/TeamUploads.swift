import SwiftUI
import WebKit

struct UploadState: Decodable {
  let type: String
  let name: String?
  let waiting: Int?
  let uploaded: Int?
  let size: Int?

  var title: String {
    switch type {
    case "uploading": "Uploading " + (name ?? "log")
    case "paused": "Uploads are paused"
    case "denied": "Upload denied"
    case "offline": "Can’t reach the team’s storage"
    case "error": "Couldn’t upload"
    case "read-only": "Storage is read-only"
    default: "Up to date"
    }
  }
}

struct TeamUploads: View {
  @Environment(Cloud.self) private var cloud

  var body: some View {
    if let state = cloud.state, state.storageReady, let upload = state.upload, upload.type != "no-storage" {
      Section("Team uploads") {
        VStack(alignment: .leading) {
          Text(upload.title)
          if upload.type == "denied" {
            Text("Check write access to this folder.").font(.caption).foregroundStyle(.secondary)
          } else if let waiting = upload.waiting, waiting > 0 {
            Text(
              upload.type == "uploading"
                ? "\(waiting) more waiting" : waiting == 1 ? "1 file waiting" : "\(waiting) files waiting"
            ).font(.caption).foregroundStyle(.secondary)
          }
          if upload.type == "uploading" {
            if let size = upload.size, size > 0, let sent = upload.uploaded, sent > 0 {
              ProgressView(value: Double(sent), total: Double(size))
            } else {
              ProgressView()
            }
          }
        }
        if upload.type != "read-only" {
          let retry = ["error", "offline", "denied"].contains(upload.type)
          let paused = upload.type == "paused"
          Button(retry ? "Retry" : paused ? "Resume uploads" : "Pause uploads") {
            cloud.view.evaluateJavaScript("window.studioCloud.setUploads(\(retry || paused))", completionHandler: nil)
          }
        }
      }
    }
  }
}

struct UploadQueue: ViewModifier {
  let cloud: Cloud
  let downloads: RobotDownloads
  @Environment(\.scenePhase) private var phase

  func body(content: Content) -> some View {
    content
      .onChange(of: cloud.state?.stored, initial: true) { _, stored in downloads.uploaded = stored }
      .onChange(of: downloads.logs, initial: true) { _, _ in update() }
      .onChange(of: cloud.state?.storageReady) { _, _ in update() }
      .onChange(of: phase) { _, _ in update() }
  }

  private func update() {
    guard cloud.state != nil, let data = try? JSONEncoder().encode(downloads.logs),
      let logs = String(data: data, encoding: .utf8)
    else { return }
    cloud.view.callAsyncJavaScript(
      "window.studioCloud.syncLogs(JSON.parse(logs),active)", arguments: ["logs": logs, "active": phase == .active],
      in: nil, in: .page, completionHandler: nil)
  }
}
