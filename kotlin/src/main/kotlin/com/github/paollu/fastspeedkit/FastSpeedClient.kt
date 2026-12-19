package com.github.paollu.fastspeedkit

import java.io.IOException
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.time.Duration
import kotlin.time.Duration.Companion.milliseconds
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import okhttp3.Call
import okhttp3.Callback
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response

class FastSpeedClient internal constructor(
    private val token: String,
    private val endpoint: HttpUrl,
    private val http: OkHttpClient,
) {
    constructor(token: String = DEFAULT_TOKEN) : this(token, ENDPOINT, CLIENT)

    suspend fun measure(duration: Duration = 3500.milliseconds, maxTargets: Int = 3): FastSpeedResult {
        require(duration.isFinite() && duration.inWholeMilliseconds in 1..60_000) {
            "duration must be between 1 ms and 60 seconds"
        }
        val targets = fetchTargets(maxTargets.coerceIn(1, 5))
        if (targets.isEmpty()) throw FastSpeedError.NoTargets()

        val bytes = AtomicLong()
        val started = System.nanoTime()
        val deadline = started + duration.inWholeNanoseconds
        withTimeoutOrNull(duration.inWholeMilliseconds) {
            coroutineScope {
                for (target in targets) {
                    launch {
                        try {
                            http.newCall(Request.Builder().url(target).build()).read { response ->
                                if (!response.isSuccessful) return@read
                                val stream = response.body?.byteStream() ?: return@read
                                val buffer = ByteArray(32 * 1024)
                                while (System.nanoTime() - deadline < 0) {
                                    val count = stream.read(buffer)
                                    if (count < 0) break
                                    if (System.nanoTime() - deadline < 0) bytes.addAndGet(count.toLong())
                                }
                            }
                        } catch (_: IOException) {
                            // Other CDN targets can still contribute.
                        }
                    }
                }
                // Use the full sample window, including when small targets finish early.
                awaitCancellation()
            }
        }
        val elapsed = (System.nanoTime() - started) / 1_000_000_000.0
        val transferred = bytes.get().takeIf { it > 0 } ?: throw FastSpeedError.Failed()
        return FastSpeedResult(FastSpeedResult.calculateMbps(transferred, elapsed), transferred, elapsed)
    }

    private suspend fun fetchTargets(count: Int): List<HttpUrl> {
        val url = endpoint.newBuilder()
            .addQueryParameter("https", endpoint.isHttps.toString())
            .addQueryParameter("token", token)
            .addQueryParameter("urlCount", count.toString())
            .build()
        val request = Request.Builder().url(url).header("Accept", "application/json").build()
        val data = try {
            http.newCall(request).read { response ->
                if (response.code != 200) throw FastSpeedError.InvalidResponse()
                val source = response.body?.source() ?: throw FastSpeedError.InvalidResponse()
                if (source.request(64 * 1024 + 1L)) throw FastSpeedError.InvalidResponse()
                source.readUtf8()
            }
        } catch (_: IOException) {
            throw FastSpeedError.InvalidResponse()
        }
        val json = try {
            Json.parseToJsonElement(data) as? JsonObject
        } catch (_: IllegalArgumentException) {
            null
        }
        val targets = json?.get("targets") as? JsonArray ?: throw FastSpeedError.InvalidResponse()
        return targets.mapNotNull { entry ->
            val urlValue = (entry as? JsonObject)?.get("url") as? JsonPrimitive
            urlValue?.content?.toHttpUrlOrNull()?.takeIf {
                it.username.isEmpty() && it.password.isEmpty() && (it.isHttps || !endpoint.isHttps)
            }
        }.distinct().take(count)
    }

    companion object {
        private const val DEFAULT_TOKEN = "YXNkZmFzZGxmbnNkYWZoYXNkZmhrYWxm"
        private val ENDPOINT = "https://api.fast.com/netflix/speedtest/v2".toHttpUrl()
        private val CLIENT = OkHttpClient.Builder()
            .followSslRedirects(false)
            .connectTimeout(8, TimeUnit.SECONDS)
            .readTimeout(8, TimeUnit.SECONDS)
            .callTimeout(8, TimeUnit.SECONDS)
            .build()
    }
}

private suspend fun <T> Call.read(consume: (Response) -> T): T = suspendCancellableCoroutine { result ->
    result.invokeOnCancellation { cancel() }
    enqueue(object : Callback {
        override fun onFailure(call: Call, e: IOException) {
            result.resumeWithException(e)
        }

        override fun onResponse(call: Call, response: Response) {
            val value = try {
                response.use(consume)
            } catch (error: Exception) {
                result.resumeWithException(error)
                return
            }
            result.resume(value)
        }
    })
}
