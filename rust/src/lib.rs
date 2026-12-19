mod client;
mod error;
mod monitor;
mod result;

#[cfg(test)]
mod tests;

pub use crate::client::{FastSpeedClient, DEFAULT_TOKEN};
pub use crate::error::FastSpeedError;
pub use crate::monitor::{FastSpeedMonitor, FastSpeedState, DEFAULT_LOW_SPEED_THRESHOLD_MBPS};
pub use crate::result::FastSpeedResult;
