use std::collections::HashSet;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;

use reqwest::header::{ACCEPT, CACHE_CONTROL};
use reqwest::StatusCode;
use serde_json::Value;
use tokio::task::JoinSet;
use tokio::time::{sleep, timeout, Instant};
use url::Url;

use crate::error::FastSpeedError;
use crate::result::FastSpeedResult;

pub const DEFAULT_TOKEN: &str = "YXNkZmFzZGxmbnNkYWZoYXNkZmhrYWxm";
const DEFAULT_ENDPOINT: &str = "https://api.fast.com/netflix/speedtest/v2";
const DISCOVERY_TIMEOUT: Duration = Duration::from_secs(8);
const MAX_DISCOVERY_BYTES: usize = 64 * 1024;
const DEFAULT_DURATION: Duration = Duration::from_millis(3500);
const DEFAULT_MAX_TARGETS: usize = 3;

#[derive(Clone, Debug)]
pub struct FastSpeedClient {
    token: String,
    endpoint: Url,
    http: reqwest::Client,
}

impl Default for FastSpeedClient {
    fn default() -> Self {
        Self::new()
    }
}

impl FastSpeedClient {
    pub fn new() -> Self {
        Self::with_token(DEFAULT_TOKEN)
    }

    pub fn with_token(token: impl Into<String>) -> Self {
        let endpoint = Url::parse(DEFAULT_ENDPOINT).expect("default endpoint must be a valid URL");
        let http = reqwest::Client::builder()
            .connect_timeout(DISCOVERY_TIMEOUT)
            .build()
            .expect("failed to build default reqwest client");
        Self::with_endpoint_and_client(token, endpoint, http)
    }

    pub(crate) fn with_endpoint_and_client(
        token: impl Into<String>,
        endpoint: Url,
        http: reqwest::Client,
    ) -> Self {
        Self {
            token: token.into(),
            endpoint,
            http,
        }
    }

    pub async fn measure(&self) -> Result<FastSpeedResult, FastSpeedError> {
        self.measure_with(DEFAULT_DURATION, DEFAULT_MAX_TARGETS)
            .await
    }

    pub async fn measure_with(
        &self,
        duration: Duration,
        max_targets: usize,
    ) -> Result<FastSpeedResult, FastSpeedError> {
        if duration < Duration::from_millis(1) || duration > Duration::from_secs(60) {
            return Err(FastSpeedError::InvalidDuration);
        }

        let count = max_targets.clamp(1, 5);
        let targets = self.fetch_targets(count).await?;
        if targets.is_empty() {
            return Err(FastSpeedError::NoTargets);
        }

        let bytes = Arc::new(AtomicU64::new(0));
        let started = Instant::now();
        let deadline = started + duration;
        let mut join_set = JoinSet::new();

        for target in targets {
            let client = self.http.clone();
            let counter = Arc::clone(&bytes);
            join_set.spawn(async move {
                download_target(client, target, deadline, counter).await;
            });
        }

        sleep(duration).await;
        // Abort immediately at the deadline so stalled sockets cannot delay completion.
        join_set.abort_all();
        drop(join_set);

        let elapsed = started.elapsed().as_secs_f64();
        let transferred = bytes.load(Ordering::Relaxed);
        if transferred == 0 {
            return Err(FastSpeedError::Failed);
        }

        let mbps = FastSpeedResult::calculate_mbps(transferred, elapsed);
        Ok(FastSpeedResult::new(mbps, transferred, elapsed))
    }

    async fn fetch_targets(&self, count: usize) -> Result<Vec<Url>, FastSpeedError> {
        let endpoint_is_https = self.endpoint.scheme().eq_ignore_ascii_case("https");
        let mut url = self.endpoint.clone();
        url.query_pairs_mut()
            .append_pair("https", if endpoint_is_https { "true" } else { "false" })
            .append_pair("token", &self.token)
            .append_pair("urlCount", &count.to_string());

        let body_bytes = timeout(DISCOVERY_TIMEOUT, async {
            let mut response = self
                .http
                .get(url)
                .header(ACCEPT, "application/json")
                .header(CACHE_CONTROL, "no-store")
                .send()
                .await
                .map_err(|_| FastSpeedError::InvalidResponse)?;

            if response.status() != StatusCode::OK {
                return Err(FastSpeedError::InvalidResponse);
            }

            let mut buf = Vec::new();
            while let Some(chunk) = response
                .chunk()
                .await
                .map_err(|_| FastSpeedError::InvalidResponse)?
            {
                if buf.len().saturating_add(chunk.len()) > MAX_DISCOVERY_BYTES {
                    return Err(FastSpeedError::InvalidResponse);
                }
                buf.extend_from_slice(&chunk);
            }

            Ok(buf)
        })
        .await
        .map_err(|_| FastSpeedError::InvalidResponse)??;

        let parsed: Value =
            serde_json::from_slice(&body_bytes).map_err(|_| FastSpeedError::InvalidResponse)?;
        let raw_targets = parsed
            .as_object()
            .and_then(|obj| obj.get("targets"))
            .and_then(Value::as_array)
            .ok_or(FastSpeedError::InvalidResponse)?;

        let mut unique = Vec::new();
        let mut seen = HashSet::new();

        for entry in raw_targets {
            if unique.len() >= count {
                break;
            }
            let Some(raw_url) = entry
                .as_object()
                .and_then(|obj| obj.get("url"))
                .and_then(Value::as_str)
            else {
                continue;
            };
            let Ok(target_url) = Url::parse(raw_url) else {
                continue;
            };
            let scheme = target_url.scheme();
            let is_http = scheme.eq_ignore_ascii_case("http");
            let is_https = scheme.eq_ignore_ascii_case("https");
            if !is_http && !is_https {
                continue;
            }
            if !target_url.username().is_empty() || target_url.password().is_some() {
                continue;
            }
            if endpoint_is_https && !is_https {
                continue;
            }
            if seen.insert(target_url.as_str().to_owned()) {
                unique.push(target_url);
            }
        }

        Ok(unique)
    }
}

async fn download_target(
    client: reqwest::Client,
    target: Url,
    deadline: Instant,
    bytes: Arc<AtomicU64>,
) {
    let mut response = match client
        .get(target)
        .header(CACHE_CONTROL, "no-store")
        .send()
        .await
    {
        Ok(resp) if resp.status().is_success() => resp,
        _ => return,
    };

    while Instant::now() < deadline {
        match response.chunk().await {
            Ok(Some(chunk)) => {
                if Instant::now() < deadline && !chunk.is_empty() {
                    bytes.fetch_add(chunk.len() as u64, Ordering::Relaxed);
                }
            }
            Ok(None) | Err(_) => break,
        }
    }
}
