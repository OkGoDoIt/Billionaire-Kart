using System.Text.Json;

namespace BillionaireKart.Tests;

/// <summary>Who drives which kart while a player's page is gone, hidden, or back (docs/online-protocol.md, "Ownership").</summary>
[Collection("app")]
public sealed class DrivingTests(TestApp app)
{
    static string? Owner(JsonElement room, int slot) => room.GetProperty("race").Arr("slots").ElementAt(slot).Str("owner");
    static bool Racing(JsonElement room) => room.Str("phase") == "race";

    /// <summary>A race in a private room on pages that say whether they drive: A hosts and drives the six CPU karts too.</summary>
    async Task<(Gamer A, Gamer B, int ASlot, int BSlot)> Race(Dictionary<string, string>? settings = null)
    {
        await app.UseSettings(settings);
        var a = await (await app.NewGamer()).NewPage(app, false);
        var b = await (await app.NewGamer()).NewPage(app, false);
        await a.Send(new { t = "create" });
        var lobby = await a.Room(r => r.Str("phase") == "lobby");
        await b.Send(new { t = "join", code = lobby.Str("code") });
        await a.Room(r => r.Arr("members").Count() == 2);
        await a.Send(new { t = "racer", id = "elon" });
        await b.Send(new { t = "racer", id = "sam" });
        await a.Room(r => r.Arr("members").All(m => m.Str("racer") != null));
        await a.Send(new { t = "rules", rules = new { pick = "host" } });
        await a.Send(new { t = "track", id = "davos" });
        await a.Send(new { t = "start" });
        var race = await a.Room(Racing);
        await b.Room(Racing);
        await Task.Delay(200);   // past startAt
        return (a, b, race.SlotOf(a.Id).Int("slot"), race.SlotOf(b.Id).Int("slot"));
    }

    /// <summary>A page that says ten times a second that it drives, until it is disposed.</summary>
    sealed class Driver : IAsyncDisposable
    {
        readonly CancellationTokenSource _stop = new();
        readonly Task _loop;
        public Driver(Gamer g) => _loop = Task.Run(async () =>
        {
            while (!_stop.IsCancellationRequested) { await g.Send(new { t = "ping", c = 1, drive = true }); await Task.Delay(100); }
        });
        public async ValueTask DisposeAsync() { _stop.Cancel(); await _loop; }
    }

    [Fact]
    public async Task A_page_that_comes_back_is_sent_every_kart_and_gets_its_own_only_when_it_asks()
    {
        var (a, b, _, bSlot) = await Race(new() { ["OwnerSilenceSeconds"] = "0.5" });
        await using var _a = a;
        await using var driving = new Driver(a);
        await using (new Driver(b)) await Task.Delay(600);   // past the first moments of a race, which count as driving for everyone
        await a.SendBinary(Gamer.Snapshot(0, 600, 310f));
        await b.SendBinary(Gamer.Snapshot(bSlot, 600, 300f));
        await a.NextBinary();

        b.Abort();
        await a.Room(r => Owner(r, bSlot) == a.Id.ToString());
        var last = Gamer.Snapshot(bSlot, 1200, 640f);   // the stand-in has driven on
        await a.SendBinary(last);

        await using var back = await b.NewPage(app, false);
        var room = await back.Room(Racing);
        Assert.Equal(a.Id.ToString(), Owner(room, bSlot));
        await back.Send(new { t = "loaded" });
        Assert.Equal(Gamer.Snapshot(0, 600, 310f), await back.NextBinary());
        Assert.Equal(last, await back.NextBinary());
        // asking for the clock is not asking for the kart
        await back.Send(new { t = "ping", c = 1 });
        Assert.True(await a.Quiet(f => f.Text?.Contains("\"t\":\"room\"") == true && Owner(JsonDocument.Parse(f.Text).RootElement.GetProperty("room"), bSlot) == b.Id.ToString()));
        await back.Send(new { t = "ping", c = 2, drive = true });
        await a.Room(r => Owner(r, bSlot) == b.Id.ToString());
        Assert.Equal(b.Id.ToString(), Owner(await back.Room(r => Owner(r, bSlot) == b.Id.ToString()), bSlot));
    }

    [Fact]
    public async Task With_nobody_to_stand_in_the_karts_wait_for_the_page_that_left_and_it_is_sent_them_all()
    {
        var (a, b, aSlot, bSlot) = await Race(new() { ["OwnerSilenceSeconds"] = "0.5" });
        await using var _a = a;
        await a.Send(new { t = "ping", c = 1, drive = false });   // the host is out of sight, so B drives everything
        await using (new Driver(b)) await b.Room(r => Owner(r, aSlot) == b.Id.ToString());
        var karts = Enumerable.Range(0, 8).Select(slot => Gamer.Snapshot(slot, 1200, 600f + slot)).ToArray();
        foreach (var kart in karts) await b.SendBinary(kart);
        foreach (var kart in karts) Assert.Equal(kart, await a.NextBinary());

        b.Abort();
        Assert.True(await a.Quiet(f => f.Text?.Contains("\"t\":\"room\"") == true && Owner(JsonDocument.Parse(f.Text).RootElement.GetProperty("room"), bSlot) != b.Id.ToString()));
        await using var back = await b.NewPage(app, false);
        var room = await back.Room(Racing);
        Assert.All(room.GetProperty("race").Arr("slots"), s => Assert.Equal(b.Id.ToString(), s.Str("owner")));
        await back.Send(new { t = "loaded" });
        foreach (var kart in karts) Assert.Equal(kart, await back.NextBinary());
    }

    [Fact]
    public async Task A_hidden_page_that_still_pings_keeps_no_karts_until_it_drives_again()
    {
        var (a, b, aSlot, _) = await Race(new() { ["OwnerSilenceSeconds"] = "0.5" });
        await using var _a = a; await using var _b = b;
        await using var driving = new Driver(b);
        await using (new Driver(a)) await Task.Delay(600);

        // the host says it has stopped: B drives everything at once, well before the silence would have shown
        await a.SendBinary(Gamer.Snapshot(aSlot, 60, 10f));
        await a.Send(new { t = "ping", c = 1, drive = false });
        var taken = await b.Room(r => Owner(r, aSlot) == b.Id.ToString(), 0.4);
        Assert.All(taken.GetProperty("race").Arr("slots"), s => Assert.Equal(b.Id.ToString(), s.Str("owner")));

        // its timers go on, and nothing moves
        a.KeepAlive();
        Assert.True(await b.Quiet(f => f.Text?.Contains("\"t\":\"room\"") == true, 1.5));

        // snapshots of a kart that B drives by now are the host's old copy of it (a page whose connection was gone has driven
        // on alone, or the network delivers what it held back): they take nothing back, and nobody sees them
        for (uint step = 60; step < 80; step++) await a.SendBinary(Gamer.Snapshot(aSlot, step, 12f));
        Assert.True(await b.Quiet(f => f.Text?.Contains("\"t\":\"room\"") == true || f.Text == null, 0.5));

        // it says that it drives: everything goes back to the host, and its snapshots keep it there
        await a.Send(new { t = "ping", c = 2, drive = true });
        var back = await b.Room(r => Owner(r, aSlot) == a.Id.ToString());
        Assert.Equal(7, back.GetProperty("race").Arr("slots").Count(s => s.Str("owner") == a.Id.ToString()));
        for (int i = 0; i < 10; i++) { await a.SendBinary(Gamer.Snapshot(aSlot, (uint)(300 + i), 90f)); await Task.Delay(100); }
        Assert.True(await b.Quiet(f => f.Text?.Contains("\"t\":\"room\"") == true, 0.1));
        // and then it falls silent without a word, pings aside
        await b.Room(r => Owner(r, aSlot) == b.Id.ToString(), 2);
    }

    [Fact]
    public async Task A_page_that_was_driving_a_moment_ago_carries_on_after_a_dropped_connection()
    {
        var (a, b, _, bSlot) = await Race();
        await using var _a = a;
        b.Abort();
        await a.Room(r => Owner(r, bSlot) == a.Id.ToString());
        await using var back = await b.NewPage(app, true);
        Assert.Equal(b.Id.ToString(), Owner(await back.Room(Racing), bSlot));
    }

    [Fact]
    public async Task A_page_that_never_says_whether_it_drives_gets_its_kart_back_with_any_frame()
    {
        await app.UseSettings(new() { ["OwnerSilenceSeconds"] = "0.5" });
        await using var a = await app.NewGamer();
        await using var b = await app.NewGamer();
        await a.Send(new { t = "create" });
        await b.Send(new { t = "join", code = (await a.Room(_ => true)).Str("code") });
        await a.Room(r => r.Arr("members").Count() == 2);
        await a.Send(new { t = "racer", id = "elon" });
        await b.Send(new { t = "racer", id = "sam" });
        await a.Room(r => r.Arr("members").All(m => m.Str("racer") != null));
        await a.Send(new { t = "rules", rules = new { pick = "host" } });
        await a.Send(new { t = "track", id = "davos" });
        a.KeepAlive();
        await a.Send(new { t = "start" });
        int bSlot = (await a.Room(Racing)).SlotOf(b.Id).Int("slot");
        await a.Room(r => Owner(r, bSlot) == a.Id.ToString());
        await b.Send(new { t = "ping", c = 1 });
        await a.Room(r => Owner(r, bSlot) == b.Id.ToString());
    }

    [Fact]
    public async Task The_kart_of_someone_who_has_gone_does_not_start_the_countdown()
    {
        var (a, b, aSlot, bSlot) = await Race(new() { ["FinishGraceSeconds"] = "0.3" });
        await using var _a = a;
        await b.Send(new { t = "leave" });
        await a.Room(r => Owner(r, bSlot) == a.Id.ToString());
        await a.Send(new { t = "finish", slot = bSlot, time = 0.1 });
        var over = await a.Room(r => r.GetProperty("race").Arr("finished").Any());
        long until = over.GetProperty("until").GetInt64();
        Assert.True(until > over.GetProperty("race").GetProperty("startAt").GetInt64() + 10_000);   // the race's own limit, not the countdown
        Assert.True(await a.Quiet(f => f.Text?.Contains("\"phase\":\"results\"") == true, 1));

        await a.Send(new { t = "finish", slot = aSlot, time = 0.2 });
        var res = await a.Room(r => r.Str("phase") == "results", 2);
        Assert.Equal(bSlot, res.GetProperty("last").Arr("results").First().Int("slot"));   // it still has its place
    }
}
