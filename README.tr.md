[English](README.md) | Türkçe | [简体中文](README.zh-CN.md)

# FastSpeedKit

Diğer platform sürümleri:
- **Android / JVM (Kotlin):** [`kotlin/`](kotlin/README.tr.md)
- **LG webOS TV & Samsung Tizen Web (JavaScript / TypeScript):** [`web/`](web/README.tr.md)
- **Samsung Tizen .NET / .NET (C#):** [`dotnet/`](dotnet/README.tr.md)
- **Rust:** [`rust/`](rust/README.tr.md)
- **Python:** [`python/`](python/README.tr.md)

**iOS**, **macOS** ve **tvOS** için Fast.com altyapısını kullanan, hafif ve Swift 6 eşzamanlılık uyumlu internet indirme hızı ölçüm kütüphanesi.

## Özellikler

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
