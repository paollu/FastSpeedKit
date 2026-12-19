using System;
using System.Globalization;

namespace FastSpeedKit
{
    public sealed class FastSpeedResult : IEquatable<FastSpeedResult>
    {
        public double Mbps { get; }
        public long BytesTransferred { get; }
        public double ElapsedSeconds { get; }
        public DateTimeOffset MeasuredAt { get; }

        public FastSpeedResult(
            double mbps,
            long bytesTransferred,
            double elapsedSeconds,
            DateTimeOffset? measuredAt = null)
        {
            Mbps = mbps;
            BytesTransferred = bytesTransferred;
            ElapsedSeconds = elapsedSeconds;
            MeasuredAt = measuredAt ?? DateTimeOffset.UtcNow;
        }

        public static double CalculateMbps(long bytes, double elapsedSeconds)
        {
            if (bytes > 0 && elapsedSeconds > 0.05)
            {
                return (bytes * 8.0) / elapsedSeconds / 1_000_000.0;
            }
            return 0.0;
        }

        public string Formatted(CultureInfo? culture = null)
        {
            var resolvedCulture = culture ?? CultureInfo.CurrentCulture;
            if (double.IsNaN(Mbps) || double.IsInfinity(Mbps) || Mbps < 1.0)
            {
                var kbit = !double.IsNaN(Mbps) && !double.IsInfinity(Mbps)
                    ? Math.Max(1L, (long)Math.Round(Mbps * 1000.0, MidpointRounding.AwayFromZero))
                    : 1L;
                return kbit.ToString("#,##0", resolvedCulture) + " Kbit";
            }

            if (Mbps >= 1000.0)
            {
                var gbit = Math.Round(Mbps / 1000.0, 1, MidpointRounding.AwayFromZero);
                return gbit.ToString("#,##0.#", resolvedCulture) + " Gbit";
            }

            if (Mbps < 10.0)
            {
                var rounded = Math.Round(Mbps, 1, MidpointRounding.AwayFromZero);
                return rounded.ToString("#,##0.#", resolvedCulture) + " Mbit";
            }

            var whole = Math.Round(Mbps, 0, MidpointRounding.AwayFromZero);
            return whole.ToString("#,##0", resolvedCulture) + " Mbit";
        }

        public bool Equals(FastSpeedResult? other)
        {
            if (ReferenceEquals(null, other)) return false;
            if (ReferenceEquals(this, other)) return true;
            return Mbps.Equals(other.Mbps)
                && BytesTransferred == other.BytesTransferred
                && ElapsedSeconds.Equals(other.ElapsedSeconds)
                && MeasuredAt.Equals(other.MeasuredAt);
        }

        public override bool Equals(object? obj)
        {
            return obj is FastSpeedResult other && Equals(other);
        }

        public override int GetHashCode()
        {
            unchecked
            {
                var hash = 17;
                hash = (hash * 31) + Mbps.GetHashCode();
                hash = (hash * 31) + BytesTransferred.GetHashCode();
                hash = (hash * 31) + ElapsedSeconds.GetHashCode();
                hash = (hash * 31) + MeasuredAt.GetHashCode();
                return hash;
            }
        }

        public static bool operator ==(FastSpeedResult? left, FastSpeedResult? right)
        {
            return Equals(left, right);
        }

        public static bool operator !=(FastSpeedResult? left, FastSpeedResult? right)
        {
            return !Equals(left, right);
        }
    }
}
