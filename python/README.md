English | [Türkçe](README.tr.md)

# FastSpeedKit for Python

Zero-dependency Python 3.9+ library for measuring download throughput against Fast.com CDN targets, providing both synchronous and `asyncio` APIs.

## Features

- **Zero dependencies:** Built purely with Python's standard library (`http.client`, `ssl`, `threading`, `asyncio`, `json`)
- **Real Mbps measurement:** Downloads concurrently from Fast.com CDN targets with immediate socket shutdown at the end of the sampling window
- **Sync & async:** `measure()` / `measure_async()` and monitor equivalents
- **Monitor included:** `FastSpeedMonitor` coalesces concurrent measurements, caches with `measure_if_stale()`, detects low speed with `is_low_speed()`, and notifies listeners via `subscribe()`
- **Typed:** Includes PEP 561 `py.typed` marker

## Installation

Install locally from the repository checkout:

```sh
pip install ./python
```

Or run directly with `PYTHONPATH=src`.

## Tests

```sh
cd python
PYTHONPATH=src python3 -m unittest discover -s tests -v
```

To run the live Fast.com endpoint test:

```sh
FASTSPEEDKIT_LIVE=1 PYTHONPATH=src python3 -m unittest discover -s tests -v
```

## Usage

### Synchronous (`FastSpeedClient`)

```python
from fastspeedkit import FastSpeedClient

result = FastSpeedClient().measure(duration_seconds=3.5, max_targets=3)
print(result.formatted())
```

### Async (`asyncio`)

```python
import asyncio
from fastspeedkit import FastSpeedClient

async def main() -> None:
    result = await FastSpeedClient().measure_async(duration_seconds=3.5, max_targets=3)
    print(result.formatted())

asyncio.run(main())
```

### Monitor (`FastSpeedMonitor`)

```python
from fastspeedkit import FastSpeedMonitor

monitor = FastSpeedMonitor.shared()
unsubscribe = monitor.subscribe(
    lambda state: print(state.measuring, state.failed, state.last_result)
)
monitor.measure_if_stale()
print("Low speed:", monitor.is_low_speed(8.0))
unsubscribe()
```

Close monitors you create directly (or use `with FastSpeedMonitor() as monitor:`).

## License

MIT License — see [LICENSE](../LICENSE).
