[English](README.md) | Türkçe

# .NET için FastSpeedKit (Samsung Tizen .NET)

**Samsung Tizen .NET** (Tizen 4.0–9.0+) ve genel .NET uygulamalarında Fast.com CDN hedefleri üzerinden indirme hızını ölçen, harici bağımlılığı olmayan C# / .NET kütüphanesi.

## Hedefler

- `netstandard2.0` — **Tizen .NET 4.0–7.0+** (NUI / Xamarin.Forms) ve .NET Framework / .NET Core uyumlu
- `net8.0` — **Tizen .NET 8.0/9.0+** ve modern .NET uygulamaları için optimize edilmiş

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

## Samsung Tizen .NET Notları

`tizen-manifest.xml` dosyanızda internet iznini tanımlayın:

```xml
<privileges>
    <privilege>http://tizen.org/privilege/internet</privilege>
</privileges>
```

## Lisans

MIT Lisansı — ayrıntılar için [LICENSE](../LICENSE) dosyasına bakın.
