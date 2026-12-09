import Foundation
import Observation

public struct FastSpeedResult: Equatable, Sendable {
    public let mbps: Double
    public let bytesTransferred: Int64
    public let elapsedSeconds: Double
    public let measuredAt: Date

    public init(mbps: Double, bytesTransferred: Int64, elapsedSeconds: Double, measuredAt: Date = .now) {
        self.mbps = mbps
        self.bytesTransferred = bytesTransferred
        self.elapsedSeconds = elapsedSeconds
        self.measuredAt = measuredAt
    }

    public static func calculateMbps(bytes: Int64, elapsedSeconds: Double) -> Double {
        guard bytes > 0, elapsedSeconds > 0.05 else { return 0 }
        return (Double(bytes) * 8.0) / elapsedSeconds / 1_000_000.0
    }

    public func formatted(locale: Locale = .current) -> String {
        if mbps < 1.0 {
            let kbit = max(1, Int((mbps * 1000.0).rounded()))
            return "\(kbit.formatted(.number.locale(locale))) Kbit"
        }
        if mbps >= 1000.0 {
            let gbit = mbps / 1000.0
            return "\(gbit.formatted(.number.locale(locale).precision(.fractionLength(0...1)))) Gbit"
        }
        if mbps < 10.0 {
            return "\(mbps.formatted(.number.locale(locale).precision(.fractionLength(0...1)))) Mbit"
        }
        return "\(Int(mbps.rounded()).formatted(.number.locale(locale))) Mbit"
    }
}

public enum FastSpeedError: Error, Equatable, Sendable {
    case invalidResponse
    case noTargets
    case failed
}

struct FastAPIResponse: Decodable, Sendable {
    struct Target: Decodable, Sendable {
        let url: URL
    }
    let targets: [Target]
}

public struct FastSpeedClient: Sendable {
    private static let defaultToken = "YXNkZmFzZGxmbnNkYWZoYXNkZmhrYWxm"
    private let token: String

    public init(token: String = "YXNkZmFzZGxmbnNkYWZoYXNkZmhrYWxm") {
        self.token = token
    }

    public func measure(
        duration: Duration = .seconds(3.5),
        maxTargets: Int = 3
    ) async throws -> FastSpeedResult {
        let targets = try await fetchTargets(count: maxTargets)
        guard !targets.isEmpty else { throw FastSpeedError.noTargets }

        let configuration = URLSessionConfiguration.ephemeral
        configuration.urlCache = nil
        configuration.httpCookieStorage = nil
        configuration.urlCredentialStorage = nil
        configuration.timeoutIntervalForRequest = 8
        let counter = ByteCounter()
        let delegate = SpeedTransferDelegate(counter: counter)
        let session = URLSession(configuration: configuration, delegate: delegate, delegateQueue: nil)
        defer { session.invalidateAndCancel() }

        let started = ContinuousClock.now
        let tasks = targets.prefix(maxTargets).map { session.dataTask(with: $0) }
        for task in tasks { task.resume() }

        do {
            try await Task.sleep(for: duration)
        } catch {
            for task in tasks { task.cancel() }
            throw error
        }

        for task in tasks { task.cancel() }
        let elapsed = started.duration(to: .now)
        let seconds = Double(elapsed.components.seconds) + Double(elapsed.components.attoseconds) / 1e18
        let bytes = counter.totalBytes
        guard bytes > 0 else { throw FastSpeedError.failed }
        let mbps = FastSpeedResult.calculateMbps(bytes: bytes, elapsedSeconds: seconds)
        return FastSpeedResult(mbps: mbps, bytesTransferred: bytes, elapsedSeconds: seconds)
    }

    private func fetchTargets(count: Int) async throws -> [URL] {
        var components = URLComponents(string: "https://api.fast.com/netflix/speedtest/v2")!
        components.queryItems = [
            URLQueryItem(name: "https", value: "true"),
            URLQueryItem(name: "token", value: token),
            URLQueryItem(name: "urlCount", value: String(max(1, min(5, count))))
        ]
        guard let url = components.url else { throw FastSpeedError.invalidResponse }
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 8
        let session = URLSession(configuration: configuration)
        defer { session.finishTasksAndInvalidate() }

        var request = URLRequest(url: url)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
            throw FastSpeedError.invalidResponse
        }
        let decoded = try JSONDecoder().decode(FastAPIResponse.self, from: data)
        return decoded.targets.map(\.url)
    }
}

private final class ByteCounter: @unchecked Sendable {
    private let lock = NSLock()
    private var bytes: Int64 = 0

    func add(_ count: Int64) {
        lock.withLock { bytes += count }
    }

    var totalBytes: Int64 {
        lock.withLock { bytes }
    }
}

private final class SpeedTransferDelegate: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    private let counter: ByteCounter

    init(counter: ByteCounter) {
        self.counter = counter
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        counter.add(Int64(data.count))
    }
}

@MainActor
@Observable
public final class FastSpeedMonitor {
    public static let shared = FastSpeedMonitor()

    public private(set) var lastResult: FastSpeedResult?
    public private(set) var measuring = false
    public private(set) var failed = false

    private let client = FastSpeedClient()
    @ObservationIgnored private var activeTask: Task<FastSpeedResult?, Never>?

    public init() {}

    public func isLowSpeed(thresholdMbps: Double = 8.0) -> Bool {
        guard let mbps = lastResult?.mbps else { return false }
        return mbps < thresholdMbps
    }

    @discardableResult
    public func measure(duration: Duration = .seconds(3.5)) async -> FastSpeedResult? {
        if let activeTask {
            return await activeTask.value
        }
        measuring = true
        failed = false
        let task = Task<FastSpeedResult?, Never> { [client] in
            do {
                let result = try await client.measure(duration: duration)
                return result
            } catch {
                return nil
            }
        }
        activeTask = task
        let result = await task.value
        activeTask = nil
        measuring = false
        if let result {
            lastResult = result
            failed = false
        } else {
            failed = true
        }
        return result
    }

    @discardableResult
    public func measureIfStale(maxAge: TimeInterval = 300, duration: Duration = .seconds(2.5)) async -> FastSpeedResult? {
        if let lastResult, Date.now.timeIntervalSince(lastResult.measuredAt) < maxAge {
            return lastResult
        }
        return await measure(duration: duration)
    }
}
