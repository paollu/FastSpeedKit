English | [Türkçe](README.tr.md)

# FastSpeedKit for JavaScript / TypeScript

Zero-runtime-dependency TypeScript/JavaScript library for measuring internet download speed and throughput against Fast.com CDN targets in browsers, WebViews, and Node.js.

## Features

- **Broad compatibility:** Compiled to ES2015 (ESM, CommonJS, TypeScript declarations, and `<script>`-ready UMD bundle)
- **Streaming + legacy fallback:** Uses `fetch` streaming (`ReadableStream`) when available so response bytes are discarded immediately without buffering in memory, and automatically falls back to `XMLHttpRequest` on older WebViews
- **Zero runtime dependencies:** Works without polyfills or third-party packages
- **Monitor included:** `FastSpeedMonitor` provides concurrent request coalescing, `measureIfStale()`, `isLowSpeed()`, and `subscribe()`

## Build & Test

Requires Node.js 18+:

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
- `dist/fastspeedkit.umd.js` — Single-file browser global bundle (`window.FastSpeedKit`)

## Usage

### ES Modules / TypeScript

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

### Plain `<script>` tag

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

## License

MIT License — see [LICENSE](../LICENSE).
