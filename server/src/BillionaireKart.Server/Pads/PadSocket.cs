using System.Net.WebSockets;
using System.Text;
using System.Threading.Channels;

namespace BillionaireKart.Server.Pads;

/// <summary>
/// One WebSocket of a pairing. Messages that must arrive are queued. Anything that is only worth sending fresh (a phone's
/// driving, what the screen wants a phone to show) has one place each, and a newer one replaces it there, so a slow link
/// gets the present and never a replay of the past.
/// </summary>
public sealed class PadSocket(WebSocket ws)
{
    /// <summary>Queued messages past this many mean that the other end has stopped reading.</summary>
    const int QueueLimit = 64;

    readonly Lock _gate = new();
    readonly Queue<byte[]> _queue = new();
    readonly byte[]?[] _latest = new byte[]?[PadRelay.Seats];
    byte[]? _state;
    readonly Channel<bool> _signal = Channel.CreateBounded<bool>(new BoundedChannelOptions(1) { SingleReader = true, FullMode = BoundedChannelFullMode.DropWrite });
    WebSocketCloseStatus _status = WebSocketCloseStatus.NormalClosure;
    string _reason = "";
    bool _closed;

    public bool IsClosed { get { lock (_gate) return _closed; } }
    /// <summary>When this end was last heard from (<see cref="Rooms.Clock"/>).</summary>
    public long HeardAt { get; set; } = Rooms.Clock.Now;

    /// <summary>Must arrive, in order.</summary>
    public void Send(string json)
    {
        lock (_gate)
        {
            if (_closed) return;
            if (_queue.Count >= QueueLimit) { _closed = true; _status = WebSocketCloseStatus.PolicyViolation; _reason = "too slow"; _queue.Clear(); }
            else _queue.Enqueue(Encoding.UTF8.GetBytes(json));
        }
        _signal.Writer.TryWrite(true);
    }

    /// <summary>A phone's newest driving, for its screen.</summary>
    public void SendLatest(int seat, byte[] frame)
    {
        lock (_gate) { if (_closed) return; _latest[seat] = frame; }
        _signal.Writer.TryWrite(true);
    }

    /// <summary>The newest picture of the game, for a phone.</summary>
    public void SendState(string json)
    {
        lock (_gate) { if (_closed) return; _state = Encoding.UTF8.GetBytes(json); }
        _signal.Writer.TryWrite(true);
    }

    /// <summary>Closes after what is queued has been sent.</summary>
    public void Close(WebSocketCloseStatus status, string reason)
    {
        lock (_gate) { if (_closed) return; _closed = true; _status = status; _reason = reason; }
        _signal.Writer.TryWrite(true);
    }

    /// <summary>Gives up on an end that no longer answers: no goodbye.</summary>
    public void Abort() { Close(WebSocketCloseStatus.NormalClosure, ""); ws.Abort(); }

    (byte[]? Data, WebSocketMessageType Type, bool Done) Next()
    {
        lock (_gate)
        {
            if (_queue.TryDequeue(out var q)) return (q, WebSocketMessageType.Text, false);
            if (_closed) return (null, default, true);
            for (int i = 0; i < _latest.Length; i++)
                if (_latest[i] is { } frame) { _latest[i] = null; return (frame, WebSocketMessageType.Binary, false); }
            if (_state is { } s) { _state = null; return (s, WebSocketMessageType.Text, false); }
            return (null, default, false);
        }
    }

    public async Task RunWriterAsync(CancellationToken ct)
    {
        try
        {
            while (true)
            {
                var (data, type, done) = Next();
                if (done) break;
                if (data == null) { await _signal.Reader.ReadAsync(ct); continue; }
                if (ws.State is not (WebSocketState.Open or WebSocketState.CloseReceived)) return;
                await ws.SendAsync(data, type, true, ct);
            }
            if (ws.State is WebSocketState.Open or WebSocketState.CloseReceived) await ws.CloseOutputAsync(_status, _reason, ct);
        }
        catch (Exception e) when (e is WebSocketException or IOException or OperationCanceledException or ObjectDisposedException)
        {
            // It went away; the reader notices too.
        }
    }
}
