import { FastSpeedError } from "./FastSpeedError.js";

export interface StreamBytesOptions {
  timeoutMs: number;
  onBytes: (count: number) => void;
  registerCancel: (cancel: () => void) => void;
}

export interface FastSpeedTransport {
  fetchJsonText(
    url: string,
    timeoutMs: number,
    maxBytes: number,
    signal?: AbortSignal
  ): Promise<string>;
  streamBytes(url: string, options: StreamBytesOptions): Promise<void>;
}

export interface FetchResponseLike {
  status: number;
  ok: boolean;
  body?: {
    getReader?: () => {
      read(): Promise<{ done: boolean; value?: Uint8Array }>;
      cancel(reason?: unknown): Promise<unknown>;
    };
  } | null;
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type FetchLike = (
  url: string,
  init?: RequestInit
) => Promise<FetchResponseLike>;

export interface XhrLike {
  readyState: number;
  status: number;
  timeout: number;
  withCredentials: boolean;
  responseType: XMLHttpRequestResponseType | string;
  responseText: string;
  onload: ((ev: ProgressEvent) => unknown) | null;
  onerror: ((ev: ProgressEvent) => unknown) | null;
  ontimeout: ((ev: ProgressEvent) => unknown) | null;
  onabort: ((ev: ProgressEvent) => unknown) | null;
  onprogress: ((ev: ProgressEvent) => unknown) | null;
  open(method: string, url: string, async: boolean): void;
  setRequestHeader(name: string, value: string): void;
  send(): void;
  abort(): void;
}

export type XhrConstructorLike = new () => XhrLike;

function createAbortError(): Error {
  const err = new Error("The operation was aborted");
  err.name = "AbortError";
  return err;
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { name?: string }).name === "AbortError"
  );
}

function utf8ByteLength(text: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(text).byteLength;
  }
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function decodeUtf8(chunks: Uint8Array[], totalBytes: number): string {
  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (let i = 0; i < chunks.length; i++) {
    merged.set(chunks[i], offset);
    offset += chunks[i].byteLength;
  }
  if (typeof TextDecoder !== "undefined") {
    return new TextDecoder("utf-8").decode(merged);
  }
  let out = "";
  for (let i = 0; i < merged.length; i++) {
    out += String.fromCharCode(merged[i]);
  }
  return decodeURIComponent(escape(out));
}

export function createFetchTransport(fetchFn?: FetchLike): FastSpeedTransport {
  const resolvedFetch: FetchLike =
    fetchFn ||
    ((url: string, init?: RequestInit) =>
      fetch(url, init) as Promise<FetchResponseLike>);

  return {
    fetchJsonText(
      url: string,
      timeoutMs: number,
      maxBytes: number,
      signal?: AbortSignal
    ): Promise<string> {
      return new Promise<string>((resolve, reject) => {
        if (signal && signal.aborted) {
          reject(createAbortError());
          return;
        }

        const controller =
          typeof AbortController !== "undefined" ? new AbortController() : null;
        let settled = false;
        let externalAborted = false;
        let reader: {
          read(): Promise<{ done: boolean; value?: Uint8Array }>;
          cancel(reason?: unknown): Promise<unknown>;
        } | null = null;

        const finishResolve = (value: string): void => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(value);
        };

        const finishReject = (err: unknown): void => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(err);
        };

        const onExternalAbort = (): void => {
          externalAborted = true;
          if (controller) {
            controller.abort();
          }
          if (reader) {
            reader.cancel().catch(() => {});
          }
          finishReject(createAbortError());
        };

        const timer = setTimeout(() => {
          if (controller) {
            controller.abort();
          }
          if (reader) {
            reader.cancel().catch(() => {});
          }
          finishReject(FastSpeedError.invalidResponse());
        }, timeoutMs);

        const cleanup = (): void => {
          clearTimeout(timer);
          if (signal) {
            signal.removeEventListener("abort", onExternalAbort);
          }
        };

        if (signal) {
          signal.addEventListener("abort", onExternalAbort, { once: true });
        }

        resolvedFetch(url, {
          method: "GET",
          headers: { Accept: "application/json" },
          cache: "no-store",
          credentials: "omit",
          signal: controller ? controller.signal : undefined
        })
          .then((response) => {
            if (settled) {
              if (response.body && typeof response.body.getReader === "function") {
                try {
                  response.body.getReader().cancel().catch(() => {});
                } catch (_err) {
                  // Ignore cancel errors.
                }
              }
              return;
            }
            if (response.status !== 200) {
              if (response.body && typeof response.body.getReader === "function") {
                try {
                  response.body.getReader().cancel().catch(() => {});
                } catch (_err) {
                  // Ignore cancel errors.
                }
              }
              finishReject(FastSpeedError.invalidResponse());
              return;
            }

            if (response.body && typeof response.body.getReader === "function") {
              reader = response.body.getReader();
              const chunks: Uint8Array[] = [];
              let total = 0;

              const readNext = (): void => {
                if (!reader || settled) return;
                reader.read().then(
                  (result) => {
                    if (settled) return;
                    if (result.done) {
                      try {
                        finishResolve(decodeUtf8(chunks, total));
                      } catch (_err) {
                        finishReject(FastSpeedError.invalidResponse());
                      }
                      return;
                    }
                    const chunk = result.value;
                    if (chunk && chunk.byteLength > 0) {
                      total += chunk.byteLength;
                      if (total > maxBytes) {
                        if (controller) controller.abort();
                        if (reader) reader.cancel().catch(() => {});
                        finishReject(FastSpeedError.invalidResponse());
                        return;
                      }
                      chunks.push(chunk);
                    }
                    readNext();
                  },
                  (err) => {
                    if (externalAborted || (signal && signal.aborted)) {
                      finishReject(createAbortError());
                    } else if (isAbortError(err)) {
                      finishReject(FastSpeedError.invalidResponse());
                    } else {
                      finishReject(FastSpeedError.invalidResponse());
                    }
                  }
                );
              };

              readNext();
              return;
            }

            response.text().then(
              (text) => {
                if (utf8ByteLength(text) > maxBytes) {
                  finishReject(FastSpeedError.invalidResponse());
                  return;
                }
                finishResolve(text);
              },
              () => {
                if (externalAborted || (signal && signal.aborted)) {
                  finishReject(createAbortError());
                } else {
                  finishReject(FastSpeedError.invalidResponse());
                }
              }
            );
          })
          .catch(() => {
            if (externalAborted || (signal && signal.aborted)) {
              finishReject(createAbortError());
            } else {
              finishReject(FastSpeedError.invalidResponse());
            }
          });
      });
    },

    streamBytes(url: string, options: StreamBytesOptions): Promise<void> {
      return new Promise<void>((resolve) => {
        const controller =
          typeof AbortController !== "undefined" ? new AbortController() : null;
        let cancelled = false;
        let finished = false;
        let reader: {
          read(): Promise<{ done: boolean; value?: Uint8Array }>;
          cancel(reason?: unknown): Promise<unknown>;
        } | null = null;

        const done = (): void => {
          if (finished) return;
          finished = true;
          clearTimeout(headerTimer);
          resolve();
        };

        const cancel = (): void => {
          if (cancelled) return;
          cancelled = true;
          clearTimeout(headerTimer);
          if (reader) {
            try {
              reader.cancel().catch(() => {});
            } catch (_err) {
              // Ignore cancel errors.
            }
          }
          if (controller) {
            controller.abort();
          }
          done();
        };

        options.registerCancel(cancel);

        const headerTimer = setTimeout(() => {
          cancel();
        }, options.timeoutMs);

        // No custom headers here to avoid CORS preflight on Fast.com CDN targets.
        resolvedFetch(url, {
          method: "GET",
          cache: "no-store",
          credentials: "omit",
          signal: controller ? controller.signal : undefined
        })
          .then((response) => {
            clearTimeout(headerTimer);
            if (cancelled) {
              if (response.body && typeof response.body.getReader === "function") {
                try {
                  response.body.getReader().cancel().catch(() => {});
                } catch (_err) {
                  // Ignore cancel errors.
                }
              }
              done();
              return;
            }
            if (!response.ok) {
              if (response.body && typeof response.body.getReader === "function") {
                try {
                  response.body.getReader().cancel().catch(() => {});
                } catch (_err) {
                  // Ignore cancel errors.
                }
              }
              done();
              return;
            }

            if (response.body && typeof response.body.getReader === "function") {
              reader = response.body.getReader();

              const readNext = (): void => {
                if (cancelled || !reader) {
                  done();
                  return;
                }
                reader.read().then(
                  (result) => {
                    if (cancelled) {
                      done();
                      return;
                    }
                    if (result.done) {
                      done();
                      return;
                    }
                    if (result.value && result.value.byteLength > 0) {
                      options.onBytes(result.value.byteLength);
                    }
                    readNext();
                  },
                  () => {
                    // Other CDN targets can still contribute.
                    done();
                  }
                );
              };

              readNext();
              return;
            }

            response.arrayBuffer().then(
              (buffer) => {
                if (!cancelled && buffer.byteLength > 0) {
                  options.onBytes(buffer.byteLength);
                }
                done();
              },
              () => {
                done();
              }
            );
          })
          .catch(() => {
            // Other CDN targets can still contribute.
            done();
          });
      });
    }
  };
}

export function createXhrTransport(
  XhrCtor?: XhrConstructorLike
): FastSpeedTransport {
  const ResolvedXhr: XhrConstructorLike =
    XhrCtor || (XMLHttpRequest as unknown as XhrConstructorLike);

  return {
    fetchJsonText(
      url: string,
      timeoutMs: number,
      maxBytes: number,
      signal?: AbortSignal
    ): Promise<string> {
      return new Promise<string>((resolve, reject) => {
        if (signal && signal.aborted) {
          reject(createAbortError());
          return;
        }

        const xhr = new ResolvedXhr();
        let settled = false;

        const cleanup = (): void => {
          if (signal) {
            signal.removeEventListener("abort", onAbort);
          }
        };

        const finishResolve = (text: string): void => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(text);
        };

        const finishReject = (err: unknown): void => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(err);
        };

        const onAbort = (): void => {
          try {
            xhr.abort();
          } catch (_err) {
            // Ignore abort errors.
          }
          finishReject(createAbortError());
        };

        if (signal) {
          signal.addEventListener("abort", onAbort, { once: true });
        }

        xhr.open("GET", url, true);
        xhr.withCredentials = false;
        xhr.timeout = timeoutMs;
        xhr.setRequestHeader("Accept", "application/json");

        xhr.onprogress = (ev: ProgressEvent): void => {
          if (ev && ev.loaded > maxBytes) {
            try {
              xhr.abort();
            } catch (_err) {
              // Ignore abort errors.
            }
            finishReject(FastSpeedError.invalidResponse());
          }
        };

        xhr.onload = (): void => {
          if (xhr.status !== 200) {
            finishReject(FastSpeedError.invalidResponse());
            return;
          }
          const text = typeof xhr.responseText === "string" ? xhr.responseText : "";
          if (utf8ByteLength(text) > maxBytes) {
            finishReject(FastSpeedError.invalidResponse());
            return;
          }
          finishResolve(text);
        };

        xhr.onerror = (): void => {
          finishReject(FastSpeedError.invalidResponse());
        };

        xhr.ontimeout = (): void => {
          finishReject(FastSpeedError.invalidResponse());
        };

        xhr.onabort = (): void => {
          if (signal && signal.aborted) {
            finishReject(createAbortError());
          } else {
            finishReject(FastSpeedError.invalidResponse());
          }
        };

        try {
          xhr.send();
        } catch (_err) {
          finishReject(FastSpeedError.invalidResponse());
        }
      });
    },

    streamBytes(url: string, options: StreamBytesOptions): Promise<void> {
      return new Promise<void>((resolve) => {
        const xhr = new ResolvedXhr();
        let finished = false;
        let lastLoaded = 0;

        const done = (): void => {
          if (finished) return;
          finished = true;
          resolve();
        };

        const cancel = (): void => {
          if (finished) return;
          try {
            xhr.abort();
          } catch (_err) {
            // Ignore abort errors.
          }
          done();
        };

        options.registerCancel(cancel);

        xhr.open("GET", url, true);
        xhr.withCredentials = false;
        xhr.timeout = options.timeoutMs;
        xhr.responseType = "text";

        xhr.onprogress = (ev: ProgressEvent): void => {
          if (finished) return;
          if (xhr.readyState >= 2 && xhr.status >= 200 && xhr.status < 300) {
            const loaded = ev && typeof ev.loaded === "number" ? ev.loaded : 0;
            const delta = loaded - lastLoaded;
            if (delta > 0) {
              lastLoaded = loaded;
              options.onBytes(delta);
            }
          }
        };

        xhr.onload = (ev: ProgressEvent): void => {
          if (!finished && xhr.status >= 200 && xhr.status < 300) {
            const loaded =
              ev && typeof ev.loaded === "number" && ev.loaded > 0
                ? ev.loaded
                : typeof xhr.responseText === "string"
                  ? utf8ByteLength(xhr.responseText)
                  : 0;
            const delta = loaded - lastLoaded;
            if (delta > 0) {
              lastLoaded = loaded;
              options.onBytes(delta);
            }
          }
          done();
        };

        xhr.onerror = done;
        xhr.ontimeout = done;
        xhr.onabort = done;

        try {
          xhr.send();
        } catch (_err) {
          done();
        }
      });
    }
  };
}

export function createDefaultTransport(): FastSpeedTransport {
  if (typeof fetch === "function" && typeof AbortController === "function") {
    return createFetchTransport();
  }
  if (typeof XMLHttpRequest === "function") {
    return createXhrTransport();
  }
  throw new Error(
    "No supported HTTP transport found (requires fetch + AbortController or XMLHttpRequest)."
  );
}
