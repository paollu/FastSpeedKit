use std::time::SystemTime;

#[derive(Debug, Clone, PartialEq)]
pub struct FastSpeedResult {
    pub mbps: f64,
    pub bytes_transferred: u64,
    pub elapsed_seconds: f64,
    pub measured_at: SystemTime,
}

impl FastSpeedResult {
    pub fn new(mbps: f64, bytes_transferred: u64, elapsed_seconds: f64) -> Self {
        Self::with_measured_at(mbps, bytes_transferred, elapsed_seconds, SystemTime::now())
    }

    pub fn with_measured_at(
        mbps: f64,
        bytes_transferred: u64,
        elapsed_seconds: f64,
        measured_at: SystemTime,
    ) -> Self {
        Self {
            mbps,
            bytes_transferred,
            elapsed_seconds,
            measured_at,
        }
    }

    pub fn calculate_mbps(bytes: u64, elapsed_seconds: f64) -> f64 {
        if bytes > 0 && elapsed_seconds > 0.05 {
            (bytes as f64 * 8.0) / elapsed_seconds / 1_000_000.0
        } else {
            0.0
        }
    }

    pub fn formatted(&self) -> String {
        self.formatted_for_locale("en-US")
    }

    pub fn formatted_for_locale(&self, locale: &str) -> String {
        let (thousands_sep, decimal_sep) = locale_separators(locale);

        if !self.mbps.is_finite() || self.mbps < 1.0 {
            let kbit = if self.mbps.is_finite() {
                (self.mbps * 1000.0).round().max(1.0) as u64
            } else {
                1
            };
            return format!("{} Kbit", format_grouped_int(kbit, thousands_sep));
        }

        if self.mbps >= 1000.0 {
            return format!(
                "{} Gbit",
                format_tenths(self.mbps / 1000.0, thousands_sep, decimal_sep)
            );
        }

        if self.mbps < 10.0 {
            return format!(
                "{} Mbit",
                format_tenths(self.mbps, thousands_sep, decimal_sep)
            );
        }

        let whole = self.mbps.round().max(0.0) as u64;
        format!("{} Mbit", format_grouped_int(whole, thousands_sep))
    }
}

fn locale_separators(locale: &str) -> (char, char) {
    let lang = locale
        .split(|c| c == '-' || c == '_')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();

    match lang.as_str() {
        "tr" | "de" | "fr" | "es" | "it" | "pt" | "nl" | "pl" | "ru" | "uk" | "cs" | "sk"
        | "hu" | "ro" | "bg" | "el" | "sv" | "da" | "nb" | "nn" | "no" | "fi" | "vi" | "id" => {
            ('.', ',')
        }
        _ => (',', '.'),
    }
}

fn format_tenths(value: f64, thousands_sep: char, decimal_sep: char) -> String {
    let tenths = (value.max(0.0) * 10.0).round() as u64;
    let integer_part = tenths / 10;
    let frac_part = tenths % 10;
    if frac_part == 0 {
        format_grouped_int(integer_part, thousands_sep)
    } else {
        format!(
            "{}{}{}",
            format_grouped_int(integer_part, thousands_sep),
            decimal_sep,
            frac_part
        )
    }
}

fn format_grouped_int(value: u64, thousands_sep: char) -> String {
    let digits = value.to_string();
    let len = digits.len();
    let mut out = String::with_capacity(len + len / 3);
    for (idx, ch) in digits.chars().enumerate() {
        if idx > 0 && (len - idx) % 3 == 0 {
            out.push(thousands_sep);
        }
        out.push(ch);
    }
    out
}
