English | [Türkçe](README.tr.md)

# FastSpeedKit for .NET (Samsung Tizen .NET)

Zero-dependency C# / .NET library for measuring download throughput against Fast.com CDN targets on **Samsung Tizen .NET** (Tizen 4.0–9.0+) and general .NET applications.

## Targets

- `netstandard2.0` — compatible with **Tizen .NET 4.0–7.0+** (NUI / Xamarin.Forms) and .NET Framework / .NET Core
- `net8.0` — optimized for **Tizen .NET 8.0/9.0+** and modern .NET apps

Uses zero external NuGet packages (`DataContractJsonSerializer` on `netstandard2.0`, `System.Text.Json` on `net8.0+`).

## Build & Test

Requires the .NET 8 SDK:

```sh
dotnet build FastSpeedKit.sln
dotnet test FastSpeedKit.sln
```

To run the live Fast.com endpoint test:

```sh
FASTSPEEDKIT_LIVE=1 dotnet test FastSpeedKit.sln --filter LiveFastEndpoint
```

## Usage

### One-shot measurement (`FastSpeedClient`)

```csharp
using System;
using FastSpeedKit;

var client = new FastSpeedClient();
var result = await client.MeasureAsync(TimeSpan.FromMilliseconds(3500), maxTargets: 3);
Console.WriteLine(result.Formatted());
```

### Observable monitor (`FastSpeedMonitor`)

`FastSpeedMonitor` implements `INotifyPropertyChanged` and exposes `StateChanged` for NUI / MVVM bindings. Concurrent calls share the active measurement.

```csharp
using System;
using FastSpeedKit;

var monitor = FastSpeedMonitor.Shared;
monitor.StateChanged += (sender, state) =>
{
    Console.WriteLine($"Measuring={state.Measuring} Failed={state.Failed} Speed={state.LastResult?.Formatted()}");
};

await monitor.MeasureIfStaleAsync();
Console.WriteLine($"Low speed: {monitor.IsLowSpeed(8.0)}");
```

Dispose monitors that you create directly when they are no longer needed.

## Samsung Tizen .NET Notes

Ensure `tizen-manifest.xml` declares the internet privilege:

```xml
<privileges>
    <privilege>http://tizen.org/privilege/internet</privilege>
</privileges>
```

## License

MIT License — see [LICENSE](../LICENSE).
