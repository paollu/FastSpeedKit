from __future__ import annotations

import math
from dataclasses import dataclass, field
from datetime import datetime, timezone

_COMMA_DECIMAL_LANGS = {
    "tr",
    "de",
    "fr",
    "es",
    "it",
    "pt",
    "nl",
    "pl",
    "ru",
    "uk",
    "cs",
    "sk",
    "hu",
    "ro",
    "bg",
    "el",
    "sv",
    "da",
    "nb",
    "nn",
    "no",
    "fi",
    "vi",
    "id",
}


def _round_half_up(value: float) -> int:
    return math.floor(value + 0.5)


def _locale_separators(locale: str) -> tuple[str, str]:
    lang = locale.replace("_", "-").split("-", 1)[0].lower()
    if lang in _COMMA_DECIMAL_LANGS:
        return (".", ",")
    return (",", ".")


def _format_grouped_int(value: int, thousands_sep: str) -> str:
    digits = str(max(0, value))
    if thousands_sep == ",":
        return f"{int(digits):,}"
    return f"{int(digits):,}".replace(",", thousands_sep)


def _format_tenths(value: float, thousands_sep: str, decimal_sep: str) -> str:
    tenths = _round_half_up(max(0.0, value) * 10.0)
    integer_part, frac_part = divmod(tenths, 10)
    if frac_part == 0:
        return _format_grouped_int(integer_part, thousands_sep)
    return f"{_format_grouped_int(integer_part, thousands_sep)}{decimal_sep}{frac_part}"


@dataclass(frozen=True)
class FastSpeedResult:
    mbps: float
    bytes_transferred: int
    elapsed_seconds: float
    measured_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))

    @property
    def measured_at_epoch_millis(self) -> int:
        return int(self.measured_at.timestamp() * 1000)

    @staticmethod
    def calculate_mbps(bytes_transferred: int, elapsed_seconds: float) -> float:
        if bytes_transferred > 0 and elapsed_seconds > 0.05:
            return (bytes_transferred * 8.0) / elapsed_seconds / 1_000_000.0
        return 0.0

    def formatted(self, locale: str = "en-US") -> str:
        thousands_sep, decimal_sep = _locale_separators(locale)
        if not math.isfinite(self.mbps) or self.mbps < 1.0:
            kbit = (
                max(1, _round_half_up(self.mbps * 1000.0))
                if math.isfinite(self.mbps)
                else 1
            )
            return f"{_format_grouped_int(kbit, thousands_sep)} Kbit"
        if self.mbps >= 1000.0:
            return (
                f"{_format_tenths(self.mbps / 1000.0, thousands_sep, decimal_sep)} Gbit"
            )
        if self.mbps < 10.0:
            return f"{_format_tenths(self.mbps, thousands_sep, decimal_sep)} Mbit"
        return f"{_format_grouped_int(_round_half_up(self.mbps), thousands_sep)} Mbit"
