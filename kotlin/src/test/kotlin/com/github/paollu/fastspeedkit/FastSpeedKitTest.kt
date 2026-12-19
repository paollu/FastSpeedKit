package com.github.paollu.fastspeedkit

import java.util.Locale
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.milliseconds
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.Assume.assumeTrue

class FastSpeedKitTest {
    @Test
    fun resultArithmeticAndFormatting() {
        assertEquals(8.0, FastSpeedResult.calculateMbps(1_000_000, 1.0))
        assertEquals(0.0, FastSpeedResult.calculateMbps(100_000, 0.05))
        assertEquals("500 Kbit", FastSpeedResult(0.5, 0, 1.0).formatted(Locale.US))
        assertEquals("8,5 Mbit", FastSpeedResult(8.5, 0, 1.0).formatted(Locale.GERMANY))
        assertEquals("1.5 Gbit", FastSpeedResult(1_500.0, 0, 1.0).formatted(Locale.US))
    }

    @Test
    fun measuresMultipleTargets() = runBlocking {
        MockWebServer().use { server ->
            val discovery = AtomicInteger()
            server.dispatcher = object : Dispatcher() {
                override fun dispatch(request: RecordedRequest): MockResponse {
                    if (request.requestUrl?.encodedPath == "/discover") {
                        discovery.incrementAndGet()
                        assertEquals("2", request.requestUrl?.queryParameter("urlCount"))
                        return MockResponse().setBody(
                            """{"targets":[{"url":"${server.url("/stream1")}"},{"url":"${server.url("/stream2")}"}]}""",
                        )
                    }
                    return MockResponse().setBody("x".repeat(4096))
                }
            }
            server.start()
            val client = FastSpeedClient("test", server.url("/discover"), OkHttpClient())
            val measured = client.measure(200.milliseconds, 2)
            assertEquals(8192L, measured.bytesTransferred)
            assertTrue(measured.elapsedSeconds >= 0.18)
            assertEquals(1, discovery.get())
        }
    }

    @Test
    fun monitorCoalescesConcurrentMeasurements() = runBlocking {
        MockWebServer().use { server ->
            server.start()
            server.enqueue(MockResponse().setBody("""{"targets":[{"url":"${server.url("/stream")}"}]}"""))
            server.enqueue(MockResponse().setBody("test".repeat(1024)))
            val client = FastSpeedClient("test", server.url("/discover"), OkHttpClient())
            FastSpeedMonitor(client).use { monitor ->
                val a = async { monitor.measure(200.milliseconds) }
                val b = async { monitor.measure(200.milliseconds) }
                val result = a.await()
                assertEquals(4096L, result?.bytesTransferred)
                assertEquals(result, b.await())
                assertEquals(result, monitor.measureIfStale())
                assertEquals(2, server.requestCount)
            }
        }
    }

    @Test
    fun distinguishesDiscoveryErrorsAndEmptyTargets() = runBlocking {
        MockWebServer().use { server ->
            server.start()
            val client = FastSpeedClient("test", server.url("/discover"), OkHttpClient())
            server.enqueue(MockResponse().setResponseCode(503))
            assertFailsWith<FastSpeedError.InvalidResponse> { client.measure() }
            server.enqueue(MockResponse().setBody("""{"targets":[]}"""))
            assertFailsWith<FastSpeedError.NoTargets> { client.measure() }
            Unit
        }
    }
    @Test
    fun finishesSamplingWhileServerIsStalled() = runBlocking {
        MockWebServer().use { server ->
            server.start()
            server.enqueue(MockResponse().setBody("""{"targets":[{"url":"${server.url("/stream")}"}]}"""))
            server.enqueue(
                MockResponse().setBody("x".repeat(16_384)).throttleBody(4_096, 1, TimeUnit.SECONDS),
            )
            val client = FastSpeedClient("test", server.url("/discover"), OkHttpClient())
            val result = client.measure(350.milliseconds)
            assertEquals(4096L, result.bytesTransferred)
            assertTrue(result.elapsedSeconds < 2.0)
        }
    }

    @Test
    fun liveFastEndpoint() = runBlocking {
        assumeTrue(System.getenv("FASTSPEEDKIT_LIVE") == "1")
        val result = FastSpeedClient().measure(900.milliseconds, 1)
        assertTrue(result.bytesTransferred > 0)
        assertTrue(result.mbps > 0)
    }
}
