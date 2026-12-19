use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime};

use tokio::sync::{oneshot, watch};
use tokio::task::JoinHandle;

use crate::client::FastSpeedClient;
use crate::result::FastSpeedResult;

pub const DEFAULT_LOW_SPEED_THRESHOLD_MBPS: f64 = 8.0;
const DEFAULT_MEASURE_DURATION: Duration = Duration::from_millis(3500);
const DEFAULT_STALE_MAX_AGE: Duration = Duration::from_secs(300);
const DEFAULT_STALE_DURATION: Duration = Duration::from_millis(2500);
const DEFAULT_MAX_TARGETS: usize = 3;

#[derive(Debug, Clone, PartialEq, Default)]
pub struct FastSpeedState {
    pub last_result: Option<FastSpeedResult>,
    pub measuring: bool,
    pub failed: bool,
}

struct ActiveRun {
    waiters: Vec<oneshot::Sender<Option<FastSpeedResult>>>,
    handle: JoinHandle<()>,
}

struct RunState {
    closed: bool,
    active: Option<ActiveRun>,
}

struct MonitorInner {
    client: FastSpeedClient,
    state_tx: watch::Sender<FastSpeedState>,
    run_state: Mutex<RunState>,
}

#[derive(Clone)]
pub struct FastSpeedMonitor {
    inner: Arc<MonitorInner>,
}

impl Default for FastSpeedMonitor {
    fn default() -> Self {
        Self::new()
    }
}

impl FastSpeedMonitor {
    pub fn shared() -> &'static FastSpeedMonitor {
        static SHARED: OnceLock<FastSpeedMonitor> = OnceLock::new();
        SHARED.get_or_init(FastSpeedMonitor::new)
    }

    pub fn new() -> Self {
        Self::with_client(FastSpeedClient::new())
    }

    pub fn with_client(client: FastSpeedClient) -> Self {
        let (state_tx, _) = watch::channel(FastSpeedState::default());
        Self {
            inner: Arc::new(MonitorInner {
                client,
                state_tx,
                run_state: Mutex::new(RunState {
                    closed: false,
                    active: None,
                }),
            }),
        }
    }

    pub fn state(&self) -> FastSpeedState {
        self.inner.state_tx.borrow().clone()
    }

    pub fn last_result(&self) -> Option<FastSpeedResult> {
        self.inner.state_tx.borrow().last_result.clone()
    }

    pub fn measuring(&self) -> bool {
        self.inner.state_tx.borrow().measuring
    }

    pub fn failed(&self) -> bool {
        self.inner.state_tx.borrow().failed
    }

    pub fn subscribe(&self) -> watch::Receiver<FastSpeedState> {
        self.inner.state_tx.subscribe()
    }

    pub fn is_low_speed(&self, threshold_mbps: f64) -> bool {
        self.last_result()
            .map(|result| result.mbps < threshold_mbps)
            .unwrap_or(false)
    }

    pub async fn measure(&self) -> Option<FastSpeedResult> {
        self.measure_for(DEFAULT_MEASURE_DURATION).await
    }

    pub async fn measure_for(&self, duration: Duration) -> Option<FastSpeedResult> {
        self.measure_or_reuse(duration, None).await
    }

    pub async fn measure_if_stale(&self) -> Option<FastSpeedResult> {
        self.measure_if_stale_with(DEFAULT_STALE_MAX_AGE, DEFAULT_STALE_DURATION)
            .await
    }

    pub async fn measure_if_stale_with(
        &self,
        max_age: Duration,
        duration: Duration,
    ) -> Option<FastSpeedResult> {
        self.measure_or_reuse(duration, Some(max_age)).await
    }

    pub fn close(&self) {
        let handle_to_abort = {
            let mut guard = self
                .inner
                .run_state
                .lock()
                .unwrap_or_else(|e| e.into_inner());
            if guard.closed {
                return;
            }
            guard.closed = true;
            guard.active.take().map(|active| {
                // Dropping waiters resolves all awaiting callers to None.
                drop(active.waiters);
                active.handle
            })
        };

        if let Some(handle) = handle_to_abort {
            handle.abort();
        }

        let current = self.inner.state_tx.borrow().clone();
        let _ = self.inner.state_tx.send(FastSpeedState {
            last_result: current.last_result,
            measuring: false,
            failed: current.failed,
        });
    }

    async fn measure_or_reuse(
        &self,
        duration: Duration,
        max_age: Option<Duration>,
    ) -> Option<FastSpeedResult> {
        let receiver = {
            let mut guard = self
                .inner
                .run_state
                .lock()
                .unwrap_or_else(|e| e.into_inner());
            if guard.closed {
                return None;
            }

            let previous = self.inner.state_tx.borrow().last_result.clone();
            if let (Some(max_age), Some(ref prev)) = (max_age, &previous) {
                if let Ok(age) = SystemTime::now().duration_since(prev.measured_at) {
                    if age < max_age {
                        return Some(prev.clone());
                    }
                }
            }

            let (tx, rx) = oneshot::channel();
            if let Some(ref mut active) = guard.active {
                active.waiters.push(tx);
                rx
            } else {
                let _ = self.inner.state_tx.send(FastSpeedState {
                    last_result: previous.clone(),
                    measuring: true,
                    failed: false,
                });

                let inner = Arc::clone(&self.inner);
                let handle = tokio::spawn(async move {
                    let measured = inner
                        .client
                        .measure_with(duration, DEFAULT_MAX_TARGETS)
                        .await;
                    let (result, failed) = match measured {
                        Ok(res) => (Some(res), false),
                        Err(_) => (None, true),
                    };

                    let waiters = {
                        let mut state_guard =
                            inner.run_state.lock().unwrap_or_else(|e| e.into_inner());
                        if state_guard.closed {
                            return;
                        }
                        let next_state = FastSpeedState {
                            last_result: result.clone().or(previous),
                            measuring: false,
                            failed,
                        };
                        let _ = inner.state_tx.send(next_state);
                        state_guard
                            .active
                            .take()
                            .map(|active| active.waiters)
                            .unwrap_or_default()
                    };

                    for waiter in waiters {
                        let _ = waiter.send(result.clone());
                    }
                });

                guard.active = Some(ActiveRun {
                    waiters: vec![tx],
                    handle,
                });
                rx
            }
        };

        receiver.await.ok().flatten()
    }
}
