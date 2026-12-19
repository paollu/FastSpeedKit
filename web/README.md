English | [Türkçe](README.tr.md)

# FastSpeedKit for Web (LG webOS & Samsung Tizen)

Zero-runtime-dependency TypeScript/JavaScript library for measuring download throughput against Fast.com CDN targets on **LG webOS TV**, **Samsung Tizen TV (Web)**, modern browsers, and Node.js.

## Features

- **Smart TV compatible:** Compiled to ES2015 (ESM, CommonJS, TypeScript types, and `<script>`-ready UMD bundle)
- **Streaming + legacy fallback:** Uses `fetch` streaming (`ReadableStream`) when available so response bytes are discarded immediately without buffering in TV RAM, and automatically falls back to `XMLHttpRequest` on older webOS/Tizen WebViews
- **Zero runtime dependencies:** Works without polyfills or third-party packages
- **Monitor included:** `FastSpeedMonitor` provides concurrent request coalescing, `measureIfStale()`, `isLowSpeed()`, and `subscribe()`

## Build & Test

Requires Node.js 18+ (built with TypeScript):

```sh
npm install
npm test
```

To run the live Fast.com endpoint test:

```sh
FASTSPEEDKIT_LIVE=1 npm test
```

Build outputs are placed under `dist/`:
- `dist/esm/index.js` — ES Modules
- `dist/cjs/index.js` — CommonJS
- `dist/types/index.d.ts` — TypeScript declarations
- `dist/fastspeedkit.umd.js` — Single-file browser/TV global bundle (`window.FastSpeedKit`)

## Usage

### ES Modules / TypeScript (Enact, React, Vue, Vite, Node.js)

```ts
import { FastSpeedClient, FastSpeedMonitor } from "fastspeedkit";

const result = await new FastSpeedClient().measure({
  durationMs: 3500,
  maxTargets: 3
});
console.log(result.formatted());

const monitor = FastSpeedMonitor.shared;
const unsubscribe = monitor.subscribe((state) => {
  console.log({
    measuring: state.measuring,
    failed: state.failed,
    speed: state.lastResult?.formatted()
  });
});

await monitor.measureIfStale();
console.log("Low speed:", monitor.isLowSpeed(8.0));
unsubscribe();
```

### Plain `<script>` tag (webOS / Tizen Web Apps)

Copy `dist/fastspeedkit.umd.js` into your app directory and include it:

```html
<script src="./fastspeedkit.umd.js"></script>
<script>
  var client = new window.FastSpeedKit.FastSpeedClient();
  client.measure({ durationMs: 3500, maxTargets: 3 }).then(function (result) {
    console.log(result.formatted());
  });
</script>
```

## Platform Notes

### LG webOS TV

- Works in both **Enact/React** bundled apps and plain HTML/JS webOS apps (webOS 4.0+ / Chromium 53+ via ES2015 output and automatic XHR fallback).
- No extra webOS Luna service permissions are required for standard HTTPS requests.

### Samsung Tizen TV (Web)

Ensure your app's `config.xml` grants internet access and allows external requests:

```xml
<tizen:privilege name="http://tizen.org/privilege/internet"/>
<access origin="*" subdomains="true"/>
```

(If you prefer stricter origin scoping, allow `https://api.fast.com` and Fast.com CDN domains such as `nflxvideo.net`.)

## License

MIT License — see [LICENSE](../LICENSE).
