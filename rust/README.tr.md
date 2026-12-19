[English](README.md) | Türkçe

# Rust için FastSpeedKit

`tokio` ve `reqwest` (`rustls-tls`, OpenSSL bağımlılığı olmadan) ile geliştirilmiş, Fast.com altyapısını kullanan hafif ve asenkron indirme hızı ölçüm kütüphanesi.

## Özellikler

- **Asenkron ve akış tabanlı:** Fast.com CDN hedeflerinden eşzamanlı veri indirir, her veri parçasını bayt sayımından hemen sonra belleği şişirmeden bırakır
- **Sınırlı ölçüm penceresi:** Sunucu takılsa bile süre dolduğunda aktif indirmeleri hemen sonlandırır
- **Yerel biçimlendirme:** `formatted()` ve `formatted_for_locale("tr-TR")` ile `Kbit`, `Mbit` veya `Gbit` çıktısı üretir
- **`FastSpeedMonitor`:** Eşzamanlı ölçümleri birleştirir, `subscribe()` ile `tokio::sync::watch` akışı sunar, `measure_if_stale()` ile önbellekli ölçüm ve `is_low_speed()` ile düşük hız kontrolü sağlar

## Kurulum

Yerel kullanım için `Cargo.toml` dosyanıza ekleyin:

```toml
[dependencies]
fastspeedkit = { path = "../FastSpeedKit/rust" }
```

## Derleme ve Test

Rust 1.70+ ile:

```sh
cargo test
```

Canlı Fast.com testi için:

```sh
FASTSPEEDKIT_LIVE=1 cargo test live_fast_endpoint -- --nocapture
```

## Kullanım

```rust
use std::time::Duration;
use fastspeedkit::{FastSpeedClient, FastSpeedMonitor};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let result = FastSpeedClient::new()
        .measure_with(Duration::from_millis(3500), 3)
        .await?;
    println!("{}", result.formatted_for_locale("tr-TR"));

    let monitor = FastSpeedMonitor::shared();
    let _ = monitor.measure_if_stale().await;
    println!("düşük hız: {}", monitor.is_low_speed(8.0));
    Ok(())
}
```

## Lisans

MIT Lisansı — ayrıntılar için [LICENSE](../LICENSE) dosyasına bakın.
