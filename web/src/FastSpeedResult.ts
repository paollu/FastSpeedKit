export class FastSpeedResult {
  readonly mbps: number;
  readonly bytesTransferred: number;
  readonly elapsedSeconds: number;
  readonly measuredAt: Date;

  constructor(
    mbps: number,
    bytesTransferred: number,
    elapsedSeconds: number,
    measuredAt: Date = new Date()
  ) {
    this.mbps = mbps;
    this.bytesTransferred = bytesTransferred;
    this.elapsedSeconds = elapsedSeconds;
    this.measuredAt = measuredAt;
  }

  get measuredAtEpochMillis(): number {
    return this.measuredAt.getTime();
  }

  static calculateMbps(bytes: number, elapsedSeconds: number): number {
    if (bytes > 0 && elapsedSeconds > 0.05) {
      return (bytes * 8.0) / elapsedSeconds / 1_000_000.0;
    }
    return 0;
  }

  formatted(locale?: string | string[]): string {
    if (!Number.isFinite(this.mbps) || this.mbps < 1.0) {
      const kbit = Number.isFinite(this.mbps)
        ? Math.max(1, Math.round(this.mbps * 1000.0))
        : 1;
      return formatNumber(kbit, locale, 0) + " Kbit";
    }
    if (this.mbps >= 1000.0) {
      const gbit = Math.round((this.mbps / 1000.0) * 10) / 10;
      return formatNumber(gbit, locale, 1) + " Gbit";
    }
    if (this.mbps < 10.0) {
      const rounded = Math.round(this.mbps * 10) / 10;
      return formatNumber(rounded, locale, 1) + " Mbit";
    }
    return formatNumber(Math.round(this.mbps), locale, 0) + " Mbit";
  }
}

function formatNumber(
  value: number,
  locale: string | string[] | undefined,
  maxFractionDigits: number
): string {
  try {
    if (typeof Intl !== "undefined" && typeof Intl.NumberFormat === "function") {
      return new Intl.NumberFormat(locale, {
        minimumFractionDigits: 0,
        maximumFractionDigits: maxFractionDigits
      }).format(value);
    }
  } catch (_err) {
    // Fallback below for minimal Smart TV ICU builds.
  }
  if (maxFractionDigits <= 0) {
    return String(Math.round(value));
  }
  const fixed = value.toFixed(maxFractionDigits);
  return fixed.replace(/\.0+$/, "");
}
