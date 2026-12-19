English | [Türkçe](README.tr.md) | [简体中文](README.zh-CN.md)

# FastSpeedKit

Other platform implementations:
- **Android / JVM (Kotlin):** [`kotlin/`](kotlin/README.md)
- **LG webOS TV & Samsung Tizen Web (JavaScript / TypeScript):** [`web/`](web/README.md)
- **Samsung Tizen .NET / .NET (C#):** [`dotnet/`](dotnet/README.md)
- **Rust:** [`rust/`](rust/README.md)
- **Python:** [`python/`](python/README.md)

Lightweight, Swift 6 concurrency-safe internet download speed measurement library for **iOS**, **macOS**, and **tvOS**, powered by the Fast.com endpoint.

## Features

- **Multi-platform:** Supports **iOS 17+**, **macOS 14+**, and **tvOS 17+**
- **Real Mbps measurement:** Downloads concurrently from Fast.com CDN targets over a bounded time window to measure actual throughput in Mbps
- **Zero dependencies:** Pure Swift + `Foundation` (`ephemeral` `URLSession`, no cookies or disk cache)
- **SwiftUI ready:** Includes `@MainActor @Observable` `FastSpeedMonitor` with stale-check throttling (`measureIfStale`) and low-speed detection (`isLowSpeed`)

## Installation

### Swift Package Manager

Add `FastSpeedKit` to your `Package.swift` dependencies:

```swift
dependencies: [
    .package(url: "https://github.com/paollu/FastSpeedKit.git", from: "1.0.0")
]
```

Or in Xcode: **File → Add Package Dependencies…** and enter:
`https://github.com/paollu/FastSpeedKit.git`

## Usage

### One-shot measurement (`FastSpeedClient`)

```swift
import FastSpeedKit

let result = try await FastSpeedClient().measure(duration: .seconds(3.5))
print(String(format: "%.1f Mbps", result.mbps))
```

### SwiftUI (`FastSpeedMonitor`)

```swift
import SwiftUI
import FastSpeedKit

struct SpeedView: View {
    @State private var monitor = FastSpeedMonitor.shared

    var body: some View {
        VStack(spacing: 12) {
            if let result = monitor.lastResult {
                Text(String(format: "%.1f Mbps", result.mbps))
                    .foregroundStyle(monitor.isLowSpeed(thresholdMbps: 8.0) ? .orange : .primary)
            }
            Button("Test Speed") {
                Task { await monitor.measure() }
            }
            .disabled(monitor.measuring)
        }
    }
}
```

## License

MIT License — see [LICENSE](LICENSE) for details.
