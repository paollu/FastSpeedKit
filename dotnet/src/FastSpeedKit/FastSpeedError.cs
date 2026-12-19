using System;

namespace FastSpeedKit
{
    public enum FastSpeedErrorCode
    {
        InvalidResponse,
        NoTargets,
        Failed
    }

    public sealed class FastSpeedError : Exception
    {
        public FastSpeedErrorCode Code { get; }

        public FastSpeedError(FastSpeedErrorCode code, string message)
            : base(message)
        {
            Code = code;
        }

        public static FastSpeedError InvalidResponse(string? message = null)
        {
            return new FastSpeedError(
                FastSpeedErrorCode.InvalidResponse,
                message ?? "FAST target discovery failed");
        }

        public static FastSpeedError NoTargets(string? message = null)
        {
            return new FastSpeedError(
                FastSpeedErrorCode.NoTargets,
                message ?? "FAST did not return any usable download targets");
        }

        public static FastSpeedError Failed(string? message = null)
        {
            return new FastSpeedError(
                FastSpeedErrorCode.Failed,
                message ?? "No download data was measured");
        }
    }
}
