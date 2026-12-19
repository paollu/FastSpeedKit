from __future__ import annotations

import asyncio
import concurrent.futures
import threading
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Callable, Optional

from .client import FastSpeedClient
from .errors import FastSpeedError
from .result import FastSpeedResult

StateListener = Callable[["FastSpeedState"], None]


@dataclass(frozen=True)
class FastSpeedState:
    last_result: Optional[FastSpeedResult] = None
    measuring: bool = False
    failed: bool = False


class FastSpeedMonitor:
    _shared_lock = threading.Lock()
    _shared_instance: Optional[FastSpeedMonitor] = None

    def __init__(self, client: Optional[FastSpeedClient] = None) -> None:
        self._client = client if client is not None else FastSpeedClient()
        self._lock = threading.Lock()
        self._state = FastSpeedState()
        self._listeners: list[StateListener] = []
        self._active_future: Optional[
            concurrent.futures.Future[Optional[FastSpeedResult]]
        ] = None
        self._closed = False

    @classmethod
    def shared(cls) -> FastSpeedMonitor:
        with cls._shared_lock:
            if cls._shared_instance is None:
                cls._shared_instance = cls()
            return cls._shared_instance

    @property
    def state(self) -> FastSpeedState:
        with self._lock:
            return self._state

    @property
    def last_result(self) -> Optional[FastSpeedResult]:
        return self.state.last_result

    @property
    def measuring(self) -> bool:
        return self.state.measuring

    @property
    def failed(self) -> bool:
        return self.state.failed

    def subscribe(self, listener: StateListener) -> Callable[[], None]:
        with self._lock:
            if self._closed:
                return lambda: None
            self._listeners.append(listener)

        def unsubscribe() -> None:
            with self._lock:
                try:
                    self._listeners.remove(listener)
                except ValueError:
                    pass

        return unsubscribe

    def is_low_speed(self, threshold_mbps: float = 8.0) -> bool:
        result = self.last_result
        return result is not None and result.mbps < threshold_mbps

    def measure(self, duration_seconds: float = 3.5) -> Optional[FastSpeedResult]:
        return self._measure_or_reuse(duration_seconds, None)

    def measure_if_stale(
        self, max_age_seconds: float = 300.0, duration_seconds: float = 2.5
    ) -> Optional[FastSpeedResult]:
        return self._measure_or_reuse(duration_seconds, max_age_seconds)

    async def measure_async(
        self, duration_seconds: float = 3.5
    ) -> Optional[FastSpeedResult]:
        return await asyncio.to_thread(self.measure, duration_seconds)

    async def measure_if_stale_async(
        self, max_age_seconds: float = 300.0, duration_seconds: float = 2.5
    ) -> Optional[FastSpeedResult]:
        return await asyncio.to_thread(
            self.measure_if_stale, max_age_seconds, duration_seconds
        )

    def close(self) -> None:
        with self._lock:
            if self._closed:
                return
            self._closed = True
            self._listeners.clear()
            self._state = FastSpeedState(
                last_result=self._state.last_result,
                measuring=False,
                failed=self._state.failed,
            )

    def __enter__(self) -> FastSpeedMonitor:
        return self

    def __exit__(self, _exc_type, _exc, _tb) -> None:
        self.close()

    def _notify(self, state: FastSpeedState, listeners: list[StateListener]) -> None:
        for listener in listeners:
            listener(state)

    def _measure_or_reuse(
        self, duration_seconds: float, max_age_seconds: Optional[float]
    ) -> Optional[FastSpeedResult]:
        with self._lock:
            if self._closed:
                raise RuntimeError("FastSpeedMonitor has been closed")

            previous = self._state.last_result
            if max_age_seconds is not None and previous is not None:
                age = (datetime.now(timezone.utc) - previous.measured_at).total_seconds()
                if 0.0 <= age < max_age_seconds:
                    return previous

            if self._active_future is not None:
                future = self._active_future
                is_owner = False
            else:
                future = concurrent.futures.Future()
                self._active_future = future
                is_owner = True
                start_state = FastSpeedState(
                    last_result=previous, measuring=True, failed=False
                )
                self._state = start_state
                start_listeners = list(self._listeners)

        if not is_owner:
            return future.result()

        self._notify(start_state, start_listeners)

        result: Optional[FastSpeedResult] = None
        failed = False
        unexpected_exc: Optional[BaseException] = None

        try:
            result = self._client.measure(duration_seconds)
        except FastSpeedError:
            failed = True
        except BaseException as exc:
            failed = True
            unexpected_exc = exc

        with self._lock:
            if self._active_future is future:
                self._active_future = None
            next_state = FastSpeedState(
                last_result=result if result is not None else previous,
                measuring=False,
                failed=failed,
            )
            self._state = next_state
            listeners = [] if self._closed else list(self._listeners)

        if unexpected_exc is not None:
            future.set_exception(unexpected_exc)
            self._notify(next_state, listeners)
            raise unexpected_exc

        future.set_result(result)
        self._notify(next_state, listeners)
        return result
