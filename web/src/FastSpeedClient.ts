import { FastSpeedError } from "./FastSpeedError.js";
import { FastSpeedResult } from "./FastSpeedResult.js";
import { createDefaultTransport, FastSpeedTransport } from "./transport.js";

const DEFAULT_TOKEN = "YXNkZmFzZGxmbnNkYWZoYXNkZmhrYWxm";
const DEFAULT_ENDPOINT = "https://api.fast.com/netflix/speedtest/v2";
const DISCOVERY_TIMEOUT_MS = 8000;
const MAX_DISCOVERY_BYTES = 64 * 1024;

export interface FastSpeedClientOptions {
  token?: string;
  endpoint?: string;
  transport?: FastSpeedTransport;
}

export interface FastSpeedMeasureOptions {
  durationMs?: number;
  maxTargets?: number;
  signal?: AbortSignal;
}

function nowMs(): number {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

function createAbortError(): Error {
  const err = new Error("The operation was aborted");
  err.name = "AbortError";
  return err;
}

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch (_err) {
    return null;
  }
}

export class FastSpeedClient {
  private readonly token: string;
  private readonly endpoint: URL;
  private readonly transport: FastSpeedTransport | null;

  constructor(options?: string | FastSpeedClientOptions) {
    if (typeof options === "string") {
      this.token = options;
      this.endpoint = new URL(DEFAULT_ENDPOINT);
      this.transport = null;
    } else {
      const opts = options || {};
      this.token = opts.token !== undefined ? opts.token : DEFAULT_TOKEN;
      this.endpoint = new URL(
        opts.endpoint !== undefined ? opts.endpoint : DEFAULT_ENDPOINT
      );
      this.transport = opts.transport || null;
    }
  }

  private getTransport(): FastSpeedTransport {
    return this.transport || createDefaultTransport();
  }

  measure(options?: FastSpeedMeasureOptions): Promise<FastSpeedResult> {
    const opts = options || {};
    const durationMs = opts.durationMs !== undefined ? opts.durationMs : 3500;
    const maxTargets = opts.maxTargets !== undefined ? opts.maxTargets : 3;
    const signal = opts.signal;

    if (!Number.isFinite(durationMs) || durationMs < 1 || durationMs > 60_000) {
      return Promise.reject(
        new RangeError("durationMs must be between 1 ms and 60000 ms")
      );
    }

    if (signal && signal.aborted) {
      return Promise.reject(createAbortError());
    }

    const clampedCount = Math.max(1, Math.min(5, Math.floor(maxTargets)));
    const transport = this.getTransport();

    return this.fetchTargets(transport, clampedCount, signal).then((targets) => {
      if (targets.length === 0) {
        throw FastSpeedError.noTargets();
      }
      if (signal && signal.aborted) {
        throw createAbortError();
      }

      return new Promise<FastSpeedResult>((resolve, reject) => {
        let bytesTransferred = 0;
        let stopped = false;
        const cancellers: Array<() => void> = [];
        const started = nowMs();
        const deadline = started + durationMs;

        const cancelAll = (): void => {
          stopped = true;
          for (let i = 0; i < cancellers.length; i++) {
            try {
              cancellers[i]();
            } catch (_err) {
              // Ignore per-target cancellation errors.
            }
          }
        };

        const cleanupSignal = (): void => {
          if (signal) {
            signal.removeEventListener("abort", onAbort);
          }
        };

        const onAbort = (): void => {
          if (stopped) return;
          clearTimeout(sampleTimer);
          cancelAll();
          cleanupSignal();
          reject(createAbortError());
        };

        if (signal) {
          signal.addEventListener("abort", onAbort, { once: true });
        }

        const sampleTimer = setTimeout(() => {
          if (stopped) return;
          cancelAll();
          cleanupSignal();
          const elapsedSeconds = (nowMs() - started) / 1000.0;
          if (bytesTransferred <= 0) {
            reject(FastSpeedError.failed());
            return;
          }
          const mbps = FastSpeedResult.calculateMbps(
            bytesTransferred,
            elapsedSeconds
          );
          resolve(
            new FastSpeedResult(mbps, bytesTransferred, elapsedSeconds)
          );
        }, durationMs);

        for (let i = 0; i < targets.length; i++) {
          const targetUrl = targets[i];
          transport
            .streamBytes(targetUrl, {
              timeoutMs: DISCOVERY_TIMEOUT_MS,
              onBytes: (count: number) => {
                if (!stopped && nowMs() < deadline && count > 0) {
                  bytesTransferred += count;
                }
              },
              registerCancel: (cancel: () => void) => {
                if (stopped) {
                  cancel();
                } else {
                  cancellers.push(cancel);
                }
              }
            })
            .catch(() => {
              // Other CDN targets can still contribute.
            });
        }
      });
    });
  }

  private fetchTargets(
    transport: FastSpeedTransport,
    count: number,
    signal?: AbortSignal
  ): Promise<string[]> {
    const endpointIsHttps = this.endpoint.protocol === "https:";
    const discoveryUrl = new URL(this.endpoint.toString());
    discoveryUrl.searchParams.set("https", endpointIsHttps ? "true" : "false");
    discoveryUrl.searchParams.set("token", this.token);
    discoveryUrl.searchParams.set("urlCount", String(count));

    return transport
      .fetchJsonText(
        discoveryUrl.toString(),
        DISCOVERY_TIMEOUT_MS,
        MAX_DISCOVERY_BYTES,
        signal
      )
      .then((text) => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch (_err) {
          throw FastSpeedError.invalidResponse();
        }

        if (
          typeof parsed !== "object" ||
          parsed === null ||
          !Array.isArray((parsed as { targets?: unknown }).targets)
        ) {
          throw FastSpeedError.invalidResponse();
        }

        const rawTargets = (parsed as { targets: unknown[] }).targets;
        const unique: string[] = [];
        const seen = new Set<string>();

        for (let i = 0; i < rawTargets.length && unique.length < count; i++) {
          const entry = rawTargets[i];
          if (typeof entry !== "object" || entry === null) continue;
          const urlValue = (entry as { url?: unknown }).url;
          if (typeof urlValue !== "string") continue;
          const parsedUrl = parseUrl(urlValue);
          if (!parsedUrl) continue;
          if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
            continue;
          }
          if (parsedUrl.username !== "" || parsedUrl.password !== "") continue;
          if (endpointIsHttps && parsedUrl.protocol !== "https:") continue;
          const normalized = parsedUrl.toString();
          if (!seen.has(normalized)) {
            seen.add(normalized);
            unique.push(normalized);
          }
        }

        return unique;
      });
  }
}
