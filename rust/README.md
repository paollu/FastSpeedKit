English | [Türkçe](README.tr.md)

# FastSpeedKit for Rust

Lightweight async download speed measurement library for Rust powered by the Fast.com endpoint, built with `tokio` and `reqwest` (`rustls-tls`, no OpenSSL dependency).

## Features

- **Async & streaming:** Downloads concurrently from Fast.com CDN targets and drops each chunk immediately after counting bytes
- **Bounded sampling:** Aborts active target tasks promptly when the sample window elapses, even if a server stalls
- **Localized formatting:** `formatted()` and `formatted_for_locale("tr-TR")` return `Kbit`, `Mbit`, or `Gbit`
- **Monitor included:** `FastSpeedMonitor` coalesces concurrent measurements, exposes a `tokio::sync::watch` stream via `subscribe()`, caches results with `measure_if_stale()`, and provides `is_low_speed()`

## Installation

Add `fastspeedkit` to your `Cargo.toml`:

```toml
[dependencies]
fastspeedkit = { git = "https://github.com/paollu/FastSpeedKit", package = "fastspeedkit" }
```

Or use a local path dependency pointing to `rust/`:

```toml
[dependencies]
fastspeedkit = { path = "../FastSpeedKit/rust" }
```

## Build & Test

Requires Rust 1.70+:

```sh
cargo test
```

To run the live Fast.com endpoint test:

```sh
FASTSPEEDKIT_LIVE=1 cargo test live_fast_endpoint -- --nocapture
```

## Usage

### One-shot measurement (`FastSpeedClient`)

```rust
use std::time::Duration;
use fastspeedkit::FastSpeedClient;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let client = FastSpeedClient::new();
    let result = client.measure_with(Duration::from_millis(3500), 3).await?;
    println!("{}", result.formatted());
    Ok(())
}
```

### Observable monitor (`FastSpeedMonitor`)

```rust
use fastspeedkit::{FastSpeedMonitor, DEFAULT_LOW_SPEED_THRESHOLD_MBPS};

#[tokio::main]
async fn main() {
    let monitor = FastSpeedMonitor::shared();
    let mut rx = monitor.subscribe();

    tokio::spawn(async move {
        while rx.changed().await.is_ok() {
            let state = rx.borrow();
            println!(
                "measuring={} failed={} speed={:?}",
                state.measuring,
                state.failed,
                state.last_result.as_ref().map(|r| r.formatted())
            );
        }
    });

    let _ = monitor.measure_if_stale().await;
    println!("low speed: {}", monitor.is_low_speed(DEFAULT_LOW_SPEED_THRESHOLD_MBPS));
}
```

Call `monitor.close()` when disposing of a monitor you created directly.

## License

MIT License — see [LICENSE](../LICENSE).
