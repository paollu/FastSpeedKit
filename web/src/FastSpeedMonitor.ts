import { FastSpeedClient } from "./FastSpeedClient.js";
import { FastSpeedError } from "./FastSpeedError.js";
import { FastSpeedResult } from "./FastSpeedResult.js";

export interface FastSpeedState {
  readonly lastResult: FastSpeedResult | null;
  readonly measuring: boolean;
  readonly failed: boolean;
}

export type FastSpeedStateListener = (state: FastSpeedState) => void;

export class FastSpeedMonitor {
  private static sharedInstance: FastSpeedMonitor | null = null;

  private readonly client: FastSpeedClient;
  private readonly listeners = new Set<FastSpeedStateListener>();
  private currentState: FastSpeedState = {
    lastResult: null,
    measuring: false,
    failed: false
  };
  private activePromise: Promise<FastSpeedResult | null> | null = null;
  private activeController: AbortController | null = null;
  private closed = false;

  constructor(client: FastSpeedClient = new FastSpeedClient()) {
    this.client = client;
  }

  static get shared(): FastSpeedMonitor {
    if (!FastSpeedMonitor.sharedInstance) {
      FastSpeedMonitor.sharedInstance = new FastSpeedMonitor();
    }
    return FastSpeedMonitor.sharedInstance;
  }

  get state(): FastSpeedState {
    return this.currentState;
  }

  get lastResult(): FastSpeedResult | null {
    return this.currentState.lastResult;
  }

  get measuring(): boolean {
    return this.currentState.measuring;
  }

  get failed(): boolean {
    return this.currentState.failed;
  }

  subscribe(listener: FastSpeedStateListener): () => void {
    if (this.closed) {
      return () => {};
    }
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  isLowSpeed(thresholdMbps = 8.0): boolean {
    const result = this.currentState.lastResult;
    if (!result) return false;
    return result.mbps < thresholdMbps;
  }

  measure(durationMs = 3500): Promise<FastSpeedResult | null> {
    return this.measureOrReuse(durationMs, null);
  }

  measureIfStale(
    maxAgeMs = 300_000,
    durationMs = 2500
  ): Promise<FastSpeedResult | null> {
    return this.measureOrReuse(durationMs, maxAgeMs);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.activeController) {
      this.activeController.abort();
      this.activeController = null;
    }
    this.activePromise = null;
    this.currentState = {
      lastResult: this.currentState.lastResult,
      measuring: false,
      failed: this.currentState.failed
    };
    this.listeners.clear();
  }

  private setState(next: FastSpeedState): void {
    this.currentState = next;
    if (this.closed) return;
    const snapshot = Array.from(this.listeners);
    for (let i = 0; i < snapshot.length; i++) {
      snapshot[i](next);
    }
  }

  private measureOrReuse(
    durationMs: number,
    maxAgeMs: number | null
  ): Promise<FastSpeedResult | null> {
    if (this.closed) {
      return Promise.reject(new Error("FastSpeedMonitor has been closed"));
    }

    const previous = this.currentState.lastResult;
    if (maxAgeMs !== null && previous !== null) {
      const age = Date.now() - previous.measuredAtEpochMillis;
      if (age >= 0 && age < maxAgeMs) {
        return Promise.resolve(previous);
      }
    }

    if (this.activePromise) {
      return this.activePromise;
    }

    const controller =
      typeof AbortController !== "undefined" ? new AbortController() : null;
    this.activeController = controller;
    this.setState({
      lastResult: previous,
      measuring: true,
      failed: false
    });

    const promise = this.client
      .measure({
        durationMs,
        signal: controller ? controller.signal : undefined
      })
      .then(
        (result) => {
          if (this.closed) {
            return null;
          }
          this.activePromise = null;
          this.activeController = null;
          this.setState({
            lastResult: result,
            measuring: false,
            failed: false
          });
          return result;
        },
        (error: unknown) => {
          if (this.closed) {
            return null;
          }
          this.activePromise = null;
          this.activeController = null;
          if (error instanceof FastSpeedError) {
            this.setState({
              lastResult: this.currentState.lastResult,
              measuring: false,
              failed: true
            });
            return null;
          }
          if (
            typeof error === "object" &&
            error !== null &&
            (error as { name?: string }).name === "AbortError"
          ) {
            this.setState({
              lastResult: this.currentState.lastResult,
              measuring: false,
              failed: false
            });
            return null;
          }
          this.setState({
            lastResult: this.currentState.lastResult,
            measuring: false,
            failed: true
          });
          throw error;
        }
      );

    this.activePromise = promise;
    return promise;
  }
}
