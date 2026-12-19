English | [Türkçe](README.tr.md)

# FastSpeedKit for C# / .NET

Zero-dependency C# / .NET library for measuring internet download speed and throughput against Fast.com CDN targets.

## Targets

- `netstandard2.0` — compatible with .NET Framework, .NET Core, and cross-platform .NET runtimes
- `net8.0` — optimized for modern .NET applications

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

`FastSpeedMonitor` implements `INotifyPropertyChanged` and exposes `StateChanged` for UI / MVVM bindings. Concurrent calls share the active measurement.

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

## License

MIT License — see [LICENSE](../LICENSE).
