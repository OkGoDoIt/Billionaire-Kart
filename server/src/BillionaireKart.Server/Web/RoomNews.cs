using System.Text.Json;
using BillionaireKart.Server.Rooms;

namespace BillionaireKart.Server.Web;

/// <summary>
/// News of a friends' room for a phone whose player is in another app (docs/online-protocol.md). iOS stops the game there,
/// but goes on with a request that it runs itself, so this one is answered when somebody comes in or the race starts. Android
/// may ask now and then instead (wait=0).
/// Whoever waits here is not in the room: they hold no seat and keep nothing open. Waiting is an entry in a list, which the
/// room's own changes look at, and one timer for everybody sends the spaces that keep the lines open.
/// </summary>
public sealed class RoomNews : IHostedService, IDisposable
{
    public const string Header = "X-BK-Room";   // not in the address, which nginx writes to its log
    public const int PerAddress = 4, Most = 500;
    public static readonly TimeSpan Longest = TimeSpan.FromMinutes(25), Beat = TimeSpan.FromSeconds(20);

    /// <summary>What is said: people with a seat, and the phase. `Again`: nothing yet, ask again. `Gone`: no such room any more.
    /// `Last` and `Capacity` are only for somebody with a seat: anybody could guess a code.</summary>
    public sealed record News(int Members, string Phase, bool Again = false, bool Gone = false, Arrival? Last = null, int? Capacity = null);
    /// <summary>How many people have come in so far, and the latest one's typed name (null: none typed, or it is the one who asks).</summary>
    public sealed record Arrival(int N, string? Name);

    sealed class Waiter(Room room, string address, int members, Phase phase, bool onlyStart, TimeSpan longest, Guid? player)
    {
        public readonly Room Room = room;
        public readonly string Address = address;
        readonly int _came = room.Came;
        public readonly DateTimeOffset Until = DateTimeOffset.UtcNow + longest;
        public readonly TaskCompletionSource<News> Told = new(TaskCreationOptions.RunContinuationsAsynchronously);

        /// <summary>The asker had company, and the last of it has left: nothing to wait for or to come back to, as if the room had
        /// closed. Who is only away still has a seat, so they have not left.</summary>
        bool Deserted()
        {
            int here = player is { } me && Room.Find(me) != null ? Room.Members.Count(m => !m.DisplayOnly && m.Device == me) : 1;
            return members > here && Room.Watchers == 0 && (player == null ? Room.Members.Count <= 1 : Room.Members.All(m => m.Device == player));
        }

        public News? Look() =>
            Room.Closed || Deserted() ? new(0, "", Gone: true)
            : Room.Phase != phase && Room.Phase is Phase.Track or Phase.Race || !onlyStart && Room.Came > _came ? Now()
            : null;

        public News Now()
        {
            var news = new News(Room.DriverCount, Room.Phase == Phase.Race ? "racing" : Wire.Name(Room.Phase));
            if (player is not { } me || Room.Find(me) == null) return news;
            return news with { Last = new(Room.Came, Room.Latest is { } l && l != me ? Room.Find(l)?.Name : null), Capacity = Room.Capacity };
        }
    }

    readonly RoomManager _rooms;
    readonly IHostApplicationLifetime _lifetime;
    readonly List<Waiter> _waiting = [];
    /// <summary>Done at every beat, and then another one takes its place.</summary>
    volatile TaskCompletionSource _beat = new(TaskCreationOptions.RunContinuationsAsynchronously);
    Timer? _timer;
    bool _stopping;

    public RoomNews(RoomManager rooms, IHostApplicationLifetime lifetime)
    {
        (_rooms, _lifetime) = (rooms, lifetime);
        rooms.Changed += Changed;
    }

    public int Waiting { get { lock (_waiting) return _waiting.Count; } }

    public Task StartAsync(CancellationToken ct)
    {
        _timer = new Timer(_ => OnBeat(), null, Beat, Beat);
        // a deploy: everybody is answered at once, so the server does not wait for them
        _lifetime.ApplicationStopping.Register(() => { List<Waiter> all; lock (_waiting) { _stopping = true; all = [.. _waiting]; } foreach (var w in all) w.Told.TrySetResult(new(0, "", Again: true)); });
        return Task.CompletedTask;
    }

    public Task StopAsync(CancellationToken ct) => Task.CompletedTask;
    public void Dispose() => _timer?.Dispose();

    void OnBeat()
    {
        Interlocked.Exchange(ref _beat, new(TaskCreationOptions.RunContinuationsAsynchronously)).TrySetResult();
        var now = DateTimeOffset.UtcNow;
        List<Waiter> late; lock (_waiting) late = _waiting.FindAll(w => w.Until <= now);
        foreach (var w in late) w.Told.TrySetResult(new(0, "", Again: true));
    }

    /// <summary>A room changed, or closed. Its gate is held.</summary>
    void Changed(Room room)
    {
        List<Waiter> here; lock (_waiting) here = _waiting.FindAll(w => w.Room == room);
        foreach (var w in here) if (w.Look() is { } news) w.Told.TrySetResult(news);
    }

    public static void Map(WebApplication app) => app.MapGet("/api/rooms/news", (HttpContext ctx, int? members, string? phase, int? wait, string? only, RoomNews news, PlayerCookie cookie) =>
        news.GetAsync(ctx, members ?? 0, phase ?? "lobby", only == "start", TimeSpan.FromSeconds(Math.Clamp(wait ?? int.MaxValue, 0, (int)Longest.TotalSeconds)),
            cookie.ReadToken(ctx.Request.Headers[PlayerCookie.Header]) ?? cookie.Read(ctx.Request)));   // the app itself asks, not its page: a token with no origin

    async Task<IResult> GetAsync(HttpContext ctx, int members, string phase, bool onlyStart, TimeSpan wait, Guid? player)
    {
        // Immediate answers can carry the latest guest's name. The room and player are in headers, not the URL.
        ctx.Response.Headers.CacheControl = "no-store";
        if (RoomHandoff.NormalizeCode(ctx.Request.Headers[Header]) is not { } code || !_rooms.Rooms.TryGetValue(code, out var room) || room.IsPublic) return Results.NotFound();
        var asked = phase switch { "track" => Phase.Track, "racing" => Phase.Race, "results" => Phase.Results, _ => Phase.Lobby };
        var address = RoomHandoff.Network(ctx.Connection.RemoteIpAddress);

        Waiter? waiter = null;
        News? news = null;
        await RoomManager.WithRoom(room, r =>
        {
            waiter = new Waiter(r, address, members, asked, onlyStart, wait, player);
            news = waiter.Look() ?? (wait == TimeSpan.Zero || !onlyStart && r.DriverCount > members ? waiter.Now() : null);   // somebody came while the phone was on its way out
            if (news != null) return Task.CompletedTask;
            lock (_waiting)
            {
                if (_stopping) news = new(0, "", Again: true);
                else if (_waiting.Count < Most && _waiting.Count(w => w.Room == r && w.Address == address) < PerAddress) _waiting.Add(waiter);
                else waiter = null;
            }
            return Task.CompletedTask;
        });
        if (waiter == null) return Results.StatusCode(StatusCodes.Status429TooManyRequests);
        if (news != null) return news.Gone ? Results.NotFound() : Results.Json(news);

        try
        {
            ctx.Response.ContentType = "application/json";
            ctx.Response.Headers["X-Accel-Buffering"] = "no";   // nginx hands the spaces on as they come
            var gone = Task.Delay(Timeout.Infinite, ctx.RequestAborted);
            while (!waiter.Told.Task.IsCompleted)
            {
                var beat = _beat.Task;
                await ctx.Response.WriteAsync(" ", ctx.RequestAborted);   // JSON may begin with spaces; the first sends the headers too
                await ctx.Response.Body.FlushAsync(ctx.RequestAborted);
                if (await Task.WhenAny(waiter.Told.Task, beat, gone) == gone) return Results.Empty;
            }
            await ctx.Response.WriteAsync(JsonSerializer.Serialize(await waiter.Told.Task, RoomView.Json), ctx.RequestAborted);
        }
        catch (OperationCanceledException) { /* the phone is back in the game, or gone */ }
        finally { lock (_waiting) _waiting.Remove(waiter); }
        return Results.Empty;
    }
}
