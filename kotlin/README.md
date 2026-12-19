English | [Türkçe](README.tr.md)

# FastSpeedKit for Kotlin

Measure download throughput with parallel Fast.com CDN requests on Android API 24+ and Kotlin/JVM. The same development project provides a suspending client, localized result formatting and a StateFlow monitor.

Build with JDK 17 or later.

```sh
./gradlew test jar
```

To consume a local checkout, point your `settings.gradle.kts` at the Kotlin module. Use Kotlin Gradle plugin 2.3.21 for both projects.

```kotlin
include(":fastspeedkit")
project(":fastspeedkit").projectDir = file("../FastSpeedKit/kotlin")
```

Declare `implementation(project(":fastspeedkit"))` in the consuming module. The library uses Kotlin coroutines, OkHttp and kotlinx.serialization JSON. Android applications also need the `android.permission.INTERNET` manifest permission.

```kotlin
import com.github.paollu.fastspeedkit.FastSpeedClient
import kotlin.time.Duration.Companion.milliseconds

val result = FastSpeedClient().measure(duration = 3500.milliseconds, maxTargets = 3)
println(result.formatted())
```

`FastSpeedMonitor` exposes the latest result and running/error state through `state`. Concurrent calls share the active sample. Use `measureIfStale()` for a five-minute cache and `isLowSpeed()` for the default 8 Mbps threshold. Close a monitor that you own when you no longer need it.

Measurement contacts Fast.com and downloads data for the requested sample window. Trigger it in response to a feature or user action that needs a measurement. The default HTTP client uses HTTPS, has no disk cache or cookie jar, and cancels active downloads at the end of the sample. The duration controls transfer sampling. Target discovery has its own timeout.

The regular tests use a local HTTP fixture. To try the live FAST endpoint, run `FASTSPEEDKIT_LIVE=1 ./gradlew test --rerun --tests "*.liveFastEndpoint"`.

MIT License. See [LICENSE](../LICENSE).
