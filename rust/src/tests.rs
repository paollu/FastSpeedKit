use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::task::JoinHandle;
use url::Url;

use crate::{FastSpeedClient, FastSpeedError, FastSpeedMonitor, FastSpeedResult};

async fn start_fixture<F, Fut>(handler: F) -> (String, JoinHandle<()>)
where
    F: Fn(String) -> Fut + Send + Sync + 'static,
    Fut: std::future::Future<Output = FixtureResponse> + Send + 'static,
{
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let handler = Arc::new(handler);

    let handle = tokio::spawn(async move {
        loop {
            let Ok((stream, _)) = listener.accept().await else {
                break;
            };
            let h = Arc::clone(&handler);
            tokio::spawn(async move {
                handle_connection(stream, h).await;
            });
        }
    });

    (format!("http://{}", addr), handle)
}

enum FixtureResponse {
    Complete {
        status: u16,
        reason: &'static str,
        content_type: &'static str,
        body: Vec<u8>,
    },
    Stalled {
        initial: Vec<u8>,
        delay: Duration,
        remainder: Vec<u8>,
    },
}

impl FixtureResponse {
    fn json(body: String) -> Self {
        Self::Complete {
            status: 200,
            reason: "OK",
            content_type: "application/json",
            body: body.into_bytes(),
        }
    }

    fn bytes(body: Vec<u8>) -> Self {
        Self::Complete {
            status: 200,
            reason: "OK",
            content_type: "application/octet-stream",
            body,
        }
    }

    fn status(status: u16, reason: &'static str) -> Self {
        Self::Complete {
            status,
            reason,
            content_type: "text/plain",
            body: Vec::new(),
        }
    }
}

async fn handle_connection<F, Fut>(mut stream: TcpStream, handler: Arc<F>)
where
    F: Fn(String) -> Fut + Send + Sync + 'static,
    Fut: std::future::Future<Output = FixtureResponse> + Send + 'static,
{
    let mut buf = vec![0u8; 4096];
    let n = match stream.read(&mut buf).await {
        Ok(n) if n > 0 => n,
        _ => return,
    };
    let req = String::from_utf8_lossy(&buf[..n]);
    let target = req
        .lines()
        .next()
        .and_then(|line| line.split_whitespace().nth(1))
        .unwrap_or("/")
        .to_owned();

    match handler(target).await {
        FixtureResponse::Complete {
            status,
            reason,
            content_type,
            body,
        } => {
            let header = format!(
                "HTTP/1.1 {status} {reason}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            let _ = stream.write_all(header.as_bytes()).await;
            let _ = stream.write_all(&body).await;
            let _ = stream.flush().await;
        }
        FixtureResponse::Stalled {
            initial,
            delay,
            remainder,
        } => {
            let total_len = initial.len() + remainder.len();
            let header = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Length: {total_len}\r\nConnection: close\r\n\r\n"
            );
            let _ = stream.write_all(header.as_bytes()).await;
            let _ = stream.write_all(&initial).await;
            let _ = stream.flush().await;
            tokio::time::sleep(delay).await;
            let _ = stream.write_all(&remainder).await;
            let _ = stream.flush().await;
        }
    }
}

fn test_client(discover_url: &str) -> FastSpeedClient {
    let endpoint = Url::parse(discover_url).unwrap();
    FastSpeedClient::with_endpoint_and_client("test", endpoint, reqwest::Client::new())
}

#[test]
fn result_arithmetic_and_formatting() {
    assert!((FastSpeedResult::calculate_mbps(1_000_000, 1.0) - 8.0).abs() < 0.001);
    assert_eq!(FastSpeedResult::calculate_mbps(100_000, 0.05), 0.0);
    assert_eq!(FastSpeedResult::calculate_mbps(0, 2.0), 0.0);
    assert_eq!(
        FastSpeedResult::new(0.5, 0, 1.0).formatted_for_locale("en-US"),
        "500 Kbit"
    );
    assert_eq!(
        FastSpeedResult::new(8.5, 0, 1.0).formatted_for_locale("de-DE"),
        "8,5 Mbit"
    );
    assert_eq!(
        FastSpeedResult::new(1500.0, 0, 1.0).formatted_for_locale("en-US"),
        "1.5 Gbit"
    );
    assert_eq!(
        FastSpeedResult::new(42.4, 0, 1.0).formatted_for_locale("tr-TR"),
        "42 Mbit"
    );
    assert_eq!(
        FastSpeedResult::new(1250.0, 0, 1.0).formatted_for_locale("tr-TR"),
        "1,3 Gbit"
    );
}

#[tokio::test]
async fn measures_multiple_targets() {
    let discovery_calls = Arc::new(AtomicUsize::new(0));
    let base_holder: Arc<std::sync::Mutex<String>> = Arc::new(std::sync::Mutex::new(String::new()));

    let dc = Arc::clone(&discovery_calls);
    let bh = Arc::clone(&base_holder);
    let (base, server) = start_fixture(move |target| {
        let dc = Arc::clone(&dc);
        let bh = Arc::clone(&bh);
        async move {
            if target.starts_with("/discover") {
                dc.fetch_add(1, Ordering::Relaxed);
                assert!(target.contains("urlCount=2"));
                let base_url = bh.lock().unwrap().clone();
                return FixtureResponse::json(format!(
                    r#"{{"targets":[{{"url":"{base_url}/stream1"}},{{"url":"{base_url}/stream2"}}]}}"#
                ));
            }
            FixtureResponse::bytes(vec![b'x'; 4096])
        }
    })
    .await;
    *base_holder.lock().unwrap() = base.clone();

    let client = test_client(&format!("{base}/discover"));
    let result = client
        .measure_with(Duration::from_millis(200), 2)
        .await
        .unwrap();
    assert_eq!(result.bytes_transferred, 8192);
    assert!(result.elapsed_seconds >= 0.18);
    assert_eq!(discovery_calls.load(Ordering::Relaxed), 1);

    server.abort();
}

#[tokio::test]
async fn monitor_coalesces_concurrent_measurements() {
    let requests = Arc::new(AtomicUsize::new(0));
    let base_holder: Arc<std::sync::Mutex<String>> = Arc::new(std::sync::Mutex::new(String::new()));

    let rc = Arc::clone(&requests);
    let bh = Arc::clone(&base_holder);
    let (base, server) = start_fixture(move |target| {
        let rc = Arc::clone(&rc);
        let bh = Arc::clone(&bh);
        async move {
            rc.fetch_add(1, Ordering::Relaxed);
            if target.starts_with("/discover") {
                let base_url = bh.lock().unwrap().clone();
                return FixtureResponse::json(format!(
                    r#"{{"targets":[{{"url":"{base_url}/stream"}}]}}"#
                ));
            }
            FixtureResponse::bytes(vec![b'a'; 4096])
        }
    })
    .await;
    *base_holder.lock().unwrap() = base.clone();

    let monitor = FastSpeedMonitor::with_client(test_client(&format!("{base}/discover")));
    let m1 = monitor.clone();
    let m2 = monitor.clone();
    let (r1, r2) = tokio::join!(
        m1.measure_for(Duration::from_millis(200)),
        m2.measure_for(Duration::from_millis(200))
    );

    assert_eq!(r1.as_ref().unwrap().bytes_transferred, 4096);
    assert_eq!(r1, r2);
    assert_eq!(monitor.measure_if_stale().await, r1);
    assert_eq!(requests.load(Ordering::Relaxed), 2);
    monitor.close();

    server.abort();
}

#[tokio::test]
async fn distinguishes_discovery_errors_and_empty_targets() {
    let mode = Arc::new(AtomicUsize::new(0));
    let mc = Arc::clone(&mode);
    let (base, server) = start_fixture(move |_target| {
        let mc = Arc::clone(&mc);
        async move {
            match mc.load(Ordering::Relaxed) {
                0 => FixtureResponse::status(503, "Service Unavailable"),
                1 => FixtureResponse::json(r#"{"targets":[]}"#.to_owned()),
                2 => FixtureResponse::json(format!(
                    r#"{{"targets":[],"pad":"{}"}}"#,
                    "a".repeat(70_000)
                )),
                _ => FixtureResponse::json(
                    r#"{"targets":[{"url":"ftp://invalid.example/file"},{"url":"https://user:pass@example.com/file"}]}"#
                        .to_owned(),
                ),
            }
        }
    })
    .await;

    let client = test_client(&format!("{base}/discover"));
    assert_eq!(
        client
            .measure_with(Duration::from_millis(100), 1)
            .await
            .unwrap_err(),
        FastSpeedError::InvalidResponse
    );

    mode.store(1, Ordering::Relaxed);
    assert_eq!(
        client
            .measure_with(Duration::from_millis(100), 1)
            .await
            .unwrap_err(),
        FastSpeedError::NoTargets
    );

    mode.store(2, Ordering::Relaxed);
    assert_eq!(
        client
            .measure_with(Duration::from_millis(100), 1)
            .await
            .unwrap_err(),
        FastSpeedError::InvalidResponse
    );

    mode.store(3, Ordering::Relaxed);
    assert_eq!(
        client
            .measure_with(Duration::from_millis(100), 1)
            .await
            .unwrap_err(),
        FastSpeedError::NoTargets
    );

    server.abort();
}

#[tokio::test]
async fn finishes_sampling_while_server_is_stalled() {
    let base_holder: Arc<std::sync::Mutex<String>> = Arc::new(std::sync::Mutex::new(String::new()));
    let bh = Arc::clone(&base_holder);
    let (base, server) = start_fixture(move |target| {
        let bh = Arc::clone(&bh);
        async move {
            if target.starts_with("/discover") {
                let base_url = bh.lock().unwrap().clone();
                return FixtureResponse::json(format!(
                    r#"{{"targets":[{{"url":"{base_url}/stream"}}]}}"#
                ));
            }
            FixtureResponse::Stalled {
                initial: vec![b'x'; 4096],
                delay: Duration::from_secs(3),
                remainder: vec![b'x'; 12_288],
            }
        }
    })
    .await;
    *base_holder.lock().unwrap() = base.clone();

    let client = test_client(&format!("{base}/discover"));
    let result = client
        .measure_with(Duration::from_millis(350), 1)
        .await
        .unwrap();
    assert_eq!(result.bytes_transferred, 4096);
    assert!(result.elapsed_seconds < 2.0);

    server.abort();
}

#[tokio::test]
async fn live_fast_endpoint() {
    if std::env::var("FASTSPEEDKIT_LIVE").as_deref() != Ok("1") {
        return;
    }
    let result = FastSpeedClient::new()
        .measure_with(Duration::from_millis(900), 1)
        .await
        .unwrap();
    assert!(result.bytes_transferred > 0);
    assert!(result.mbps > 0.0);
}
