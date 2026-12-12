import Foundation
import Testing

@testable import Studio

@MainActor
struct NTTransportTests {
  private let protocols = ["v4.1.networktables.first.wpi.edu", "networktables.first.wpi.edu"]

  @Test func acceptsBothServersButRejectsUnrelatedRequests() {
    let robot = "ws://10.5.81.2:5810/nt/ntcore-ts-3"
    #expect(NTTransport.endpoint(robot, protocols: protocols) != nil)
    #expect(NTTransport.endpoint("ws://systemcore.local:6810/nt/ntcore-ts-42", protocols: protocols) != nil)
    #expect(NTTransport.endpoint(robot, protocols: ["other"]) == nil)
    for url in [
      "ws://localhost:80/nt/example",
      "https://localhost:5810/nt/example",
      "ws://localhost:5810/nt/../admin",
      "ws://localhost:6810/nt/%2e%2e%2fadmin",
      "ws://localhost:5810/nt/test?token=secret",
      "ws://user@localhost:5810/nt/test",
    ] {
      #expect(NTTransport.endpoint(url, protocols: protocols) == nil)
    }
  }

  @Test func preservesFrameTypesAcrossInterleavedSockets() throws {
    var batch = NTBatch()
    let bytes = Data(0...255)
    batch.append(2, "open", .string(protocols[0]))
    batch.append(1, "message", .string("[]"))
    batch.append(2, "message", .data(bytes))
    batch.append(1, "close", .string(""))
    #expect(batch.events.compactMap { $0["id"] as? Int } == [2, 1, 2, 1])
    #expect(batch.events.compactMap { $0["type"] as? String } == ["open", "message", "message", "close"])
    #expect(batch.events[0]["data"] as? String == protocols[0])
    #expect(batch.events[1]["data"] as? String == "[]")
    #expect(batch.events[1]["binary"] as? Bool == false)
    #expect(batch.events[2]["binary"] as? Bool == true)
    let encoded = try #require(batch.events[2]["data"] as? String)
    #expect(Data(base64Encoded: encoded) == bytes)
    #expect(!batch.full)
  }

  @Test func boundsBothLargeFramesAndRapidSmallUpdates() {
    var bytes = NTBatch()
    bytes.append(1, "message", .data(Data(count: 800 * 1024)))
    #expect(bytes.full)
    var frames = NTBatch()
    for _ in 0..<256 { frames.append(1, "message", .string("[]")) }
    #expect(frames.full)
  }
}
