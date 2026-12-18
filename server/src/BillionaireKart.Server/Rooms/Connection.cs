using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Threading.Channels;

namespace BillionaireKart.Server.Rooms;

/// <summary>Server time in ms on a monotonic clock. Clients learn its offset from ping/pong.</summary>
public static class Clock
{
    public static long Now => Environment.TickCount64;
}

/// <summary>What the server knows about a player while they are connected.</summary>
public sealed class PlayerInfo
{
    public required Guid Id { get; init; }
    public int HandleTitle { get; set; }
    public int HandleNumber { get; set; }
    public double Mu { get; set; }
    public double Sigma { get; set; }
    public double Ordinal => Mu - 3 * Sigma;
}

/// <summary>
/// One WebSocket. Sends go through a bounded queue drained by a single writer, so a room never waits on a slow device;
/// a device that falls this far behind is disconnected.
/// </summary>
public sealed class Connection(WebSocket ws, PlayerInfo player, ILogger log, string? network = null)
{
    const int QueueLimit = 2048;
    /// <summary>Snapshots are only worth sending fresh. Past this backlog (about a second of a full grid) new ones are
    /// skipped instead of queued, so a device that stalled catches up on the present, not on a replay of the past.</summary>
    const int SnapshotBacklogLimit = 240;

    readonly Channel<Frame> _frames = Channel.CreateBounded<Frame>(
        new BoundedChannelOptions(QueueLimit) { SingleReader = true, FullMode = BoundedChannelFullMode.Wait });
    WebSocketCloseStatus _closeStatus = WebSocketCloseStatus.NormalClosure;
    string _closeReason = "";
    int _closed;
    int _queued;

    public PlayerInfo Player { get; } = player;
    public Guid PlayerId => Player.Id;
    public bool HasSaidHello { get; set; }
    /// <summary>Watching without a seat, for the life of this socket only. Changed under the watched room's gate.</summary>
    internal volatile Room? Watching;
    /// <summary>The network it is on, for rooms nearby (Nearby.cs); null when that says nothing. Never stored or logged.</summary>
    public string? Network { get; } = network;
    /// <summary>It shows a list of the rooms near it now, and what it was last told of them.</summary>
    public bool LooksNear { get; set; }
    public bool SupportsKnocks { get; set; }
    internal volatile Room? Knocked;
    public string? NearTold { get; set; }
    /// <summary>The race version its hello named ("" from a page that names none). It cannot change without a new page.</summary>
    public string Version { get; set; } = "";
    /// <summary>Which other versions it can load, and whether its hello said so (a page from before that does not know the newer error codes).</summary>
    public Moves Moves { get; set; }
    public bool SaidMoves { get; set; }
    public bool IsClosed => Volatile.Read(ref _closed) == 1;
    /// <summary>Last inbound frame, including for players at the Online menu who have no seat yet.</summary>
    internal long HeardAt;
    internal const int ActiveMs = 15_000;   // three missed five-second pings
    internal bool HeardRecently(long now)
    {
        long heard = Volatile.Read(ref HeardAt);
        return heard != 0 && now - heard <= ActiveMs;
    }
    internal bool IsActive(long now) => !IsClosed && HeardRecently(now);

    /// <summary>When this device last drove its karts: it sent a snapshot, or said so (0: not since it connected, or it
    /// said it stopped). Null for a page from before pages said: any frame from it counts (docs/online-protocol.md, "Ownership").</summary>
    public long? DroveAt { get; set; }

    public void SendText(string json) => Enqueue(Frame.Text(json));
    public void SendBinary(ReadOnlyMemory<byte> data) => Enqueue(Frame.Binary(data));

    (int Online, int Waiting, int Racing, int Available, int? WaitSeconds, int WaitSamples)? _presence;
    long _presenceAt;
    public void SendPresence(int online, int waiting, int racing, int available, int? waitSeconds, int waitSamples, long now)
    {
        // Refresh even an unchanged count so a client can hide stale numbers if the connection goes quiet.
        var counts = (online, waiting, racing, available, waitSeconds, waitSamples);
        if (_presence == counts && now - _presenceAt < 5000) return;
        _presence = counts;
        _presenceAt = now;
        SendText(JsonSerializer.Serialize(new { t = "presence", online, waiting, racing, available, waitSeconds, waitSamples }));
    }

    void Enqueue(Frame f)
    {
        if (IsClosed) return;
        if (!f.IsText && Volatile.Read(ref _queued) > SnapshotBacklogLimit) return;
        Interlocked.Increment(ref _queued);
        if (!_frames.Writer.TryWrite(f))
        {
            Interlocked.Decrement(ref _queued);
            log.LogWarning("Send queue full for player {PlayerId}; disconnecting", PlayerId);
            Close(WebSocketCloseStatus.PolicyViolation, "too slow");
        }
    }

    /// <summary>Closes after everything already queued has been sent.</summary>
    public void Close(WebSocketCloseStatus status, string reason)
    {
        if (Interlocked.Exchange(ref _closed, 1) == 1) return;
        _closeStatus = status;
        _closeReason = reason;
        _frames.Writer.TryComplete();
    }

    public async Task RunWriterAsync(CancellationToken ct)
    {
        try
        {
            await foreach (var f in _frames.Reader.ReadAllAsync(ct))
            {
                Interlocked.Decrement(ref _queued);
                if (ws.State is not (WebSocketState.Open or WebSocketState.CloseReceived)) break;
                await ws.SendAsync(f.Data, f.IsText ? WebSocketMessageType.Text : WebSocketMessageType.Binary, true, ct);
            }
            if (ws.State is WebSocketState.Open or WebSocketState.CloseReceived)
                await ws.CloseOutputAsync(_closeStatus, _closeReason, ct);
        }
        catch (Exception e) when (e is WebSocketException or OperationCanceledException or ObjectDisposedException)
        {
            // The device went away; the reader notices too.
        }
    }

    readonly record struct Frame(ReadOnlyMemory<byte> Data, bool IsText)
    {
        public static Frame Text(string s) => new(Encoding.UTF8.GetBytes(s), true);
        public static Frame Binary(ReadOnlyMemory<byte> d) => new(d, false);
    }
}
