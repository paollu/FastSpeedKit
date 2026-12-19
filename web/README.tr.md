[English](README.md) | Türkçe

# Web için FastSpeedKit (LG webOS & Samsung Tizen)

**LG webOS TV**, **Samsung Tizen TV (Web)**, modern tarayıcılar ve Node.js ortamlarında Fast.com CDN hedefleri üzerinden indirme hızını ölçen, çalışma zamanı bağımlılığı olmayan TypeScript/JavaScript kütüphanesi.

## Özellikler

- **Akıllı TV uyumlu:** ES2015 hedefli ESM, CommonJS, TypeScript tip tanımları ve `<script>` ile doğrudan kullanılabilen UMD paketi üretir
- **Akış ve eski WebView desteği:** Destekleyen ortamlarda `fetch` akış (`ReadableStream`) ile veriyi RAM'de biriktirmeden anında sayıp atar; eski webOS/Tizen WebView sürümlerinde otomatik olarak `XMLHttpRequest` yedek aktarımına geçer
- **Sıfır çalışma zamanı bağımlılığı:** Ek paket veya polyfill gerektirmez
- **`FastSpeedMonitor`:** Eşzamanlı çağrıları birleştirir; `measureIfStale()`, `isLowSpeed()` ve `subscribe()` desteği sunar

## Derleme ve Test

Node.js 18+ ile:

```sh
npm install
npm test
```

Canlı Fast.com testi için:

```sh
FASTSPEEDKIT_LIVE=1 npm test
```

## Kullanım

### ES Modules / TypeScript

```ts
import { FastSpeedClient, FastSpeedMonitor } from "fastspeedkit";

const result = await new FastSpeedClient().measure({
  durationMs: 3500,
  maxTargets: 3
});
console.log(result.formatted("tr-TR"));

const monitor = FastSpeedMonitor.shared;
const unsubscribe = monitor.subscribe((state) => {
  console.log({
    measuring: state.measuring,
    failed: state.failed,
    speed: state.lastResult?.formatted("tr-TR")
  });
});

await monitor.measureIfStale();
unsubscribe();
```

### Doğrudan `<script>` etiketi (webOS / Tizen Web)

`dist/fastspeedkit.umd.js` dosyasını uygulamanıza ekleyip yükleyin:

```html
<script src="./fastspeedkit.umd.js"></script>
<script>
  var client = new window.FastSpeedKit.FastSpeedClient();
  client.measure({ durationMs: 3500, maxTargets: 3 }).then(function (result) {
    console.log(result.formatted("tr-TR"));
  });
</script>
```

## Platform Notları

### LG webOS TV

- Hem **Enact/React** hem de düz HTML/JS webOS uygulamalarında (webOS 4.0+ / Chromium 53+) çalışır.
- Standart HTTPS istekleri için ek bir Luna servis izni gerekmez.

### Samsung Tizen TV (Web)

`config.xml` dosyanızda internet izninin ve dış alan adı erişiminin tanımlı olduğundan emin olun:

```xml
<tizen:privilege name="http://tizen.org/privilege/internet"/>
<access origin="*" subdomains="true"/>
```

(Daha sıkı kapsam isterseniz `https://api.fast.com` ve `nflxvideo.net` CDN alan adlarını tanımlayabilirsiniz.)

## Lisans

MIT Lisansı — ayrıntılar için [LICENSE](../LICENSE) dosyasına bakın.
