import Foundation
import Testing
@testable import FastSpeedKit

@Test func calculatesMbpsFromBytesAndDuration() {
    let mbps = FastSpeedResult.calculateMbps(bytes: 12_500_000, elapsedSeconds: 2.0)
    #expect(abs(mbps - 50.0) < 0.01)
    #expect(FastSpeedResult.calculateMbps(bytes: 0, elapsedSeconds: 2.0) == 0)
    #expect(FastSpeedResult.calculateMbps(bytes: 1000, elapsedSeconds: 0.01) == 0)
}

@Test func decodesFastAPIResponseTargets() throws {
    let json = """
    {
      "targets": [
        { "url": "https://ipv4-c001-ist001-ix.1.oca.nflxvideo.net/speedtest/range/0-2048" },
        { "url": "https://ipv4-c002-ist001-ix.1.oca.nflxvideo.net/speedtest/range/0-2048" }
      ]
    }
    """
    let decoded = try JSONDecoder().decode(FastAPIResponse.self, from: Data(json.utf8))
    #expect(decoded.targets.count == 2)
}
