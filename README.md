English | [Türkçe](README.tr.md) | [简体中文](README.zh-CN.md)

# FastSpeedKit

[![CI](https://github.com/paollu/FastSpeedKit/actions/workflows/ci.yml/badge.svg)](https://github.com/paollu/FastSpeedKit/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Lightweight internet download speed test library powered by the **Fast.com API**, measuring real bandwidth and throughput in **Mbps** with zero or minimal dependencies across **Swift**, **Kotlin**, **JavaScript / TypeScript**, **C# / .NET**, **Rust**, and **Python**.

## Languages & Implementations

| Language | Platforms / Runtime | Directory |
| :--- | :--- | :--- |
| **Swift** | iOS 17+, macOS 14+, tvOS 17+ | Root (`Package.swift`) |
| **Kotlin** | Android API 24+, JVM | [`kotlin/`](kotlin/README.md) |
| **JavaScript / TypeScript** | Browsers, WebViews, Node.js | [`web/`](web/README.md) |
| **C# / .NET** | .NET Standard 2.0, .NET 8+ | [`dotnet/`](dotnet/README.md) |
| **Rust** | Rust 1.70+ (`tokio`) | [`rust/`](rust/README.md) |
| **Python** | Python 3.9+ (stdlib only) | [`python/`](python/README.md) |

## Features (Swift)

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
