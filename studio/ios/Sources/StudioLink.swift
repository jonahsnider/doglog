import Foundation
import Observation

enum StudioLink: Equatable {
  case cloud(URL)
  case dashboard(String)
  case team(String)
  case remote(URL)
  case unsupported

  init?(_ url: URL) {
    guard url.user == nil, url.password == nil, url.port == nil, let host = url.host else { return nil }
    var path = url.path(percentEncoded: true)
    switch url.scheme {
    case "doglog": path = "/" + host + path
    case "https" where host == "doglog.studio": break
    default: return nil
    }
    if let canonical = URL(string: "https://doglog.studio" + path), let id = DashboardRow.linkID(canonical) {
      self = .dashboard(id)
    } else if path.hasPrefix("/runs/") || path.hasPrefix("/logs/") && path != "/logs/" {
      self = .team(path)
    } else if path == "/cloud", url.scheme == "https" {
      self = .cloud(url)
    } else if path == "/open" {
      let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems
      guard let raw = items?.first(where: { $0.name == "url" })?.value,
        let target = Self.logURL(raw)
      else {
        self = .unsupported
        return
      }
      self = .remote(target)
    } else if path.hasPrefix("/import/") || path.hasPrefix("/shared/") {
      // Snapshot imports are disabled on all platforms.
      self = .unsupported
    } else {
      return nil
    }
  }

  static func logURL(_ raw: String) -> URL? {
    let value = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !value.hasPrefix("/"), !value.contains(where: \.isWhitespace) else { return nil }
    let explicit = value.contains("://")
    guard let url = URL(string: explicit ? value : "https://" + value),
      url.scheme == "https" || url.scheme == "http", let host = url.host, !host.isEmpty,
      explicit || host == "localhost" || host.contains("."),
      url.user == nil, url.password == nil
    else { return nil }
    return url
  }
}

extension LogFile {
  private static let remoteRoot = URL.temporaryDirectory.appending(component: "RemoteLogs", directoryHint: .isDirectory)

  static func temporaryFolder() -> URL {
    remoteRoot.appending(component: UUID().uuidString, directoryHint: .isDirectory)
  }

  static func isTemporary(_ file: URL) -> Bool {
    file.deletingLastPathComponent().deletingLastPathComponent().path == remoteRoot.path
  }

  static func download(_ url: URL) async throws -> URL {
    let session = URLSession(configuration: .ephemeral)
    defer { session.invalidateAndCancel() }
    let (temporary, response) = try await session.download(from: url)
    defer { try? FileManager.default.removeItem(at: temporary) }
    guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode),
      http.mimeType != "text/html", http.mimeType != "application/xhtml+xml"
    else { throw URLError(.badServerResponse) }
    let handle = try FileHandle(forReadingFrom: temporary)
    defer { try? handle.close() }
    let header = try handle.read(upToCount: 81) ?? Data()
    let ext: String
    if header.starts(with: "WPILOG".utf8) {
      ext = "wpilog"
    } else if header.starts(with: [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0]) {
      ext = "wpilogxz"
    } else if header.starts(with: [0x28, 0xb5, 0x2f, 0xfd]) {
      ext = "wpilog.zst"
    } else if isRevlog(header) {
      ext = "revlog"
    } else if header.count > 80 && (header[70...71].elementsEqual([19, 1]) || header[70...71].elementsEqual([21, 2])) {
      ext = "hoot"
    } else {
      throw URLError(.cannotDecodeContentData)
    }
    let name = downloadName(http.suggestedFilename ?? "log", ext: ext)
    let folder = temporaryFolder()
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    let file = folder.appending(component: name)
    try FileManager.default.moveItem(at: temporary, to: file)
    return file
  }

  static func downloadName(_ suggested: String, ext: String) -> String {
    let name = (suggested as NSString).lastPathComponent
    if ext == "wpilog.zst", !name.hasPrefix("."), compressedSuffix(name) != nil { return name }
    let stem = (name as NSString).deletingPathExtension
    return (stem.hasPrefix(".") || stem.isEmpty ? "log" : stem) + "." + ext
  }
}

private func isRevlog(_ bytes: Data) -> Bool {
  guard let flags = bytes.first, flags <= 15 else { return false }
  let size = 2 + Int(flags & 3)
  let payload = size + 1 + Int(flags >> 2)
  guard bytes.count >= payload else { return false }
  func read(_ field: Data) -> Int { field.reversed().reduce(0) { $0 * 256 + Int($1) } }
  let length = read(bytes[size..<payload])
  switch read(bytes[1..<size]) {
  case 1: return length % 10 == 0 && bytes.count >= payload + min(length, 10)
  case 2: return length % 16 == 0 && bytes.count >= payload + min(length, 10)
  case 3: return length >= 8 && bytes[payload...].starts(with: "REVLOG".utf8)
  default: return false
  }
}

struct RecentLog: Codable, Identifiable {
  let id: String
  let name: String
  let bookmark: Data

  init(_ file: URL) throws {
    id = file.standardizedFileURL.path
    name = file.lastPathComponent
    bookmark = try file.bookmarkData(options: .minimalBookmark, includingResourceValuesForKeys: nil, relativeTo: nil)
  }

  func resolve() throws -> URL {
    var stale = false
    return try URL(resolvingBookmarkData: bookmark, options: .withoutUI, relativeTo: nil, bookmarkDataIsStale: &stale)
  }
}

@MainActor @Observable
final class RecentLogs {
  private let defaults: UserDefaults
  private(set) var items: [RecentLog]

  init(defaults: UserDefaults = .standard) {
    self.defaults = defaults
    items = defaults.data(forKey: "recentLogs").flatMap { try? JSONDecoder().decode([RecentLog].self, from: $0) } ?? []
  }

  func remember(_ file: URL, replacing previous: String? = nil) {
    guard let item = try? RecentLog(file) else { return }
    items.removeAll { $0.id == item.id || $0.id == previous }
    items.insert(item, at: 0)
    items = Array(items.prefix(10))
    defaults.set(try? JSONEncoder().encode(items), forKey: "recentLogs")
  }
}

/// Keep Files access for the lifetime of the source, including sharing and manual uploads.
final class LocalLog: Sendable {
  let url: URL
  let size: Int
  private let scoped: Bool

  init(_ url: URL) throws {
    guard LogFile.supports(url) else { throw URLError(.badURL) }
    let access = url.startAccessingSecurityScopedResource()
    do {
      var result: Result<Int, Error>?
      var error: NSError?
      NSFileCoordinator().coordinate(readingItemAt: url, options: [], error: &error) { file in
        result = Result {
          let info = try file.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
          guard info.isRegularFile == true, let size = info.fileSize else { throw URLError(.badURL) }
          try FileHandle(forReadingFrom: file).close()
          return size
        }
      }
      guard let result else { throw error ?? CocoaError(.fileReadUnknown) }
      size = try result.get()
      scoped = access
      self.url = url
    } catch {
      if access { url.stopAccessingSecurityScopedResource() }
      throw error
    }
  }

  deinit {
    if scoped { url.stopAccessingSecurityScopedResource() }
  }
}
