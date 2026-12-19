using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Runtime.CompilerServices;
using System.Runtime.Serialization;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
#if NET8_0_OR_GREATER
using System.Text.Json;
#else
using System.Runtime.Serialization.Json;
#endif

[assembly: InternalsVisibleTo("FastSpeedKit.Tests")]

namespace FastSpeedKit
{
    public sealed class FastSpeedClient
    {
        public const string DefaultToken = "YXNkZmFzZGxmbnNkYWZoYXNkZmhrYWxm";
        private const int DiscoveryTimeoutSeconds = 8;
        private const int MaxDiscoveryBytes = 64 * 1024;
        private static readonly Uri DefaultEndpoint = new Uri("https://api.fast.com/netflix/speedtest/v2");
        private static readonly HttpClient SharedHttpClient = CreateDefaultHttpClient();

        private readonly string _token;
        private readonly Uri _endpoint;
        private readonly HttpClient _httpClient;

        public FastSpeedClient(string token = DefaultToken)
            : this(token, DefaultEndpoint, SharedHttpClient)
        {
        }

        internal FastSpeedClient(string token, Uri endpoint, HttpClient httpClient)
        {
            _token = token ?? throw new ArgumentNullException(nameof(token));
            _endpoint = endpoint ?? throw new ArgumentNullException(nameof(endpoint));
            _httpClient = httpClient ?? throw new ArgumentNullException(nameof(httpClient));
        }

        public async Task<FastSpeedResult> MeasureAsync(
            TimeSpan? duration = null,
            int maxTargets = 3,
            CancellationToken cancellationToken = default)
        {
            var effectiveDuration = duration ?? TimeSpan.FromMilliseconds(3500);
            if (effectiveDuration < TimeSpan.FromMilliseconds(1) || effectiveDuration > TimeSpan.FromSeconds(60))
            {
                throw new ArgumentOutOfRangeException(
                    nameof(duration),
                    "duration must be between 1 ms and 60 seconds");
            }

            var clampedTargets = Math.Max(1, Math.Min(5, maxTargets));
            var targets = await FetchTargetsAsync(clampedTargets, cancellationToken).ConfigureAwait(false);
            if (targets.Count == 0)
            {
                throw FastSpeedError.NoTargets();
            }

            long totalBytes = 0;
            var stopwatch = Stopwatch.StartNew();

            using (var sampleCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken))
            {
                var downloadTasks = new List<Task>(targets.Count);
                foreach (var target in targets)
                {
                    downloadTasks.Add(
                        DownloadTargetAsync(
                            target,
                            effectiveDuration,
                            stopwatch,
                            bytes => Interlocked.Add(ref totalBytes, bytes),
                            sampleCts.Token));
                }

                try
                {
                    await Task.Delay(effectiveDuration, cancellationToken).ConfigureAwait(false);
                }
                catch (OperationCanceledException)
                {
                    sampleCts.Cancel();
                    throw;
                }

                sampleCts.Cancel();
                stopwatch.Stop();

                // Do not block the caller if a stalled server delays unwinding its socket.
                _ = Task.WhenAll(downloadTasks).ContinueWith(
                    static t => { _ = t.Exception; },
                    CancellationToken.None,
                    TaskContinuationOptions.OnlyOnFaulted | TaskContinuationOptions.ExecuteSynchronously,
                    TaskScheduler.Default);
            }

            var elapsedSeconds = stopwatch.Elapsed.TotalSeconds;
            var transferred = Interlocked.Read(ref totalBytes);
            if (transferred <= 0)
            {
                throw FastSpeedError.Failed();
            }

            var mbps = FastSpeedResult.CalculateMbps(transferred, elapsedSeconds);
            return new FastSpeedResult(mbps, transferred, elapsedSeconds);
        }

        private async Task DownloadTargetAsync(
            Uri target,
            TimeSpan duration,
            Stopwatch stopwatch,
            Action<long> onBytes,
            CancellationToken cancellationToken)
        {
            using (var request = new HttpRequestMessage(HttpMethod.Get, target))
            {
                request.Headers.CacheControl = new CacheControlHeaderValue
                {
                    NoCache = true,
                    NoStore = true
                };

                HttpResponseMessage? response = null;
                try
                {
                    response = await _httpClient
                        .SendAsync(request, HttpCompletionOption.ResponseHeadersRead, cancellationToken)
                        .ConfigureAwait(false);

                    if (!response.IsSuccessStatusCode)
                    {
                        return;
                    }

                    using (cancellationToken.Register(() =>
                    {
                        try
                        {
                            response?.Dispose();
                        }
                        catch
                        {
                            // Ignore disposal races on cancellation.
                        }
                    }))
                    {
#if NET8_0_OR_GREATER
                        using (var stream = await response.Content.ReadAsStreamAsync(cancellationToken).ConfigureAwait(false))
#else
                        using (var stream = await response.Content.ReadAsStreamAsync().ConfigureAwait(false))
#endif
                        {
                            var buffer = new byte[32 * 1024];
                            while (!cancellationToken.IsCancellationRequested && stopwatch.Elapsed < duration)
                            {
                                var read = await stream.ReadAsync(buffer, 0, buffer.Length, cancellationToken).ConfigureAwait(false);
                                if (read <= 0)
                                {
                                    break;
                                }
                                if (!cancellationToken.IsCancellationRequested && stopwatch.Elapsed < duration)
                                {
                                    onBytes(read);
                                }
                            }
                        }
                    }
                }
                catch (OperationCanceledException)
                {
                    // Expected at the end of the sampling window.
                }
                catch (ObjectDisposedException)
                {
                    // Expected when cancelling a stalled response stream.
                }
                catch (IOException)
                {
                    // Other CDN targets can still contribute.
                }
                catch (HttpRequestException)
                {
                    // Other CDN targets can still contribute.
                }
                finally
                {
                    try
                    {
                        response?.Dispose();
                    }
                    catch
                    {
                        // Ignore cleanup exceptions.
                    }
                }
            }
        }

        private async Task<List<Uri>> FetchTargetsAsync(int count, CancellationToken cancellationToken)
        {
            var endpointIsHttps = string.Equals(_endpoint.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase);
            var builder = new UriBuilder(_endpoint);
            var separator = string.IsNullOrEmpty(builder.Query) ? string.Empty : builder.Query.TrimStart('?') + "&";
            builder.Query = separator
                + "https=" + (endpointIsHttps ? "true" : "false")
                + "&token=" + Uri.EscapeDataString(_token)
                + "&urlCount=" + count.ToString(System.Globalization.CultureInfo.InvariantCulture);

            string jsonText;
            using (var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken))
            {
                timeoutCts.CancelAfter(TimeSpan.FromSeconds(DiscoveryTimeoutSeconds));
                using (var request = new HttpRequestMessage(HttpMethod.Get, builder.Uri))
                {
                    request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
                    request.Headers.CacheControl = new CacheControlHeaderValue
                    {
                        NoCache = true,
                        NoStore = true
                    };

                    try
                    {
                        using (var response = await _httpClient
                            .SendAsync(request, HttpCompletionOption.ResponseHeadersRead, timeoutCts.Token)
                            .ConfigureAwait(false))
                        {
                            if (response.StatusCode != HttpStatusCode.OK)
                            {
                                throw FastSpeedError.InvalidResponse();
                            }

                            jsonText = await ReadBoundedUtf8Async(response.Content, MaxDiscoveryBytes, timeoutCts.Token)
                                .ConfigureAwait(false);
                        }
                    }
                    catch (FastSpeedError)
                    {
                        throw;
                    }
                    catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
                    {
                        throw;
                    }
                    catch (Exception)
                    {
                        throw FastSpeedError.InvalidResponse();
                    }
                }
            }

            return ParseTargets(jsonText, endpointIsHttps, count);
        }

        private static async Task<string> ReadBoundedUtf8Async(
            HttpContent content,
            int maxBytes,
            CancellationToken cancellationToken)
        {
#if NET8_0_OR_GREATER
            using (var stream = await content.ReadAsStreamAsync(cancellationToken).ConfigureAwait(false))
#else
            using (var stream = await content.ReadAsStreamAsync().ConfigureAwait(false))
#endif
            using (var memory = new MemoryStream())
            {
                var buffer = new byte[4096];
                var total = 0;
                while (true)
                {
                    var remaining = (maxBytes + 1) - total;
                    if (remaining <= 0)
                    {
                        throw FastSpeedError.InvalidResponse();
                    }
                    var toRead = Math.Min(buffer.Length, remaining);
                    var read = await stream.ReadAsync(buffer, 0, toRead, cancellationToken).ConfigureAwait(false);
                    if (read <= 0)
                    {
                        break;
                    }
                    total += read;
                    if (total > maxBytes)
                    {
                        throw FastSpeedError.InvalidResponse();
                    }
                    memory.Write(buffer, 0, read);
                }

                return Encoding.UTF8.GetString(memory.ToArray());
            }
        }

        private static List<Uri> ParseTargets(string jsonText, bool endpointIsHttps, int count)
        {
            var rawUrls = new List<string?>();

#if NET8_0_OR_GREATER
            try
            {
                using (var document = JsonDocument.Parse(jsonText))
                {
                    if (document.RootElement.ValueKind != JsonValueKind.Object
                        || !document.RootElement.TryGetProperty("targets", out var targetsElement)
                        || targetsElement.ValueKind != JsonValueKind.Array)
                    {
                        throw FastSpeedError.InvalidResponse();
                    }

                    foreach (var entry in targetsElement.EnumerateArray())
                    {
                        if (entry.ValueKind == JsonValueKind.Object
                            && entry.TryGetProperty("url", out var urlElement)
                            && urlElement.ValueKind == JsonValueKind.String)
                        {
                            rawUrls.Add(urlElement.GetString());
                        }
                    }
                }
            }
            catch (FastSpeedError)
            {
                throw;
            }
            catch (JsonException)
            {
                throw FastSpeedError.InvalidResponse();
            }
#else
            try
            {
                var bytes = Encoding.UTF8.GetBytes(jsonText);
                var serializer = new DataContractJsonSerializer(typeof(FastApiResponseDto));
                using (var stream = new MemoryStream(bytes))
                {
                    var dto = serializer.ReadObject(stream) as FastApiResponseDto;
                    if (dto == null || dto.Targets == null)
                    {
                        throw FastSpeedError.InvalidResponse();
                    }

                    foreach (var entry in dto.Targets)
                    {
                        if (entry != null && entry.Url != null)
                        {
                            rawUrls.Add(entry.Url);
                        }
                    }
                }
            }
            catch (FastSpeedError)
            {
                throw;
            }
            catch (Exception)
            {
                throw FastSpeedError.InvalidResponse();
            }
#endif

            var result = new List<Uri>();
            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (var rawUrl in rawUrls)
            {
                if (result.Count >= count)
                {
                    break;
                }
                if (string.IsNullOrWhiteSpace(rawUrl))
                {
                    continue;
                }
                if (!Uri.TryCreate(rawUrl, UriKind.Absolute, out var uri))
                {
                    continue;
                }
                var isHttp = string.Equals(uri.Scheme, Uri.UriSchemeHttp, StringComparison.OrdinalIgnoreCase);
                var isHttps = string.Equals(uri.Scheme, Uri.UriSchemeHttps, StringComparison.OrdinalIgnoreCase);
                if (!isHttp && !isHttps)
                {
                    continue;
                }
                if (!string.IsNullOrEmpty(uri.UserInfo))
                {
                    continue;
                }
                if (endpointIsHttps && !isHttps)
                {
                    continue;
                }
                var normalized = uri.AbsoluteUri;
                if (seen.Add(normalized))
                {
                    result.Add(uri);
                }
            }

            return result;
        }

        private static HttpClient CreateDefaultHttpClient()
        {
            var handler = new HttpClientHandler
            {
                UseCookies = false,
                UseDefaultCredentials = false
            };

            return new HttpClient(handler)
            {
                Timeout = Timeout.InfiniteTimeSpan
            };
        }

#if !NET8_0_OR_GREATER
        [DataContract]
        private sealed class FastApiResponseDto
        {
            [DataMember(Name = "targets")]
            public List<FastApiTargetDto>? Targets { get; set; }
        }

        [DataContract]
        private sealed class FastApiTargetDto
        {
            [DataMember(Name = "url")]
            public string? Url { get; set; }
        }
#endif
    }
}
