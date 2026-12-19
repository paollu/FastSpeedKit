[English](README.md) | Türkçe

# JavaScript / TypeScript için FastSpeedKit

Tarayıcılar, WebView ortamları ve Node.js üzerinde Fast.com CDN hedefleri üzerinden internet indirme hızını ölçen, çalışma zamanı bağımlılığı olmayan TypeScript/JavaScript kütüphanesi.

## Özellikler

- **Geniş uyumluluk:** ES2015 hedefli ESM, CommonJS, TypeScript tip tanımları ve `<script>` ile doğrudan kullanılabilen UMD paketi üretir
- **Akış ve eski WebView desteği:** Destekleyen ortamlarda `fetch` akış (`ReadableStream`) ile veriyi bellekte biriktirmeden anında sayıp atar; eski WebView sürümlerinde otomatik olarak `XMLHttpRequest` yedek aktarımına geçer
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

### Doğrudan `<script>` etiketi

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

## Lisans

MIT Lisansı — ayrıntılar için [LICENSE](../LICENSE) dosyasına bakın.
