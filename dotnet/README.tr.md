[English](README.md) | Türkçe

# C# / .NET için FastSpeedKit

Fast.com CDN hedefleri üzerinden internet indirme hızını ölçen, harici bağımlılığı olmayan C# / .NET kütüphanesi.

## Hedefler

- `netstandard2.0` — .NET Framework, .NET Core ve çapraz platform .NET ortamlarıyla uyumlu
- `net8.0` — modern .NET uygulamaları için optimize edilmiş

Hiçbir üçüncü parti NuGet paketi gerektirmez (`netstandard2.0` üzerinde `DataContractJsonSerializer`, `net8.0+` üzerinde `System.Text.Json` kullanır).

## Derleme ve Test

.NET 8 SDK ile:

```sh
dotnet build FastSpeedKit.sln
dotnet test FastSpeedKit.sln
```

Canlı Fast.com testi için:

```sh
FASTSPEEDKIT_LIVE=1 dotnet test FastSpeedKit.sln --filter LiveFastEndpoint
```

## Kullanım

```csharp
using System;
using System.Globalization;
using FastSpeedKit;

var result = await new FastSpeedClient().MeasureAsync(TimeSpan.FromMilliseconds(3500), maxTargets: 3);
Console.WriteLine(result.Formatted(CultureInfo.GetCultureInfo("tr-TR")));

var monitor = FastSpeedMonitor.Shared;
monitor.StateChanged += (sender, state) =>
{
    Console.WriteLine($"Measuring={state.Measuring} Failed={state.Failed} Speed={state.LastResult?.Formatted()}");
};

await monitor.MeasureIfStaleAsync();
```

## Lisans

MIT Lisansı — ayrıntılar için [LICENSE](../LICENSE) dosyasına bakın.
