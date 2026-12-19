package com.github.paollu.fastspeedkit

import java.math.RoundingMode
import java.text.NumberFormat
import java.util.Locale
import kotlin.math.roundToLong

data class FastSpeedResult(
    val mbps: Double,
    val bytesTransferred: Long,
    val elapsedSeconds: Double,
    val measuredAtEpochMillis: Long = System.currentTimeMillis(),
) {
    fun formatted(locale: Locale = Locale.getDefault()): String {
        val format = NumberFormat.getNumberInstance(locale)
        format.roundingMode = RoundingMode.HALF_UP
        return when {
            mbps < 1.0 -> "${format.format((mbps * 1_000).roundToLong().coerceAtLeast(1))} Kbit"
            mbps >= 1_000.0 -> {
                format.maximumFractionDigits = 1
                "${format.format(mbps / 1_000)} Gbit"
            }
            mbps < 10.0 -> {
                format.maximumFractionDigits = 1
                "${format.format(mbps)} Mbit"
            }
            else -> "${format.format(mbps.roundToLong())} Mbit"
        }
    }

    companion object {
        fun calculateMbps(bytes: Long, elapsedSeconds: Double): Double =
            if (bytes > 0 && elapsedSeconds > 0.05) (bytes * 8.0) / elapsedSeconds / 1_000_000.0 else 0.0
    }
}

sealed class FastSpeedError(message: String) : Exception(message) {
    class InvalidResponse : FastSpeedError("FAST target discovery failed")
    class NoTargets : FastSpeedError("FAST did not return any usable download targets")
    class Failed : FastSpeedError("No download data was measured")
}
