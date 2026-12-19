import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import {
  FastSpeedClient,
  FastSpeedError,
  FastSpeedMonitor,
  FastSpeedResult,
  createXhrTransport
} from "../dist/esm/index.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function startServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () =>
          new Promise((done) => {
            server.closeAllConnections?.();
            server.close(() => done());
          })
      });
    });
  });
}

test("resultArithmeticAndFormatting", () => {
  assert.equal(FastSpeedResult.calculateMbps(1_000_000, 1.0), 8.0);
  assert.equal(FastSpeedResult.calculateMbps(100_000, 0.05), 0.0);
  assert.equal(FastSpeedResult.calculateMbps(0, 2.0), 0.0);
  assert.equal(new FastSpeedResult(0.5, 0, 1.0).formatted("en-US"), "500 Kbit");
  assert.equal(new FastSpeedResult(8.5, 0, 1.0).formatted("de-DE"), "8,5 Mbit");
  assert.equal(new FastSpeedResult(1500.0, 0, 1.0).formatted("en-US"), "1.5 Gbit");
  assert.equal(new FastSpeedResult(42.4, 0, 1.0).formatted("en-US"), "42 Mbit");
});

test("measuresMultipleTargets", async () => {
  let discoveryCalls = 0;
  let lastUrlCount = null;
  const fixture = await startServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname === "/discover") {
      discoveryCalls += 1;
      lastUrlCount = url.searchParams.get("urlCount");
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          targets: [
            { url: `${fixture.baseUrl}/stream1` },
            { url: `${fixture.baseUrl}/stream2` }
          ]
        })
      );
      return;
    }
    res.writeHead(200, { "Content-Type": "application/octet-stream" });
    res.end("x".repeat(4096));
  });

  try {
    const client = new FastSpeedClient({
      token: "test",
      endpoint: `${fixture.baseUrl}/discover`
    });
    const measured = await client.measure({ durationMs: 200, maxTargets: 2 });
    assert.equal(lastUrlCount, "2");
    assert.equal(measured.bytesTransferred, 8192);
    assert.ok(measured.elapsedSeconds >= 0.18, `elapsed=${measured.elapsedSeconds}`);
    assert.equal(discoveryCalls, 1);
  } finally {
    await fixture.close();
  }
});

test("monitorCoalescesConcurrentMeasurements", async () => {
  let requests = 0;
  const fixture = await startServer((req, res) => {
    requests += 1;
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname === "/discover") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          targets: [{ url: `${fixture.baseUrl}/stream` }]
        })
      );
      return;
    }
    res.writeHead(200, { "Content-Type": "application/octet-stream" });
    res.end("test".repeat(1024));
  });

  try {
    const client = new FastSpeedClient({
      token: "test",
      endpoint: `${fixture.baseUrl}/discover`
    });
    const monitor = new FastSpeedMonitor(client);
    const states = [];
    const unsubscribe = monitor.subscribe((s) => {
      states.push({
        measuring: s.measuring,
        failed: s.failed,
        bytes: s.lastResult ? s.lastResult.bytesTransferred : null
      });
    });

    const p1 = monitor.measure(200);
    const p2 = monitor.measure(200);
    const [r1, r2] = await Promise.all([p1, p2]);
    assert.ok(r1);
    assert.equal(r1.bytesTransferred, 4096);
    assert.equal(r1, r2);
    assert.equal(await monitor.measureIfStale(), r1);
    assert.equal(requests, 2);
    assert.deepEqual(states, [
      { measuring: true, failed: false, bytes: null },
      { measuring: false, failed: false, bytes: 4096 }
    ]);

    unsubscribe();
    monitor.close();
  } finally {
    await fixture.close();
  }
});

test("distinguishesDiscoveryErrorsAndEmptyTargets", async () => {
  let mode = "503";
  const fixture = await startServer((_req, res) => {
    if (mode === "503") {
      res.writeHead(503);
      res.end("unavailable");
      return;
    }
    if (mode === "empty") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ targets: [] }));
      return;
    }
    if (mode === "oversized") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ targets: [], pad: "a".repeat(70_000) }));
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        targets: [
          { url: "ftp://invalid.example/file" },
          { url: "https://user:pass@example.com/file" }
        ]
      })
    );
  });

  try {
    const client = new FastSpeedClient({
      token: "test",
      endpoint: `${fixture.baseUrl}/discover`
    });

    await assert.rejects(
      () => client.measure({ durationMs: 100 }),
      (err) => err instanceof FastSpeedError && err.code === "invalidResponse"
    );

    mode = "empty";
    await assert.rejects(
      () => client.measure({ durationMs: 100 }),
      (err) => err instanceof FastSpeedError && err.code === "noTargets"
    );

    mode = "oversized";
    await assert.rejects(
      () => client.measure({ durationMs: 100 }),
      (err) => err instanceof FastSpeedError && err.code === "invalidResponse"
    );

    mode = "filtered";
    await assert.rejects(
      () => client.measure({ durationMs: 100 }),
      (err) => err instanceof FastSpeedError && err.code === "noTargets"
    );
  } finally {
    await fixture.close();
  }
});

test("finishesSamplingWhileServerIsStalled", async () => {
  const fixture = await startServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname === "/discover") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          targets: [{ url: `${fixture.baseUrl}/stream` }]
        })
      );
      return;
    }
    res.writeHead(200, { "Content-Type": "application/octet-stream" });
    res.write("x".repeat(4096));
    const timer = setTimeout(() => {
      if (!res.destroyed) {
        res.end("x".repeat(12_288));
      }
    }, 3000);
    req.on("close", () => clearTimeout(timer));
  });

  try {
    const client = new FastSpeedClient({
      token: "test",
      endpoint: `${fixture.baseUrl}/discover`
    });
    const result = await client.measure({ durationMs: 350 });
    assert.equal(result.bytesTransferred, 4096);
    assert.ok(result.elapsedSeconds < 2.0, `elapsed=${result.elapsedSeconds}`);
  } finally {
    await fixture.close();
  }
});

test("xhrFallbackTransportWorks", async () => {
  let streamAborted = false;
  let timers = [];

  class MockXHR {
    constructor() {
      this.readyState = 0;
      this.status = 0;
      this.timeout = 0;
      this.withCredentials = false;
      this.responseType = "";
      this.responseText = "";
      this.onload = null;
      this.onerror = null;
      this.ontimeout = null;
      this.onabort = null;
      this.onprogress = null;
      this.headers = {};
      this.url = "";
      this.aborted = false;
    }
    open(_method, url) {
      this.url = url;
      this.readyState = 1;
    }
    setRequestHeader(name, value) {
      this.headers[name] = value;
    }
    abort() {
      this.aborted = true;
      if (this.url.includes("/stream")) {
        streamAborted = true;
      }
      if (this.onabort) this.onabort({});
    }
    send() {
      if (this.url.includes("/discover")) {
        const t = setTimeout(() => {
          if (this.aborted) return;
          this.readyState = 4;
          this.status = 200;
          this.responseText = JSON.stringify({
            targets: [{ url: "https://cdn.example/stream" }]
          });
          if (this.onload) this.onload({});
        }, 5);
        timers.push(t);
        return;
      }
      const t1 = setTimeout(() => {
        if (this.aborted) return;
        this.readyState = 3;
        this.status = 200;
        if (this.onprogress) this.onprogress({ loaded: 2048 });
      }, 10);
      const t2 = setTimeout(() => {
        if (this.aborted) return;
        if (this.onprogress) this.onprogress({ loaded: 6144 });
      }, 25);
      timers.push(t1, t2);
    }
  }

  try {
    const client = new FastSpeedClient({
      token: "test",
      endpoint: "https://api.example/discover",
      transport: createXhrTransport(MockXHR)
    });
    const result = await client.measure({ durationMs: 120, maxTargets: 1 });
    assert.equal(result.bytesTransferred, 6144);
    assert.equal(streamAborted, true);
  } finally {
    for (const t of timers) clearTimeout(t);
  }
});

test("umdBundleLoadsInBrowserGlobalContext", () => {
  const umdPath = path.join(rootDir, "dist", "fastspeedkit.umd.js");
  const source = fs.readFileSync(umdPath, "utf8");

  // Guard ES2015 syntax safety for older LG webOS / Samsung Tizen WebViews.
  assert.ok(!/\?\./.test(source), "UMD bundle must not contain optional chaining (?.)");
  assert.ok(!/\?\?/.test(source), "UMD bundle must not contain nullish coalescing (??)");
  assert.ok(!/\basync\s+/.test(source), "UMD bundle must not contain async keyword");

  const context = { window: {}, console, setTimeout, clearTimeout };
  context.self = context.window;
  vm.runInNewContext(source, context);

  const api = context.window.FastSpeedKit;
  assert.ok(api, "window.FastSpeedKit should be defined");
  assert.equal(typeof api.FastSpeedClient, "function");
  assert.equal(typeof api.FastSpeedMonitor, "function");
  assert.equal(typeof api.FastSpeedResult, "function");
  assert.equal(typeof api.FastSpeedError, "function");
  assert.equal(api.FastSpeedResult.calculateMbps(1_000_000, 1.0), 8.0);
});

test("cjsEntryPointWorks", () => {
  const require = createRequire(import.meta.url);
  const cjs = require("../dist/cjs/index.js");
  assert.equal(typeof cjs.FastSpeedClient, "function");
  assert.equal(typeof cjs.FastSpeedMonitor, "function");
  assert.equal(cjs.FastSpeedResult.calculateMbps(1_000_000, 1.0), 8.0);
});

test(
  "liveFastEndpoint",
  { skip: process.env.FASTSPEEDKIT_LIVE !== "1" },
  async () => {
    const result = await new FastSpeedClient().measure({
      durationMs: 900,
      maxTargets: 1
    });
    assert.ok(result.bytesTransferred > 0);
    assert.ok(result.mbps > 0);
  }
);
