[English](README.md) | Türkçe | [简体中文](README.zh-CN.md)

# FastSpeedKit

[![CI](https://github.com/paollu/FastSpeedKit/actions/workflows/ci.yml/badge.svg)](https://github.com/paollu/FastSpeedKit/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Fast.com API** altyapısını kullanarak gerçek bant genişliğini ve indirme hızını (**Mbps**) ölçen, sıfır veya minimum bağımlılıklı internet hız testi kütüphanesi. **Swift**, **Kotlin**, **JavaScript / TypeScript**, **C# / .NET**, **Rust** ve **Python** desteği içerir.

## Diller ve Sürümler

| Dil | Platform / Çalışma Ortamı | Dizin |
| :--- | :--- | :--- |
| **Swift** | iOS 17+, macOS 14+, tvOS 17+ | Kök (`Package.swift`) |
| **Kotlin** | Android API 24+, JVM | [`kotlin/`](kotlin/README.tr.md) |
| **JavaScript / TypeScript** | Tarayıcılar, WebView, Node.js | [`web/`](web/README.tr.md) |
| **C# / .NET** | .NET Standard 2.0, .NET 8+ | [`dotnet/`](dotnet/README.tr.md) |
| **Rust** | Rust 1.70+ (`tokio`) | [`rust/`](rust/README.tr.md) |
| **Python** | Python 3.9+ (yalnızca stdlib) | [`python/`](python/README.tr.md) |

## Özellikler (Swift)

- **Çoklu Platform:** **iOS 17+**, **macOS 14+** ve **tvOS 17+** desteği
- **Gerçek Mbps Ölçümü:** Fast.com CDN hedeflerinden sınırlı bir süre boyunca eşzamanlı veri indirerek gerçek indirme hızını (Mbps) ölçer
- **Sıfır Bağımlılık:** Yalnızca Swift + `Foundation` (`ephemeral` `URLSession`, çerez ve disk önbelleği kullanmaz)
- **SwiftUI Uyumlu:** Önbellekli ölçüm (`measureIfStale`) ve düşük hız algılama (`isLowSpeed`) destekli `@MainActor @Observable` `FastSpeedMonitor` içerir

## Kurulum

### Swift Package Manager

`Package.swift` dosyanıza ekleyin:

```swift
dependencies: [
    .package(url: "https://github.com/paollu/FastSpeedKit.git", from: "1.0.0")
]
```

Veya Xcode'da **File → Add Package Dependencies…** menüsünden ekleyin:
`https://github.com/paollu/FastSpeedKit.git`

## Kullanım

### Tek Seferlik Ölçüm (`FastSpeedClient`)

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
            Button("Hızı Ölç") {
                Task { await monitor.measure() }
            }
            .disabled(monitor.measuring)
        }
    }
}
```

## Lisans

MIT Lisansı — ayrıntılar için [LICENSE](LICENSE) dosyasına bakın.
