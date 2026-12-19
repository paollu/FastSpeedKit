using System;
using System.ComponentModel;
using System.Threading;
using System.Threading.Tasks;

namespace FastSpeedKit
{
    public sealed class FastSpeedState
    {
        public FastSpeedResult? LastResult { get; }
        public bool Measuring { get; }
        public bool Failed { get; }

        public FastSpeedState(
            FastSpeedResult? lastResult = null,
            bool measuring = false,
            bool failed = false)
        {
            LastResult = lastResult;
            Measuring = measuring;
            Failed = failed;
        }
    }

    public sealed class FastSpeedMonitor : INotifyPropertyChanged, IDisposable
    {
        private static readonly Lazy<FastSpeedMonitor> SharedInstance =
            new Lazy<FastSpeedMonitor>(() => new FastSpeedMonitor());

        public static FastSpeedMonitor Shared => SharedInstance.Value;

        private readonly FastSpeedClient _client;
        private readonly SemaphoreSlim _semaphore = new SemaphoreSlim(1, 1);
        private FastSpeedState _state = new FastSpeedState();
        private Task<FastSpeedResult?>? _activeTask;
        private CancellationTokenSource? _activeCts;
        private bool _disposed;

        public event PropertyChangedEventHandler? PropertyChanged;
        public event EventHandler<FastSpeedState>? StateChanged;

        public FastSpeedMonitor(FastSpeedClient? client = null)
        {
            _client = client ?? new FastSpeedClient();
        }

        public FastSpeedState State => Volatile.Read(ref _state);
        public FastSpeedResult? LastResult => State.LastResult;
        public bool Measuring => State.Measuring;
        public bool Failed => State.Failed;

        public bool IsLowSpeed(double thresholdMbps = 8.0)
        {
            var result = State.LastResult;
            return result != null && result.Mbps < thresholdMbps;
        }

        public Task<FastSpeedResult?> MeasureAsync(
            TimeSpan? duration = null,
            CancellationToken cancellationToken = default)
        {
            return MeasureOrReuseAsync(duration ?? TimeSpan.FromMilliseconds(3500), null, cancellationToken);
        }

        public Task<FastSpeedResult?> MeasureIfStaleAsync(
            TimeSpan? maxAge = null,
            TimeSpan? duration = null,
            CancellationToken cancellationToken = default)
        {
            return MeasureOrReuseAsync(
                duration ?? TimeSpan.FromMilliseconds(2500),
                maxAge ?? TimeSpan.FromMinutes(5),
                cancellationToken);
        }

        private async Task<FastSpeedResult?> MeasureOrReuseAsync(
            TimeSpan duration,
            TimeSpan? maxAge,
            CancellationToken cancellationToken)
        {
            Task<FastSpeedResult?> taskToAwait;
            FastSpeedState? stateToNotify = null;

            await _semaphore.WaitAsync(cancellationToken).ConfigureAwait(false);
            try
            {
                if (_disposed)
                {
                    throw new ObjectDisposedException(nameof(FastSpeedMonitor));
                }

                var previous = _state.LastResult;
                if (maxAge.HasValue && previous != null)
                {
                    var age = DateTimeOffset.UtcNow - previous.MeasuredAt;
                    if (age >= TimeSpan.Zero && age < maxAge.Value)
                    {
                        return previous;
                    }
                }

                if (_activeTask != null)
                {
                    taskToAwait = _activeTask;
                }
                else
                {
                    var cts = new CancellationTokenSource();
                    _activeCts = cts;
                    stateToNotify = new FastSpeedState(previous, measuring: true, failed: false);
                    Volatile.Write(ref _state, stateToNotify);
                    taskToAwait = RunMeasurementAsync(duration, previous, cts);
                    _activeTask = taskToAwait;
                }
            }
            finally
            {
                _semaphore.Release();
            }

            if (stateToNotify != null)
            {
                RaiseStateChanged(stateToNotify);
            }

            return await taskToAwait.ConfigureAwait(false);
        }

        private async Task<FastSpeedResult?> RunMeasurementAsync(
            TimeSpan duration,
            FastSpeedResult? previous,
            CancellationTokenSource cts)
        {
            FastSpeedResult? result = null;
            var failed = false;
            var cancelled = false;

            try
            {
                result = await _client.MeasureAsync(duration, 3, cts.Token).ConfigureAwait(false);
            }
            catch (FastSpeedError)
            {
                failed = true;
            }
            catch (OperationCanceledException)
            {
                cancelled = true;
            }

            FastSpeedState nextState;
            var shouldNotify = false;

            await _semaphore.WaitAsync().ConfigureAwait(false);
            try
            {
                if (ReferenceEquals(_activeCts, cts))
                {
                    _activeCts = null;
                    _activeTask = null;
                }

                if (_disposed)
                {
                    nextState = new FastSpeedState(result ?? previous, measuring: false, failed: failed);
                    Volatile.Write(ref _state, nextState);
                }
                else if (cancelled)
                {
                    nextState = new FastSpeedState(_state.LastResult, measuring: false, failed: false);
                    Volatile.Write(ref _state, nextState);
                    shouldNotify = true;
                }
                else
                {
                    nextState = new FastSpeedState(result ?? previous, measuring: false, failed: failed);
                    Volatile.Write(ref _state, nextState);
                    shouldNotify = true;
                }
            }
            finally
            {
                _semaphore.Release();
                cts.Dispose();
            }

            if (shouldNotify)
            {
                RaiseStateChanged(nextState);
            }

            return result;
        }

        private void RaiseStateChanged(FastSpeedState state)
        {
            StateChanged?.Invoke(this, state);
            var handler = PropertyChanged;
            if (handler != null)
            {
                handler(this, new PropertyChangedEventArgs(nameof(State)));
                handler(this, new PropertyChangedEventArgs(nameof(LastResult)));
                handler(this, new PropertyChangedEventArgs(nameof(Measuring)));
                handler(this, new PropertyChangedEventArgs(nameof(Failed)));
            }
        }

        public void Dispose()
        {
            CancellationTokenSource? ctsToCancel = null;
            FastSpeedState? stateToNotify = null;

            _semaphore.Wait();
            try
            {
                if (_disposed)
                {
                    return;
                }
                _disposed = true;
                ctsToCancel = _activeCts;
                _activeCts = null;
                _activeTask = null;
                stateToNotify = new FastSpeedState(_state.LastResult, measuring: false, failed: _state.Failed);
                Volatile.Write(ref _state, stateToNotify);
            }
            finally
            {
                _semaphore.Release();
            }

            try
            {
                ctsToCancel?.Cancel();
            }
            catch (ObjectDisposedException)
            {
                // Ignore race with RunMeasurementAsync disposal.
            }

            if (stateToNotify != null)
            {
                RaiseStateChanged(stateToNotify);
            }
        }
    }
}
