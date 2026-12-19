use std::error::Error;
use std::fmt;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FastSpeedError {
    InvalidResponse,
    NoTargets,
    Failed,
    InvalidDuration,
}

impl fmt::Display for FastSpeedError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidResponse => f.write_str("FAST target discovery failed"),
            Self::NoTargets => f.write_str("FAST did not return any usable download targets"),
            Self::Failed => f.write_str("No download data was measured"),
            Self::InvalidDuration => f.write_str("duration must be between 1 ms and 60 seconds"),
        }
    }
}

impl Error for FastSpeedError {}
