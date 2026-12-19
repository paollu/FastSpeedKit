using System;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Xunit;

namespace FastSpeedKit.Tests
{
    public sealed class FastSpeedKitTests
    {
        [Fact]
        public void ResultArithmeticAndFormatting()
        {
            Assert.Equal(8.0, FastSpeedResult.CalculateMbps(1_000_000, 1.0));
            Assert.Equal(0.0, FastSpeedResult.CalculateMbps(100_000, 0.05));
            Assert.Equal(0.0, FastSpeedResult.CalculateMbps(0, 2.0));
            Assert.Equal("500 Kbit", new FastSpeedResult(0.5, 0, 1.0).Formatted(CultureInfo.GetCultureInfo("en-US")));
            Assert.Equal("8,5 Mbit", new FastSpeedResult(8.5, 0, 1.0).Formatted(CultureInfo.GetCultureInfo("de-DE")));
            Assert.Equal("1.5 Gbit", new FastSpeedResult(1500.0, 0, 1.0).Formatted(CultureInfo.GetCultureInfo("en-US")));
            Assert.Equal("42 Mbit", new FastSpeedResult(42.4, 0, 1.0).Formatted(CultureInfo.GetCultureInfo("en-US")));
        }

        [Fact]
        public async Task MeasuresMultipleTargets()
        {
            var discoveryCalls = 0;
            string? capturedUrlCount = null;
            var handler = new StubHandler(request =>
            {
                if (request.RequestUri!.AbsolutePath == "/discover")
                {
                    Interlocked.Increment(ref discoveryCalls);
                    capturedUrlCount = request.RequestUri.Query;
                    return JsonResponse(
                        "{\"targets\":[{\"url\":\"https://cdn.example/stream1\"},{\"url\":\"https://cdn.example/stream2\"}]}");
                }
                return ByteResponse(new byte[4096]);
            });

            using (var httpClient = new HttpClient(handler))
            {
                var client = new FastSpeedClient("test", new Uri("https://api.example/discover"), httpClient);
                var result = await client.MeasureAsync(TimeSpan.FromMilliseconds(200), 2);
                Assert.Contains("urlCount=2", capturedUrlCount);
                Assert.Equal(8192L, result.BytesTransferred);
                Assert.True(result.ElapsedSeconds >= 0.18);
                Assert.Equal(1, discoveryCalls);
            }
        }

        [Fact]
        public async Task MonitorCoalescesConcurrentMeasurements()
        {
            var requestCount = 0;
            var handler = new StubHandler(request =>
            {
                Interlocked.Increment(ref requestCount);
                if (request.RequestUri!.AbsolutePath == "/discover")
                {
                    return JsonResponse("{\"targets\":[{\"url\":\"https://cdn.example/stream\"}]}");
                }
                return ByteResponse(Encoding.UTF8.GetBytes(new string('x', 4096)));
            });

            using (var httpClient = new HttpClient(handler))
            {
                var client = new FastSpeedClient("test", new Uri("https://api.example/discover"), httpClient);
                using (var monitor = new FastSpeedMonitor(client))
                {
                    var taskA = monitor.MeasureAsync(TimeSpan.FromMilliseconds(200));
                    var taskB = monitor.MeasureAsync(TimeSpan.FromMilliseconds(200));
                    var resultA = await taskA;
                    var resultB = await taskB;
                    Assert.NotNull(resultA);
                    Assert.Equal(4096L, resultA!.BytesTransferred);
                    Assert.Same(resultA, resultB);
                    Assert.Same(resultA, await monitor.MeasureIfStaleAsync());
                    Assert.Equal(2, requestCount);
                }
            }
        }

        [Fact]
        public async Task DistinguishesDiscoveryErrorsAndEmptyTargets()
        {
            var mode = 0;
            var handler = new StubHandler(_ =>
            {
                if (mode == 0)
                {
                    return new HttpResponseMessage(HttpStatusCode.ServiceUnavailable);
                }
                if (mode == 1)
                {
                    return JsonResponse("{\"targets\":[]}");
                }
                return JsonResponse("{\"targets\":[],\"pad\":\"" + new string('a', 70_000) + "\"}");
            });

            using (var httpClient = new HttpClient(handler))
            {
                var client = new FastSpeedClient("test", new Uri("https://api.example/discover"), httpClient);

                var err503 = await Assert.ThrowsAsync<FastSpeedError>(() => client.MeasureAsync());
                Assert.Equal(FastSpeedErrorCode.InvalidResponse, err503.Code);

                mode = 1;
                var errEmpty = await Assert.ThrowsAsync<FastSpeedError>(() => client.MeasureAsync());
                Assert.Equal(FastSpeedErrorCode.NoTargets, errEmpty.Code);

                mode = 2;
                var errOversized = await Assert.ThrowsAsync<FastSpeedError>(() => client.MeasureAsync());
                Assert.Equal(FastSpeedErrorCode.InvalidResponse, errOversized.Code);
            }
        }

        [Fact]
        public async Task FinishesSamplingWhileServerIsStalled()
        {
            var handler = new StubHandler(request =>
            {
                if (request.RequestUri!.AbsolutePath == "/discover")
                {
                    return JsonResponse("{\"targets\":[{\"url\":\"https://cdn.example/stream\"}]}");
                }
                return new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StreamContent(new StalledStream(4096))
                };
            });

            using (var httpClient = new HttpClient(handler))
            {
                var client = new FastSpeedClient("test", new Uri("https://api.example/discover"), httpClient);
                var result = await client.MeasureAsync(TimeSpan.FromMilliseconds(350));
                Assert.Equal(4096L, result.BytesTransferred);
                Assert.True(result.ElapsedSeconds < 2.0);
            }
        }

        [Fact]
        public async Task LiveFastEndpoint()
        {
            if (Environment.GetEnvironmentVariable("FASTSPEEDKIT_LIVE") != "1")
            {
                return;
            }
            var result = await new FastSpeedClient().MeasureAsync(TimeSpan.FromMilliseconds(900), 1);
            Assert.True(result.BytesTransferred > 0);
            Assert.True(result.Mbps > 0);
        }

        private static HttpResponseMessage JsonResponse(string json)
        {
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(json, Encoding.UTF8, "application/json")
            };
        }

        private static HttpResponseMessage ByteResponse(byte[] payload)
        {
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new ByteArrayContent(payload)
            };
        }

        private sealed class StubHandler : HttpMessageHandler
        {
            private readonly Func<HttpRequestMessage, HttpResponseMessage> _responder;

            public StubHandler(Func<HttpRequestMessage, HttpResponseMessage> responder)
            {
                _responder = responder;
            }

            protected override Task<HttpResponseMessage> SendAsync(
                HttpRequestMessage request,
                CancellationToken cancellationToken)
            {
                return Task.FromResult(_responder(request));
            }
        }

        private sealed class StalledStream : Stream
        {
            private readonly int _initialBytes;
            private bool _sentInitial;

            public StalledStream(int initialBytes)
            {
                _initialBytes = initialBytes;
            }

            public override bool CanRead => true;
            public override bool CanSeek => false;
            public override bool CanWrite => false;
            public override long Length => throw new NotSupportedException();
            public override long Position
            {
                get => throw new NotSupportedException();
                set => throw new NotSupportedException();
            }

            public override void Flush()
            {
            }

            public override int Read(byte[] buffer, int offset, int count)
            {
                throw new NotSupportedException();
            }

            public override async Task<int> ReadAsync(
                byte[] buffer,
                int offset,
                int count,
                CancellationToken cancellationToken)
            {
                if (!_sentInitial)
                {
                    _sentInitial = true;
                    var toCopy = Math.Min(count, _initialBytes);
                    return toCopy;
                }
                await Task.Delay(TimeSpan.FromSeconds(30), cancellationToken).ConfigureAwait(false);
                return 0;
            }

            public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
            public override void SetLength(long value) => throw new NotSupportedException();
            public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
        }
    }
}
