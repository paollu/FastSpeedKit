[English](README.md) | Türkçe

# Python için FastSpeedKit

Python 3.9+ için Fast.com CDN hedefleri üzerinden indirme hızını ölçen, harici bağımlılığı olmayan (senkron ve `asyncio` destekli) kütüphane.

## Özellikler

- **Sıfır bağımlılık:** Yalnızca Python standart kütüphanesi (`http.client`, `ssl`, `threading`, `asyncio`, `json`)
- **Gerçek Mbps ölçümü:** Fast.com CDN hedeflerinden eşzamanlı indirir; ölçüm süresi dolduğunda takılı soketleri hemen kapatır
- **Senkron ve asenkron:** `measure()` / `measure_async()`
- **`FastSpeedMonitor`:** Eşzamanlı ölçümleri birleştirir, `measure_if_stale()`, `is_low_speed()` ve `subscribe()` desteği sunar

## Kurulum

Yerel kurulum için:

```sh
pip install ./python
```

Veya doğrudan `PYTHONPATH=src` ile kullanın.

## Test

```sh
cd python
PYTHONPATH=src python3 -m unittest discover -s tests -v
```

Canlı Fast.com testi için:

```sh
FASTSPEEDKIT_LIVE=1 PYTHONPATH=src python3 -m unittest discover -s tests -v
```

## Kullanım

```python
from fastspeedkit import FastSpeedClient, FastSpeedMonitor

result = FastSpeedClient().measure(duration_seconds=3.5, max_targets=3)
print(result.formatted("tr-TR"))

monitor = FastSpeedMonitor.shared()
monitor.measure_if_stale()
print("Düşük hız:", monitor.is_low_speed(8.0))
```

## Lisans

MIT Lisansı — ayrıntılar için [LICENSE](../LICENSE) dosyasına bakın.
