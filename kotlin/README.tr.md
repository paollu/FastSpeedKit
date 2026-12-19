[English](README.md) | Türkçe

# Kotlin için FastSpeedKit

Android API 24 ve üzeri ile Kotlin/JVM projelerinde Fast.com üzerinden paralel indirmelerle bağlantı hızını ölçer. Sonucu sistem diline göre biçimlendirir ve ölçüm durumunu `StateFlow` ile sunar.

JDK 17 veya üzeriyle `./gradlew test jar` komutunu çalıştırabilirsin. Yerel kullanımda bu dizini bir Gradle alt projesi olarak ekle ve `implementation(project(":fastspeedkit"))` bağımlılığını tanımla. Android uygulamasında `android.permission.INTERNET` izni gerekir.

```kotlin
import com.github.paollu.fastspeedkit.FastSpeedClient

val result = FastSpeedClient().measure()
println(result.formatted())
```

`FastSpeedMonitor.measureIfStale()` son ölçümü beş dakika boyunca yeniden kullanır. `isLowSpeed()` varsayılan olarak 8 Mbps eşiğini denetler. Birden fazla eşzamanlı çağrı aynı ölçümü paylaşır.

Ölçüm, süre boyunca Fast.com sunucularından veri indirir. Ölçüm bittiğinde açık indirmeler iptal edilir.

MIT lisansı. [LICENSE](../LICENSE)
