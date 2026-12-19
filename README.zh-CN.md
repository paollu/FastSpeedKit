[English](README.md) | [Türkçe](README.tr.md) | 简体中文

# FastSpeedKit

[![CI](https://github.com/paollu/FastSpeedKit/actions/workflows/ci.yml/badge.svg)](https://github.com/paollu/FastSpeedKit/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

基于 **Fast.com API** 的轻量级网络下载测速库，可真实测量带宽与吞吐量（**Mbps**），提供零依赖或极简依赖的 **Swift**、**Kotlin**、**JavaScript / TypeScript**、**C# / .NET**、**Rust** 与 **Python** 实现。

## 支持语言与实现

| 语言 | 平台 / 运行环境 | 目录 |
| :--- | :--- | :--- |
| **Swift** | iOS 17+, macOS 14+, tvOS 17+ | 根目录（`Package.swift`） |
| **Kotlin** | Android API 24+, JVM | [`kotlin/`](kotlin/README.md) |
| **JavaScript / TypeScript** | 浏览器, WebView, Node.js | [`web/`](web/README.md) |
| **C# / .NET** | .NET Standard 2.0, .NET 8+ | [`dotnet/`](dotnet/README.md) |
| **Rust** | Rust 1.70+（`tokio`） | [`rust/`](rust/README.md) |
| **Python** | Python 3.9+（仅标准库） | [`python/`](python/README.md) |

## 特性（Swift）

- **多平台支持：** 支持 **iOS 17+**、**macOS 14+** 和 **tvOS 17+**
- **真实 Mbps 测速：** 在限定时间窗口内从 Fast.com CDN 节点并发下载，计算真实下载吞吐量（Mbps）
- **零第三方依赖：** 纯 Swift + `Foundation`（使用 `ephemeral` `URLSession`，不保存 Cookie 或磁盘缓存）
- **SwiftUI 就绪：** 提供 `@MainActor @Observable` 的 `FastSpeedMonitor`，支持防抖测速（`measureIfStale`）与低速检测（`isLowSpeed`）

## 安装

### Swift Package Manager

在 `Package.swift` 中添加依赖：

```swift
dependencies: [
    .package(url: "https://github.com/paollu/FastSpeedKit.git", from: "1.0.0")
]
```

或在 Xcode 中选择 **File → Add Package Dependencies…** 并输入：
`https://github.com/paollu/FastSpeedKit.git`

## 使用方法

### 单次测速（`FastSpeedClient`）

```swift
import FastSpeedKit

let result = try await FastSpeedClient().measure(duration: .seconds(3.5))
print(String(format: "%.1f Mbps", result.mbps))
```

### SwiftUI（`FastSpeedMonitor`）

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
            Button("开始测速") {
                Task { await monitor.measure() }
            }
            .disabled(monitor.measuring)
        }
    }
}
```

## 许可证

MIT 许可证 — 详情请参阅 [LICENSE](LICENSE)。
