import Foundation

enum StudioLink: Equatable {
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
    } else if isRevlog(header) {
      ext = "revlog"
    } else if header.count > 80 && (header[70...71].elementsEqual([19, 1]) || header[70...71].elementsEqual([21, 2])) {
      ext = "hoot"
    } else {
      throw URLError(.cannotDecodeContentData)
    }
    let name = ((http.suggestedFilename ?? "log") as NSString).lastPathComponent as NSString
    let stem = name.deletingPathExtension
    let folder = URL.temporaryDirectory.appending(component: UUID().uuidString)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    defer { try? FileManager.default.removeItem(at: folder) }
    let file = folder.appending(component: (stem.hasPrefix(".") || stem.isEmpty ? "log" : stem) + "." + ext)
    try FileManager.default.moveItem(at: temporary, to: file)
    return try importCopy(of: file)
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
