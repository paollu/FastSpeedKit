package com.github.paollu.fastspeedkit

import java.io.Closeable
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlin.time.Duration.Companion.minutes
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

data class FastSpeedState(
    val lastResult: FastSpeedResult? = null,
    val measuring: Boolean = false,
    val failed: Boolean = false,
)

class FastSpeedMonitor(private val client: FastSpeedClient = FastSpeedClient()) : Closeable {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val lock = Mutex()
    private val mutableState = MutableStateFlow(FastSpeedState())
    val state = mutableState.asStateFlow()
    private var running: Deferred<FastSpeedResult?>? = null

    fun isLowSpeed(thresholdMbps: Double = 8.0): Boolean =
        state.value.lastResult?.mbps?.let { it < thresholdMbps } ?: false

    suspend fun measure(duration: Duration = 3500.milliseconds): FastSpeedResult? =
        measureOrReuse(duration, null)

    suspend fun measureIfStale(
        maxAge: Duration = 5.minutes,
        duration: Duration = 2500.milliseconds,
    ): FastSpeedResult? = measureOrReuse(duration, maxAge)

    private suspend fun measureOrReuse(duration: Duration, maxAge: Duration?): FastSpeedResult? {
        val task = lock.withLock {
            check(scope.isActive) { "FastSpeedMonitor has been closed" }
            val previous = mutableState.value.lastResult
            if (maxAge != null && previous != null) {
                val age = System.currentTimeMillis() - previous.measuredAtEpochMillis
                if (age >= 0 && age < maxAge.inWholeMilliseconds) return previous
            }
            running ?: scope.async(start = CoroutineStart.LAZY) {
                var result: FastSpeedResult? = null
                var failed = false
                try {
                    result = client.measure(duration)
                    result
                } catch (_: FastSpeedError) {
                    failed = true
                    null
                } finally {
                    withContext(NonCancellable) {
                        lock.withLock {
                            running = null
                            mutableState.value = FastSpeedState(result ?: previous, failed = failed)
                        }
                    }
                }
            }.also {
                running = it
                mutableState.value = FastSpeedState(previous, measuring = true)
                if (!it.start()) {
                    running = null
                    mutableState.value = FastSpeedState(previous)
                }
            }
        }
        return task.await()
    }

    override fun close() {
        scope.cancel()
        mutableState.value = mutableState.value.copy(measuring = false)
    }

    companion object {
        val shared by lazy { FastSpeedMonitor() }
    }
}
