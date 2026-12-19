from __future__ import annotations

import asyncio
import http.client
import json
import math
import socket
import ssl
import threading
import time
import urllib.parse
from typing import Optional

from .errors import FastSpeedError
from .result import FastSpeedResult

DEFAULT_TOKEN = "YXNkZmFzZGxmbnNkYWZoYXNkZmhrYWxm"
DEFAULT_ENDPOINT = "https://api.fast.com/netflix/speedtest/v2"
DISCOVERY_TIMEOUT_SECONDS = 8.0
MAX_DISCOVERY_BYTES = 64 * 1024
_MAX_REDIRECTS = 5
_READ_CHUNK_BYTES = 32 * 1024


def _build_connection(
    parsed: urllib.parse.SplitResult,
    timeout: float,
    ssl_context: ssl.SSLContext,
) -> http.client.HTTPConnection:
    host = parsed.hostname
    if not host:
        raise ValueError("Missing hostname")
    scheme = parsed.scheme.lower()
    if scheme == "https":
        port = parsed.port or 443
        return http.client.HTTPSConnection(
            host, port=port, timeout=timeout, context=ssl_context
        )
    if scheme == "http":
        port = parsed.port or 80
        return http.client.HTTPConnection(host, port=port, timeout=timeout)
    raise ValueError(f"Unsupported scheme: {scheme}")


def _request_path(parsed: urllib.parse.SplitResult) -> str:
    path = parsed.path or "/"
    if parsed.query:
        return f"{path}?{parsed.query}"
    return path


def _safe_close_connection(conn: http.client.HTTPConnection) -> None:
    sock = getattr(conn, "sock", None)
    if sock is not None:
        try:
            sock.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass
    try:
        conn.close()
    except OSError:
        pass


def _is_valid_target(raw_url: str, endpoint_is_https: bool) -> Optional[str]:
    try:
        parsed = urllib.parse.urlsplit(raw_url)
    except ValueError:
        return None
    scheme = parsed.scheme.lower()
    if scheme not in ("http", "https"):
        return None
    if not parsed.hostname:
        return None
    if parsed.username is not None or parsed.password is not None:
        return None
    if endpoint_is_https and scheme != "https":
        return None
    return urllib.parse.urlunsplit(parsed)


class FastSpeedClient:
    def __init__(
        self,
        token: str = DEFAULT_TOKEN,
        *,
        endpoint: str = DEFAULT_ENDPOINT,
        ssl_context: Optional[ssl.SSLContext] = None,
    ) -> None:
        self._token = token
        self._endpoint = endpoint
        self._ssl_context = (
            ssl_context if ssl_context is not None else ssl.create_default_context()
        )

    def measure(
        self, duration_seconds: float = 3.5, max_targets: int = 3
    ) -> FastSpeedResult:
        if (
            not math.isfinite(duration_seconds)
            or duration_seconds < 0.001
            or duration_seconds > 60.0
        ):
            raise ValueError("duration_seconds must be between 0.001 and 60.0")

        count = max(1, min(5, int(max_targets)))
        targets = self._fetch_targets(count)
        if not targets:
            raise FastSpeedError.no_targets()

        lock = threading.Lock()
        active_conns: list[http.client.HTTPConnection] = []
        stop_event = threading.Event()
        total_bytes = 0
        started = time.monotonic()
        deadline = started + duration_seconds

        def add_bytes(n: int) -> None:
            nonlocal total_bytes
            with lock:
                if not stop_event.is_set() and time.monotonic() < deadline:
                    total_bytes += n

        def worker(target_url: str) -> None:
            current_url = target_url
            for _ in range(_MAX_REDIRECTS + 1):
                if stop_event.is_set() or time.monotonic() >= deadline:
                    return
                conn: Optional[http.client.HTTPConnection] = None
                try:
                    parsed = urllib.parse.urlsplit(current_url)
                    conn = _build_connection(
                        parsed, DISCOVERY_TIMEOUT_SECONDS, self._ssl_context
                    )
                    with lock:
                        if stop_event.is_set():
                            _safe_close_connection(conn)
                            return
                        active_conns.append(conn)

                    conn.request(
                        "GET",
                        _request_path(parsed),
                        headers={"Cache-Control": "no-store"},
                    )
                    response = conn.getresponse()

                    if response.status in (301, 302, 303, 307, 308):
                        location = response.getheader("Location")
                        _safe_close_connection(conn)
                        if not location:
                            return
                        next_url = urllib.parse.urljoin(current_url, location)
                        if (
                            parsed.scheme.lower() == "https"
                            and urllib.parse.urlsplit(next_url).scheme.lower()
                            != "https"
                        ):
                            return
                        current_url = next_url
                        continue

                    if not (200 <= response.status < 300):
                        return

                    while not stop_event.is_set() and time.monotonic() < deadline:
                        chunk = response.read1(_READ_CHUNK_BYTES)
                        if not chunk:
                            break
                        add_bytes(len(chunk))
                    return
                except (OSError, http.client.HTTPException, ValueError):
                    # Other CDN targets can still contribute.
                    return
                finally:
                    if conn is not None:
                        with lock:
                            try:
                                active_conns.remove(conn)
                            except ValueError:
                                pass
                        _safe_close_connection(conn)

        threads = [
            threading.Thread(target=worker, args=(target,), daemon=True)
            for target in targets
        ]
        for thread in threads:
            thread.start()

        stop_event.wait(duration_seconds)
        with lock:
            stop_event.set()
            conns_to_close = list(active_conns)
            active_conns.clear()

        for conn in conns_to_close:
            _safe_close_connection(conn)

        elapsed_seconds = time.monotonic() - started
        with lock:
            transferred = total_bytes

        if transferred <= 0:
            raise FastSpeedError.failed()

        mbps = FastSpeedResult.calculate_mbps(transferred, elapsed_seconds)
        return FastSpeedResult(
            mbps=mbps,
            bytes_transferred=transferred,
            elapsed_seconds=elapsed_seconds,
        )

    async def measure_async(
        self, duration_seconds: float = 3.5, max_targets: int = 3
    ) -> FastSpeedResult:
        return await asyncio.to_thread(self.measure, duration_seconds, max_targets)

    def _fetch_targets(self, count: int) -> list[str]:
        endpoint_parsed = urllib.parse.urlsplit(self._endpoint)
        endpoint_is_https = endpoint_parsed.scheme.lower() == "https"
        query_items = urllib.parse.parse_qsl(
            endpoint_parsed.query, keep_blank_values=True
        )
        query_items.extend(
            [
                ("https", "true" if endpoint_is_https else "false"),
                ("token", self._token),
                ("urlCount", str(count)),
            ]
        )
        discovery_url = urllib.parse.urlunsplit(
            (
                endpoint_parsed.scheme,
                endpoint_parsed.netloc,
                endpoint_parsed.path,
                urllib.parse.urlencode(query_items),
                endpoint_parsed.fragment,
            )
        )

        current_url = discovery_url
        body_bytes = b""
        for _ in range(_MAX_REDIRECTS + 1):
            parsed = urllib.parse.urlsplit(current_url)
            conn: Optional[http.client.HTTPConnection] = None
            try:
                conn = _build_connection(
                    parsed, DISCOVERY_TIMEOUT_SECONDS, self._ssl_context
                )
                conn.request(
                    "GET",
                    _request_path(parsed),
                    headers={
                        "Accept": "application/json",
                        "Cache-Control": "no-store",
                    },
                )
                response = conn.getresponse()

                if response.status in (301, 302, 303, 307, 308):
                    location = response.getheader("Location")
                    if not location:
                        raise FastSpeedError.invalid_response()
                    next_url = urllib.parse.urljoin(current_url, location)
                    if (
                        endpoint_is_https
                        and urllib.parse.urlsplit(next_url).scheme.lower() != "https"
                    ):
                        raise FastSpeedError.invalid_response()
                    current_url = next_url
                    continue

                if response.status != 200:
                    raise FastSpeedError.invalid_response()

                buf = bytearray()
                while True:
                    chunk = response.read(4096)
                    if not chunk:
                        break
                    buf.extend(chunk)
                    if len(buf) > MAX_DISCOVERY_BYTES:
                        raise FastSpeedError.invalid_response()
                body_bytes = bytes(buf)
                break
            except FastSpeedError:
                raise
            except (OSError, http.client.HTTPException, ValueError) as exc:
                raise FastSpeedError.invalid_response() from exc
            finally:
                if conn is not None:
                    _safe_close_connection(conn)
        else:
            raise FastSpeedError.invalid_response()

        try:
            payload = json.loads(body_bytes.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise FastSpeedError.invalid_response() from exc

        if not isinstance(payload, dict) or not isinstance(
            payload.get("targets"), list
        ):
            raise FastSpeedError.invalid_response()

        unique: list[str] = []
        seen: set[str] = set()
        for entry in payload["targets"]:
            if len(unique) >= count:
                break
            if not isinstance(entry, dict):
                continue
            raw_url = entry.get("url")
            if not isinstance(raw_url, str):
                continue
            validated = _is_valid_target(raw_url, endpoint_is_https)
            if validated is not None and validated not in seen:
                seen.add(validated)
                unique.append(validated)

        return unique
