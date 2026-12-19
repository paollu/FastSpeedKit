from __future__ import annotations

import asyncio
import concurrent.futures
import http.server
import json
import os
import threading
import time
import unittest
import urllib.parse
from typing import Callable

from fastspeedkit import (
    FastSpeedClient,
    FastSpeedError,
    FastSpeedErrorCode,
    FastSpeedMonitor,
    FastSpeedResult,
)


def _start_server(
    handler_fn: Callable[[http.server.BaseHTTPRequestHandler, str], None],
) -> tuple[http.server.ThreadingHTTPServer, str, threading.Thread]:
    base_holder: list[str] = []

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self) -> None:  # noqa: N802
            handler_fn(self, base_holder[0])

        def log_message(self, _format: str, *_args) -> None:
            pass

    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.daemon_threads = True
    port = server.server_address[1]
    base_url = f"http://127.0.0.1:{port}"
    base_holder.append(base_url)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, base_url, thread


def _send_bytes(
    handler: http.server.BaseHTTPRequestHandler,
    status: int,
    content_type: str,
    body: bytes,
) -> None:
    handler.send_response(status)
    handler.send_header("Content-Type", content_type)
    handler.send_header("Content-Length", str(len(body)))
    handler.end_headers()
    handler.wfile.write(body)


class FastSpeedKitTests(unittest.TestCase):
    def test_result_arithmetic_and_formatting(self) -> None:
        self.assertAlmostEqual(FastSpeedResult.calculate_mbps(1_000_000, 1.0), 8.0)
        self.assertEqual(FastSpeedResult.calculate_mbps(100_000, 0.05), 0.0)
        self.assertEqual(FastSpeedResult.calculate_mbps(0, 2.0), 0.0)
        self.assertEqual(FastSpeedResult(0.5, 0, 1.0).formatted("en-US"), "500 Kbit")
        self.assertEqual(FastSpeedResult(8.5, 0, 1.0).formatted("de-DE"), "8,5 Mbit")
        self.assertEqual(FastSpeedResult(1500.0, 0, 1.0).formatted("en-US"), "1.5 Gbit")
        self.assertEqual(FastSpeedResult(42.4, 0, 1.0).formatted("tr-TR"), "42 Mbit")
        self.assertEqual(FastSpeedResult(1250.0, 0, 1.0).formatted("tr-TR"), "1,3 Gbit")
        # Half-up rounding parity (2.5 -> 3, not Python banker's rounding 2).
        self.assertEqual(FastSpeedResult(12.5, 0, 1.0).formatted("en-US"), "13 Mbit")

    def test_measures_multiple_targets(self) -> None:
        lock = threading.Lock()
        discovery_calls = 0
        captured_url_count: list[str] = []

        def handle(handler: http.server.BaseHTTPRequestHandler, base_url: str) -> None:
            nonlocal discovery_calls
            parsed = urllib.parse.urlsplit(handler.path)
            if parsed.path == "/discover":
                qs = urllib.parse.parse_qs(parsed.query)
                with lock:
                    discovery_calls += 1
                    captured_url_count.extend(qs.get("urlCount", []))
                body = json.dumps(
                    {
                        "targets": [
                            {"url": f"{base_url}/stream1"},
                            {"url": f"{base_url}/stream2"},
                        ]
                    }
                ).encode("utf-8")
                _send_bytes(handler, 200, "application/json", body)
                return
            _send_bytes(handler, 200, "application/octet-stream", b"x" * 4096)

        server, base_url, _ = _start_server(handle)
        try:
            client = FastSpeedClient("test", endpoint=f"{base_url}/discover")
            result = client.measure(duration_seconds=0.2, max_targets=2)
            self.assertEqual(captured_url_count, ["2"])
            self.assertEqual(result.bytes_transferred, 8192)
            self.assertGreaterEqual(result.elapsed_seconds, 0.18)
            self.assertEqual(discovery_calls, 1)
        finally:
            server.shutdown()
            server.server_close()

    def test_monitor_coalesces_concurrent_measurements(self) -> None:
        lock = threading.Lock()
        requests = 0

        def handle(handler: http.server.BaseHTTPRequestHandler, base_url: str) -> None:
            nonlocal requests
            with lock:
                requests += 1
            parsed = urllib.parse.urlsplit(handler.path)
            if parsed.path == "/discover":
                body = json.dumps(
                    {"targets": [{"url": f"{base_url}/stream"}]}
                ).encode("utf-8")
                _send_bytes(handler, 200, "application/json", body)
                return
            _send_bytes(handler, 200, "application/octet-stream", b"a" * 4096)

        server, base_url, _ = _start_server(handle)
        try:
            client = FastSpeedClient("test", endpoint=f"{base_url}/discover")
            states: list[tuple[bool, bool, int | None]] = []
            with FastSpeedMonitor(client) as monitor:
                unsubscribe = monitor.subscribe(
                    lambda s: states.append(
                        (
                            s.measuring,
                            s.failed,
                            s.last_result.bytes_transferred
                            if s.last_result is not None
                            else None,
                        )
                    )
                )
                with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
                    f1 = pool.submit(monitor.measure, 0.2)
                    f2 = pool.submit(monitor.measure, 0.2)
                    r1 = f1.result()
                    r2 = f2.result()
                self.assertIsNotNone(r1)
                self.assertEqual(r1.bytes_transferred, 4096)
                self.assertIs(r1, r2)
                self.assertIs(monitor.measure_if_stale(), r1)
                self.assertEqual(requests, 2)
                self.assertEqual(states, [(True, False, None), (False, False, 4096)])
                unsubscribe()
        finally:
            server.shutdown()
            server.server_close()

    def test_distinguishes_discovery_errors_and_empty_targets(self) -> None:
        mode = ["503"]

        def handle(handler: http.server.BaseHTTPRequestHandler, _base_url: str) -> None:
            if mode[0] == "503":
                _send_bytes(handler, 503, "text/plain", b"unavailable")
                return
            if mode[0] == "empty":
                _send_bytes(handler, 200, "application/json", b'{"targets":[]}')
                return
            if mode[0] == "oversized":
                body = json.dumps({"targets": [], "pad": "a" * 70_000}).encode("utf-8")
                _send_bytes(handler, 200, "application/json", body)
                return
            body = json.dumps(
                {
                    "targets": [
                        {"url": "ftp://invalid.example/file"},
                        {"url": "https://user:pass@example.com/file"},
                    ]
                }
            ).encode("utf-8")
            _send_bytes(handler, 200, "application/json", body)

        server, base_url, _ = _start_server(handle)
        try:
            client = FastSpeedClient("test", endpoint=f"{base_url}/discover")

            with self.assertRaises(FastSpeedError) as ctx:
                client.measure(duration_seconds=0.1)
            self.assertEqual(ctx.exception.code, FastSpeedErrorCode.INVALID_RESPONSE)

            mode[0] = "empty"
            with self.assertRaises(FastSpeedError) as ctx:
                client.measure(duration_seconds=0.1)
            self.assertEqual(ctx.exception.code, FastSpeedErrorCode.NO_TARGETS)

            mode[0] = "oversized"
            with self.assertRaises(FastSpeedError) as ctx:
                client.measure(duration_seconds=0.1)
            self.assertEqual(ctx.exception.code, FastSpeedErrorCode.INVALID_RESPONSE)

            mode[0] = "filtered"
            with self.assertRaises(FastSpeedError) as ctx:
                client.measure(duration_seconds=0.1)
            self.assertEqual(ctx.exception.code, FastSpeedErrorCode.NO_TARGETS)
        finally:
            server.shutdown()
            server.server_close()

    def test_finishes_sampling_while_server_is_stalled(self) -> None:
        def handle(handler: http.server.BaseHTTPRequestHandler, base_url: str) -> None:
            parsed = urllib.parse.urlsplit(handler.path)
            if parsed.path == "/discover":
                body = json.dumps(
                    {"targets": [{"url": f"{base_url}/stream"}]}
                ).encode("utf-8")
                _send_bytes(handler, 200, "application/json", body)
                return
            handler.send_response(200)
            handler.send_header("Content-Type", "application/octet-stream")
            handler.send_header("Content-Length", str(16_384))
            handler.end_headers()
            try:
                handler.wfile.write(b"x" * 4096)
                handler.wfile.flush()
                time.sleep(3.0)
                handler.wfile.write(b"x" * 12_288)
                handler.wfile.flush()
            except OSError:
                pass

        server, base_url, _ = _start_server(handle)
        try:
            client = FastSpeedClient("test", endpoint=f"{base_url}/discover")
            result = client.measure(duration_seconds=0.35)
            self.assertEqual(result.bytes_transferred, 4096)
            self.assertLess(result.elapsed_seconds, 2.0)
        finally:
            server.shutdown()
            server.server_close()

    def test_async_wrappers(self) -> None:
        def handle(handler: http.server.BaseHTTPRequestHandler, base_url: str) -> None:
            parsed = urllib.parse.urlsplit(handler.path)
            if parsed.path == "/discover":
                body = json.dumps(
                    {"targets": [{"url": f"{base_url}/stream"}]}
                ).encode("utf-8")
                _send_bytes(handler, 200, "application/json", body)
                return
            _send_bytes(handler, 200, "application/octet-stream", b"z" * 4096)

        server, base_url, _ = _start_server(handle)
        try:
            client = FastSpeedClient("test", endpoint=f"{base_url}/discover")

            async def run() -> None:
                result = await client.measure_async(duration_seconds=0.2, max_targets=1)
                self.assertEqual(result.bytes_transferred, 4096)
                with FastSpeedMonitor(client) as monitor:
                    monitored = await monitor.measure_async(duration_seconds=0.2)
                    self.assertIsNotNone(monitored)
                    self.assertIs(await monitor.measure_if_stale_async(), monitored)

            asyncio.run(run())
        finally:
            server.shutdown()
            server.server_close()

    @unittest.skipUnless(
        os.environ.get("FASTSPEEDKIT_LIVE") == "1",
        "Set FASTSPEEDKIT_LIVE=1 to test live Fast.com endpoint",
    )
    def test_live_fast_endpoint(self) -> None:
        result = FastSpeedClient().measure(duration_seconds=0.9, max_targets=1)
        self.assertGreater(result.bytes_transferred, 0)
        self.assertGreater(result.mbps, 0.0)


if __name__ == "__main__":
    unittest.main()
