using System.Threading.Channels;
using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Rooms;

/// <summary>
/// Who was in a room together, and for how long: a row for each player's stay, for the admin's Network section. Rooms
/// hand stays over and go on at once; they are written one after another in the background, and a database that is away
/// costs the statistics, never a room. A name they typed in a friends' room is kept with the stay, so the admin can tell who is who.
/// </summary>
public sealed class RoomLog(IServiceScopeFactory scopes, ILogger<RoomLog> log) : BackgroundService
{
    readonly Channel<Func<KartDb, Task>> _work = Channel.CreateBounded<Func<KartDb, Task>>(new BoundedChannelOptions(5000) { SingleReader = true, FullMode = BoundedChannelFullMode.DropWrite });

    /// <summary>A player took a seat. Returns the stay's id, for when they leave.</summary>
    public Guid Joined(Guid room, string code, bool isPublic, Guid player, bool host)
    {
        var id = Guid.NewGuid();
        var joined = DateTimeOffset.UtcNow;
        // A queued stay can reach the database after deletion. Hold the player row
        // through the insert, so deletion either finds this stay or prevents it.
        _work.Writer.TryWrite(db => db.Database.ExecuteSqlAsync($"""
            INSERT INTO room_stays (id, room, code, public, player_id, host, joined_at, races)
            SELECT {id}, {room}, {code}, {isPublic}, id, {host}, {joined}, ARRAY[]::integer[]
            FROM players WHERE id = {player} FOR KEY SHARE
            """));
        return id;
    }

    /// <summary>They typed a name for this friends' room.</summary>
    public void Named(Guid stay, string name) => _work.Writer.TryWrite(db => db.RoomStays.Where(s => s.Id == stay && !s.Public).ExecuteUpdateAsync(u => u.SetProperty(s => s.Name, name)));

    /// <summary>They left. <paramref name="races"/> are the room's races they drove in, by number.</summary>
    public void Left(Guid stay, bool host, int[] races)
    {
        var now = DateTimeOffset.UtcNow;
        _work.Writer.TryWrite(db => db.RoomStays.Where(s => s.Id == stay).ExecuteUpdateAsync(u => u.SetProperty(s => s.LeftAt, now).SetProperty(s => s.Host, s => s.Host || host).SetProperty(s => s.Races, races)));
    }

    /// <summary>Waits until everything handed over so far is written (tests).</summary>
    internal Task FlushAsync()
    {
        var done = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        _work.Writer.TryWrite(_ => { done.TrySetResult(); return Task.CompletedTask; });
        return done.Task;
    }

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        await Task.Yield();
        // Rooms live in memory, so every stay from before this start is over. When is not known: an hour is assumed at most.
        await Do(db => db.Database.ExecuteSqlAsync($"UPDATE room_stays SET left_at = least(now(), joined_at + interval '1 hour') WHERE left_at IS NULL", stop));
        try { await foreach (var work in _work.Reader.ReadAllAsync(stop)) await Do(work); }
        catch (OperationCanceledException) { /* stopping: what is still queued is written below */ }
        while (_work.Reader.TryRead(out var rest)) await Do(rest);
    }

    async Task Do(Func<KartDb, Task> work)
    {
        try { using var scope = scopes.CreateScope(); await work(scope.ServiceProvider.GetRequiredService<KartDb>()); }
        catch (Exception e) { log.LogWarning(e, "A room stay was not recorded"); }
    }
}
