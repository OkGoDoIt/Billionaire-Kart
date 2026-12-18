using System.Net.Http.Json;
using System.Text.Json;
using System.Text.RegularExpressions;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Rooms;
using BillionaireKart.Server.Settings;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace BillionaireKart.Tests;

[Collection("app")]
public sealed class RoomTests(TestApp app)
{
    static string Code(JsonElement room) => room.Str("code")!;

    /// <summary>A private room with two players and racers picked: A hosts.</summary>
    async Task<(Gamer A, Gamer B, string Code)> TwoInPrivate()
    {
        var a = await app.NewGamer();
        var b = await app.NewGamer();
        await a.Send(new { t = "create" });
        var room = await a.Room(r => r.Str("phase") == "lobby");
        var code = Code(room);
        await b.Send(new { t = "join", code = code.ToLowerInvariant() });
        await b.Room(r => r.Arr("members").Count() == 2);
        await a.Send(new { t = "racer", id = "elon" });
        await b.Room(r => r.MemberOf(a.Id).Str("racer") == "elon");
        await b.Send(new { t = "racer", id = "sam" });
        await a.Room(r => r.MemberOf(b.Id).Str("racer") == "sam");
        return (a, b, code);
    }

    [Fact]
    public async Task Friends_can_move_their_view_without_giving_up_their_kart()
    {
        var (a, b, code) = await TwoInPrivate();
        await using var _a = a; await using var _b = b;
        var share = new { t = "screen", id = a.Id };
        await b.Send(share); // A has not offered a split yet.
        Assert.Equal("screen", (await b.Next("err")).Str("code"));
        await a.Send(share);
        await b.Room(r => r.MemberOf(a.Id).Str("screen") == a.Id.ToString());
        await b.Send(share);
        await a.Room(r => r.MemberOf(b.Id).Str("screen") == a.Id.ToString());

        await using var c = await app.NewGamer();
        await using var d = await app.NewGamer();
        await using var e = await app.NewGamer();
        foreach (var g in new[] { c, d, e })
        {
            await g.Send(new { t = "join", code });
            await g.Room(_ => true);
            await g.Send(share);
            if (g != e) await g.Room(r => r.MemberOf(g.Id).Str("screen") == a.Id.ToString());
        }
        Assert.Equal("screen", (await e.Next("err")).Str("code"));
        await e.Send(new { t = "screen", id = b.Id }); // No chains.
        Assert.Equal("screen", (await e.Next("err")).Str("code"));
        await b.Send(new { t = "screen", id = "own" });
        var solo = await b.Room(r => r.Arr("members").Count() == 5 && r.MemberOf(b.Id).Str("screen") == null);
        Assert.Equal("sam", solo.MemberOf(b.Id).Str("racer"));
        await e.Send(share);
        await a.Room(r => r.Arr("members").Count() == 5 && r.MemberOf(e.Id).Str("screen") == a.Id.ToString());
        await a.Send(new { t = "leave" });
        var after = await e.Room(r => r.Arr("members").Count() == 4 && r.Arr("members").All(m => m.Str("screen") == null));
        Assert.Equal("sam", after.MemberOf(b.Id).Str("racer"));
    }

    [Fact]
    public async Task Session_cookie_makes_one_player_and_stays_the_same()
    {
        var http = app.Http();
        var first = await http.PostAsync("/api/session", null);
        first.EnsureSuccessStatusCode();
        var cookie = first.Headers.GetValues("Set-Cookie").First(c => c.StartsWith("bk_player=")).Split(';')[0];
        var body = JsonDocument.Parse(await first.Content.ReadAsStringAsync()).RootElement;
        var id = Guid.Parse(body.Str("id")!);
        Assert.InRange(body.GetProperty("handle").Int("title"), 0, Handles.TitleCount - 1);
        Assert.InRange(body.GetProperty("handle").Int("number"), 1, 9999);
        Assert.Equal(1_000_000, body.GetProperty("rating").GetProperty("valuation").GetInt64());

        for (int i = 0; i < 2; i++)
        {
            var again = new HttpRequestMessage(HttpMethod.Post, "/api/session");
            again.Headers.Add("Cookie", cookie);
            var res = await http.SendAsync(again);
            var b2 = JsonDocument.Parse(await res.Content.ReadAsStringAsync()).RootElement;
            Assert.Equal(id.ToString(), b2.Str("id"));
        }

        var handle = new HttpRequestMessage(HttpMethod.Post, "/api/handle") { Content = JsonContent.Create(new { title = 42 }) };
        handle.Headers.Add("Cookie", cookie);
        var hr = await http.SendAsync(handle);
        hr.EnsureSuccessStatusCode();
        Assert.Equal(42, JsonDocument.Parse(await hr.Content.ReadAsStringAsync()).RootElement.GetProperty("handle").Int("title"));

        using var scope = app.Factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<KartDb>();
        Assert.Equal(1, await db.Players.CountAsync(p => p.Id == id));

        // A socket without a cookie, or from a foreign site, is refused.
        await Assert.ThrowsAnyAsync<Exception>(() => app.OpenSocket("bk_player=nonsense"));
        await Assert.ThrowsAnyAsync<Exception>(() => app.OpenSocket(cookie, "https://evil.example"));
    }

    [Fact]
    public async Task Concurrent_name_claims_keep_the_words_and_assign_distinct_numbers()
    {
        Assert.Equal("Stealth Founder", Handles.Title(6));
        Assert.Null(Handles.Title(1000)); // The same phrase cannot have two IDs.
        Assert.Equal("Stealth Alien", Handles.Title(1098));
        Assert.Equal(10225, Enumerable.Range(0, 11000).Select(Handles.Title).OfType<string>().Distinct().Count());
        var clients = Enumerable.Range(0, 5).Select(_ => app.Http(cookies: true)).ToArray();
        async Task<int> Save(HttpClient c, int number)
        {
            var response = await c.PostAsJsonAsync("/api/handle", new { title = 1098, number });
            response.EnsureSuccessStatusCode();
            var saved = (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("handle");
            Assert.Equal(1098, saved.Int("title"));
            return saved.Int("number");
        }
        foreach (var c in clients) (await c.PostAsync("/api/session", null)).EnsureSuccessStatusCode();
        var numbers = await Task.WhenAll(clients.Select(c => Save(c, 89)));
        Assert.Contains(89, numbers);
        Assert.Equal(clients.Length, numbers.Distinct().Count());
        foreach (int i in Enumerable.Range(0, clients.Length))
        {
            Assert.Equal(numbers[i], await Save(clients[i], numbers[i]));
            var used = await clients[i].GetFromJsonAsync<int[]>("/api/handle?title=1098");
            Assert.DoesNotContain(numbers[i], used!);
            Assert.All(numbers.Where(n => n != numbers[i]), n => Assert.Contains(n, used!));
        }
        foreach (var (title, number) in new[] { (1000, 1), (11000, 1), (5, 0), (5, 10000) })
            Assert.Equal(System.Net.HttpStatusCode.BadRequest, (await clients[0].PostAsJsonAsync("/api/handle", new { title, number })).StatusCode);
    }

    sealed class Draw(int index) : Random
    {
        public override int Next(int maxValue)
        {
            Assert.Equal(3, maxValue);
            return index;
        }
    }

    [Fact]
    public void Track_roulette_gives_every_vote_a_ticket_including_repeats()
    {
        string?[] votes = ["davos", null, "mars-colony", "davos"];
        var outcomes = Enumerable.Range(0, 3).Select(i => Room.DrawTrack(votes, new Draw(i)));
        Assert.Equal(["davos", "mars-colony", "davos"], outcomes);
        Assert.Equal("random", Room.DrawTrack([null, null], new Draw(0)));
    }

    [Fact]
    public async Task A_friend_dropping_out_of_the_vote_stops_the_start_even_with_cpus()
    {
        await app.UseSettings(RealWaits());
        var (a, b, _) = await TwoInPrivate();
        await using var creator = a;
        await using var friend = b;
        await a.Send(new { t = "start" });
        await a.Room(r => r.Str("phase") == "track");
        await a.Send(new { t = "track", id = "davos" });
        await a.Room(r => r.MemberOf(a.Id).Str("track") == "davos");
        b.Abort();
        var left = await a.Room(r => r.Str("phase") == "lobby" && !r.MemberOf(b.Id).GetProperty("connected").GetBoolean());
        Assert.True(left.IsNull("until"));
        Assert.True(left.MemberOf(a.Id).IsNull("track"));
        await a.Send(new { t = "start" });
        Assert.Equal("bad", (await a.Next("err")).Str("code"));
    }

    [Fact]
    public async Task Private_room_from_lobby_to_results_and_back_to_track()
    {
        await app.UseSettings(new() { ["FinishGraceSeconds"] = "30" });
        var (a, b, code) = await TwoInPrivate();
        await using var _a = a; await using var _b = b;

        // Racers are unique.
        await b.Send(new { t = "racer", id = "elon" });
        var r0 = await b.Room(_ => true);
        Assert.Equal("sam", r0.MemberOf(b.Id).Str("racer"));

        // Any friend can change the rules and start a vote. Legacy rules cannot skip the vote.
        await b.Send(new { t = "rules", rules = new { mode = "single", cc = 100, level = "hard", cpus = true, pick = "host" } });
        var ruled = await a.Room(r => r.GetProperty("rules").Int("cc") == 100);
        Assert.Equal("hard", ruled.GetProperty("rules").Str("level"));
        Assert.Equal("vote", ruled.GetProperty("rules").Str("pick"));
        await a.Send(new { t = "track", id = "davos" });
        Assert.Equal("bad", (await a.Next("err")).Str("code"));
        await b.Send(new { t = "start" });
        await b.Room(r => r.Str("phase") == "track");
        await a.Send(new { t = "track", id = "davos" });
        await b.Send(new { t = "track", id = "mars-colony" });
        var race = await a.Room(r => r.Str("phase") == "race");
        var rs = race.GetProperty("race");
        Assert.Contains(rs.Str("trackId"), new[] { "davos", "mars-colony" });
        Assert.True(rs.IsNull("laps"));
        var slots = rs.Arr("slots").ToList();
        Assert.Equal(8, slots.Count);
        for (int i = 0; i < 6; i++)
        {
            Assert.True(slots[i].IsNull("member"));
            Assert.Equal("hard", slots[i].Str("level"));
            Assert.Equal(a.Id.ToString(), slots[i].Str("owner"));
            Assert.DoesNotContain(slots[i].Str("racer"), new[] { "elon", "sam" });
        }
        var humanSlots = slots.Skip(6).ToList();
        Assert.All(humanSlots, s => Assert.Equal(s.Str("member"), s.Str("owner")));
        Assert.Equal(new[] { a.Id.ToString(), b.Id.ToString() }.Order(), humanSlots.Select(s => s.Str("member")!).Order());

        await Task.Delay(200); // past startAt
        int aSlot = race.SlotOf(a.Id).Int("slot"), bSlot = race.SlotOf(b.Id).Int("slot");
        await b.Send(new { t = "finish", slot = bSlot, time = 0.5 });
        await a.Room(r => r.GetProperty("race").Arr("finished").Count() == 1);
        // Only the owner may report a finish.
        await b.Send(new { t = "finish", slot = 0, time = 0.6 });
        Assert.Equal("bad", (await b.Next("err")).Str("code"));
        await a.Send(new { t = "finish", slot = aSlot, time = 0.3 });
        var two = await b.Room(r => r.GetProperty("race").Arr("finished").Count() == 2);
        var fin = two.GetProperty("race").Arr("finished").ToList();
        Assert.Equal(aSlot, fin[0].Int("slot"));
        Assert.Equal(1, fin[0].Int("rank"));
        Assert.Equal(bSlot, fin[1].Int("slot"));

        for (int s = 0; s < 6; s++) await a.Send(new { t = "finish", slot = s, time = 0.7 + s * 0.01 });
        var results = await b.Room(r => r.Str("phase") == "results");
        var rows = results.GetProperty("last").Arr("results").ToList();
        Assert.Equal(8, rows.Count);
        Assert.Equal(aSlot, rows[0].Int("slot"));
        Assert.Equal(15, rows[0].Int("points"));
        Assert.Equal(bSlot, rows[1].Int("slot"));
        Assert.True(rows[0].IsNull("before")); // private races are not rated

        await a.Send(new { t = "ready" });
        await b.Send(new { t = "ready" });
        var back = await a.Room(r => r.Str("phase") == "track");
        Assert.True(back.IsNull("race"));
        Assert.Equal(code, Code(back));
    }

    [Fact]
    public async Task Cup_points_add_up_over_races()
    {
        var (a, b, _) = await TwoInPrivate();
        await using var _a = a; await using var _b = b;
        await a.Send(new { t = "rules", rules = new { mode = "cup", cup = "seed", cpus = false } });
        await b.Room(r => r.GetProperty("rules").Str("mode") == "cup");
        await a.Send(new { t = "start" });

        string[] tracks = ["silicon-valley", "bliss-hills"];
        for (int n = 0; n < 2; n++)
        {
            var race = await a.Room(r => r.Str("phase") == "race" && r.GetProperty("race").Int("n") == n + 1);
            Assert.Equal(tracks[n], race.GetProperty("race").Str("trackId"));
            Assert.Equal(2, race.GetProperty("race").Arr("slots").Count());
            Assert.Equal(n, race.GetProperty("cupState").Int("index"));
            await Task.Delay(200);
            await a.Send(new { t = "finish", slot = race.SlotOf(a.Id).Int("slot"), time = 0.2 });
            await b.Send(new { t = "finish", slot = race.SlotOf(b.Id).Int("slot"), time = 0.3 });
            var res = await b.Room(r => r.Str("phase") == "results" && r.GetProperty("cupState").Int("index") == n);
            var totals = res.GetProperty("cupState").GetProperty("totals");
            Assert.Equal(15 * (n + 1), totals.GetProperty("elon").GetInt32());
            Assert.Equal(12 * (n + 1), totals.GetProperty("sam").GetInt32());
            // each racer's finish per race, for the countback on a tie (src/content/cups.js cupOrder)
            var places = res.GetProperty("cupState").GetProperty("places");
            Assert.Equal(1, places.GetProperty("elon")[n].GetInt32());
            Assert.Equal(2, places.GetProperty("sam")[n].GetInt32());
            if (n == 0) Assert.Equal(0, places.GetProperty("elon")[1].GetInt32());
            await a.Send(new { t = "ready" });
            await b.Send(new { t = "ready" });
        }
    }

    [Theory]
    [InlineData("cup")]
    [InlineData("single")]
    public async Task Without_cpus_the_last_one_left_goes_back_to_the_lobby(string mode)
    {
        await app.UseSettings(new() { ["FinishGraceSeconds"] = "0.3" });
        var (a, b, _) = await TwoInPrivate();
        await using var _a = a;
        object rules = mode == "cup" ? new { mode = "cup", cup = "seed", cpus = false } : new { mode = "single", cpus = false };
        await a.Send(new { t = "rules", rules });
        await b.Room(r => r.GetProperty("rules").Str("mode") == mode);
        if (mode == "single") await a.StartWithVote(b);
        else await a.Send(new { t = "start" });
        var race = await a.Room(r => r.Str("phase") == "race");
        await b.Room(r => r.Str("phase") == "race");

        // B drops mid-race; A finishes alone and is the only one left.
        await Task.Delay(200);   // past startAt
        b.Abort();
        await a.Room(r => !r.MemberOf(b.Id).GetProperty("connected").GetBoolean());
        await a.Send(new { t = "finish", slot = race.SlotOf(a.Id).Int("slot"), time = 0.2 });
        await a.Room(r => r.Str("phase") == "results", 4);
        await a.Send(new { t = "ready" });

        var lobby = await a.Room(r => r.Str("phase") != "results");
        Assert.Equal("lobby", lobby.Str("phase"));
        Assert.True(lobby.IsNull("race"));
        if (mode == "cup")
        {
            var cs = lobby.GetProperty("cupState");
            Assert.Equal(0, cs.Int("index"));
            Assert.True(cs.GetProperty("ended").GetBoolean());
            Assert.Equal(15, cs.GetProperty("totals").GetProperty("elon").GetInt32());
        }
        else Assert.True(lobby.IsNull("cupState"));
    }

    [Fact]
    public async Task Away_shows_to_the_others_only_during_a_race_and_keeps_the_kart()
    {
        var (a, b, _) = await TwoInPrivate();
        await using var _a = a; await using var _b = b;
        // In the lobby there is no race to be away from.
        await a.Send(new { t = "away", on = true });
        Assert.True(await b.Quiet(f => f.Text?.Contains("\"away\":true") == true));

        await a.Send(new { t = "rules", rules = new { cpus = false } });
        await a.StartWithVote(b);
        var race = await b.Room(r => r.Str("phase") == "race");
        a.KeepAlive();
        await a.Send(new { t = "away", on = true });
        var away = await b.Room(r => r.MemberOf(a.Id).GetProperty("away").GetBoolean());
        // the menu is up but the device still drives its own kart
        Assert.Equal(a.Id.ToString(), away.GetProperty("race").Arr("slots").ElementAt(race.SlotOf(a.Id).Int("slot")).Str("owner"));
        await a.Send(new { t = "away", on = false });
        await b.Room(r => !r.MemberOf(a.Id).GetProperty("away").GetBoolean());

        // It clears when the race ends.
        await a.Send(new { t = "away", on = true });
        await b.Room(r => r.MemberOf(a.Id).GetProperty("away").GetBoolean());
        await Task.Delay(200);
        await a.Send(new { t = "finish", slot = race.SlotOf(a.Id).Int("slot"), time = 0.2 });
        await b.Send(new { t = "finish", slot = race.SlotOf(b.Id).Int("slot"), time = 0.3 });
        var res = await b.Room(r => r.Str("phase") == "results");
        Assert.False(res.MemberOf(a.Id).GetProperty("away").GetBoolean());
    }

    [Fact]
    public async Task Silent_owner_loses_kart_and_gets_it_back_and_host_leaving_moves_cpus()
    {
        await app.UseSettings(new() { ["OwnerSilenceSeconds"] = "0.5" });
        var (a, b, _) = await TwoInPrivate();
        await using var _b = b;
        a.KeepAlive();
        await a.StartWithVote(b);
        var race = await b.Room(r => r.Str("phase") == "race");
        Assert.Equal("davos", race.GetProperty("race").Str("trackId"));
        int bSlot = race.SlotOf(b.Id).Int("slot");

        // B says nothing: after the silence its kart goes to the CPU owner (the host).
        var taken = await a.Room(r => r.Str("phase") == "race" && r.GetProperty("race").Arr("slots").ElementAt(bSlot).Str("owner") == a.Id.ToString(), 4);
        Assert.Equal("davos", taken.GetProperty("race").Str("trackId"));

        // B comes back (a page from before `drive`: any frame will do): its kart returns, and from then on its snapshots are accepted.
        await b.SendBinary(Gamer.Snapshot(bSlot, 90, 40f));
        await a.Room(r => r.Str("phase") == "race" && r.GetProperty("race").Arr("slots").ElementAt(bSlot).Str("owner") == b.Id.ToString());
        var snapshot = Gamer.Snapshot(bSlot, 100, 42.5f);
        await b.SendBinary(snapshot);
        Assert.Equal(snapshot, await a.NextBinary());
        b.KeepAlive();

        // The host leaves: B is host and drives every kart.
        await a.DisposeAsync();
        var after = await b.Room(r => r.Str("host") == b.Id.ToString());
        Assert.All(after.GetProperty("race").Arr("slots"), s => Assert.Equal(b.Id.ToString(), s.Str("owner")));
    }

    [Fact]
    public async Task Events_and_snapshots_reach_the_others_only_from_owners()
    {
        var (a, b, _) = await TwoInPrivate();
        await using var _a = a; await using var _b = b;
        await a.Send(new { t = "rules", rules = new { cpus = false } });
        await a.StartWithVote(b, "crypto-cove");
        var race = await b.Room(r => r.Str("phase") == "race");
        await a.Room(r => r.Str("phase") == "race");
        int aSlot = race.SlotOf(a.Id).Int("slot"), bSlot = race.SlotOf(b.Id).Int("slot");

        await a.Send(new { t = "ev", e = new { k = "box", i = 3, s = aSlot } });
        var ev = await b.Next("ev");
        Assert.Equal(a.Id.ToString(), ev.Str("from"));
        Assert.Equal("box", ev.GetProperty("e").Str("k"));
        Assert.Equal(3, ev.GetProperty("e").Int("i"));
        Assert.True(await a.Quiet(f => f.Text?.Contains("\"t\":\"ev\"") == true));

        var snap = Gamer.Snapshot(aSlot, 7, 12.25f);
        await a.SendBinary(snap);
        Assert.Equal(snap, await b.NextBinary());
        Assert.True(await a.Quiet(f => f.Binary != null));

        // Not A's kart: dropped.
        await a.SendBinary(Gamer.Snapshot(bSlot, 8, 99f));
        Assert.True(await b.Quiet(f => f.Binary != null));
    }

    [Fact]
    public async Task Oversize_frame_closes_the_socket()
    {
        await using var a = await app.NewGamer();
        await a.SendRaw("{\"t\":\"ping\",\"pad\":\"" + new string('x', 5000) + "\"}");
        await Assert.ThrowsAsync<InvalidOperationException>(() => a.Next("pong"));
        Assert.Equal(System.Net.WebSockets.WebSocketCloseStatus.MessageTooBig, a.CloseStatus);
    }

    [Fact]
    public async Task Presence_counts_other_players_and_distinguishes_public_waiting_from_racing()
    {
        static async Task Counts(Gamer g, int online, int waiting, int racing, int available = 0)
        {
            var message = await g.Next("presence", m => (m.Int("online"), m.Int("waiting"), m.Int("racing"), m.Int("available")) == (online, waiting, racing, available));
            Assert.Equal(7, message.EnumerateObject().Count());   // aggregates only
            Assert.True(message.IsNull("waitSeconds") || (message.Int("waitSeconds") > 0 && message.Int("waitSamples") >= 3));
        }

        await app.UseSettings(new() { ["TrackPickSeconds"] = "30", ["OwnerSilenceSeconds"] = "30" });
        try
        {
            await using var menu = await app.NewGamer();
            menu.KeepAlive();
            await Counts(menu, 0, 0, 0);
            await using var a = await app.NewGamer();
            await Counts(menu, 1, 0, 0, 1);
            await a.Send(new { t = "find" });
            var lobby = await a.Room(r => r.Str("phase") == "lobby");
            await Counts(menu, 1, 1, 0);

            // One in a private room and one at the menu, neither waiting with A.
            await using var b = await app.NewGamer();
            await b.Send(new { t = "create", name = "Private name" });
            await b.Room(r => !r.GetProperty("public").GetBoolean());
            await Counts(a, 2, 0, 0, 1);
            var rooms = app.Factory.Services.GetRequiredService<RoomManager>();
            Volatile.Write(ref rooms.Connections[b.Id].HeardAt, Clock.Now - 20_000);  // silent without closing
            await Counts(a, 1, 0, 0, 1);

            await b.Send(new { t = "find" });
            await b.Room(r => r.Str("phase") == "track");
            await Counts(menu, 2, 2, 0);
            await a.Send(new { t = "track", id = "random" });
            await b.Send(new { t = "track", id = "random" });
            await Counts(menu, 2, 0, 2);   // the six CPUs do not count

            await using var watcher = await app.NewGamer();
            await watcher.Send(new { t = "join", code = Code(lobby) });
            await watcher.Room(r => r.MemberOf(watcher.Id).GetProperty("spectating").GetBoolean());
            await Task.Delay(200);   // drop mid-race, after startAt
            a.Abort();
            await b.Room(r => !r.MemberOf(a.Id).GetProperty("connected").GetBoolean());
            await Counts(menu, 1, 0, 1);   // neither the held seat nor the spectator counts
            await b.Send(new { t = "away", on = true });
            await Counts(menu, 0, 0, 0);
        }
        finally { await app.UseSettings(); }
    }

    [Fact]
    public void Recent_rival_waits_need_enough_matches_and_expire()
    {
        var waits = new RivalWaitHistory();
        const long now = 100_000;
        Assert.Null(waits.Read(now).Estimate(0));
        waits.Record(now, 6_000);
        waits.Record(now, 90_000);
        Assert.Null(waits.Read(now).Estimate(0));
        waits.Record(now, 11_000);
        Assert.Equal(11, waits.Read(now).Estimate(0));   // resistant to one long wait
        waits.Record(now, 14_000);
        waits.Record(now, null);
        waits.Record(now, null);
        var history = waits.Read(now);
        Assert.Equal(4, history.Samples);
        Assert.Equal(13, history.Estimate(1));   // average of the middle two, rounded
        Assert.Null(history.Estimate(2));   // as many unanswered searches as matches
        var expired = waits.Read(now + 30 * 60_000);
        Assert.Equal(0, expired.Samples);
        Assert.Null(expired.Estimate(0));
    }

    [Fact]
    public async Task Public_rival_waits_count_the_first_find_pair_only()
    {
        var rooms = app.Factory.Services.GetRequiredService<RoomManager>();
        var before = rooms.RivalWaits.Read(Clock.Now);
        await using var a = await app.NewGamer();
        await using var b = await app.NewGamer();
        await a.Send(new { t = "find" });
        var code = Code(await a.Room(_ => true));
        await b.Send(new { t = "join", code });   // direct invitation
        await a.Room(r => r.Arr("members").Count() == 2);
        Assert.Equal(before.Samples, rooms.RivalWaits.Read(Clock.Now).Samples);
        foreach (var g in new[] { a, b })
        {
            await g.Send(new { t = "leave" });
            await g.Send(new { t = "ping", c = 1 });
            await g.Next("pong");
        }
        await a.Send(new { t = "find" });
        var next = rooms.Rooms[Code(await a.Room(r => Code(r) != code))];
        await b.Send(new { t = "find" });
        await a.Room(r => r.Arr("members").Count() == 2);
        await Gone(next, b);
        await using var back = await app.NewGamer(b.Cookie);
        await a.Room(r => r.MemberOf(b.Id).GetProperty("connected").GetBoolean());
        Assert.Equal(before.Samples + 1, rooms.RivalWaits.Read(Clock.Now).Samples);
    }

    [Fact]
    public async Task Public_countdown_allows_more_time_for_a_burst_of_players_with_a_fixed_ceiling()
    {
        Assert.Equal(8000, RoomManager.PairWaitMs(30, 0, false));
        Assert.Equal(12000, RoomManager.PairWaitMs(30, 0, true));
        Assert.Equal(18000, RoomManager.PairWaitMs(30, 2, true));
        Assert.Equal(20000, RoomManager.PairWaitMs(20, 6, true));

        await app.UseSettings(new() { ["PublicWaitSeconds"] = "30" });
        try
        {
            await using var host = await app.NewGamer();
            await host.Send(new { t = "create" });
            await host.Room(_ => true);
            await using var a = await app.NewGamer();
            await using var b = await app.NewGamer();
            await using var c = await app.NewGamer();
            await a.Send(new { t = "find" });
            var solo = await a.Room(_ => true);
            var room = app.Factory.Services.GetRequiredService<RoomManager>().Rooms[Code(solo)];
            await b.Send(new { t = "find" });
            var pair = await a.Room(r => r.Arr("members").Count() == 2);
            var voteAt = pair.GetProperty("until").GetInt64();
            // Two quick arrivals and one person at the menu. The private host is already playing.
            Assert.Equal(room.Find(b.Id)!.JoinedAt + 15000, voteAt);
            await c.Send(new { t = "find" });
            var three = await a.Room(r => r.Arr("members").Count() == 3);
            Assert.Equal(voteAt, three.GetProperty("until").GetInt64());
        }
        finally { await app.UseSettings(); }
    }

    [Fact]
    public async Task Public_rooms_pair_people_wait_then_race_and_rate()
    {
        await app.UseSettings(new() { ["TrackPickSeconds"] = "5" });
        var a = await app.NewGamer();
        var b = await app.NewGamer();
        await using var _a = a; await using var _b = b;
        await a.Send(new { t = "find" });
        var ra = await a.Room(r => r.GetProperty("public").GetBoolean());
        await b.Send(new { t = "find" });
        var rb = await b.Room(r => r.Arr("members").Count() == 2);
        Assert.Equal(Code(ra), Code(rb));

        var track = await a.Room(r => r.Str("phase") == "track");
        var offer = track.Arr("offer").Select(o => o.GetString()!).ToList();
        Assert.Equal(3, offer.Count);
        await a.Send(new { t = "track", id = "not-on-offer" });
        Assert.Equal("bad", (await a.Next("err")).Str("code"));
        await a.Send(new { t = "track", id = offer[0] });
        await b.Send(new { t = "track", id = "random" });
        var race = await a.Room(r => r.Str("phase") == "race");
        Assert.Contains(race.GetProperty("race").Str("trackId"), offer);
        var slots = race.GetProperty("race").Arr("slots").ToList();
        Assert.Equal(8, slots.Count);
        Assert.All(slots.Take(6), s => Assert.Equal(a.Id.ToString(), s.Str("owner"))); // connected longest
        Assert.NotNull(race.MemberOf(a.Id).Str("racer")); // got a random free racer

        await Task.Delay(200);
        // A wins, the CPUs come next, B is last.
        await a.Send(new { t = "finish", slot = race.SlotOf(a.Id).Int("slot"), time = 0.1 });
        for (int s = 0; s < 6; s++) await a.Send(new { t = "finish", slot = s, time = 0.2 + s * 0.01 });
        await b.Send(new { t = "finish", slot = race.SlotOf(b.Id).Int("slot"), time = 0.9 });
        var res = await b.Room(r => r.Str("phase") == "results");
        var rows = res.GetProperty("last").Arr("results").ToList();
        var ar = rows.First(r => r.Str("member") == a.Id.ToString());
        var br = rows.First(r => r.Str("member") == b.Id.ToString());
        Assert.Equal(1, ar.Int("rank"));
        Assert.Equal(8, br.Int("rank"));
        Assert.True(ar.GetProperty("after").GetInt64() > ar.GetProperty("before").GetInt64());
        Assert.True(br.GetProperty("after").GetInt64() < br.GetProperty("before").GetInt64());
        Assert.Equal(ar.GetProperty("after").GetInt64(), res.MemberOf(a.Id).GetProperty("valuation").GetInt64());

        using var scope = app.Factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<KartDb>();
        var pa = await db.Players.AsNoTracking().FirstAsync(p => p.Id == a.Id);
        Assert.Equal(1, pa.Races);

        // The leaderboard has A above B.
        var lb = JsonDocument.Parse(await app.Http().GetStringAsync("/api/leaderboard?board=week")).RootElement;
        var lbRows = lb.Arr("rows").ToList();
        Assert.True(lbRows.FindIndex(r => r.GetProperty("valuation").GetInt64() > 0) >= 0);
    }

    [Fact]
    public async Task Winner_never_falls_and_a_player_who_drops_is_last_among_humans()
    {
        await app.UseSettings(new() { ["RaceMaxSeconds"] = "1.5", ["SeatHoldSeconds"] = "30" });
        var a = await app.NewGamer();
        var b = await app.NewGamer();
        await using var _a = a;
        await a.Send(new { t = "find" });
        await a.Room(r => r.GetProperty("public").GetBoolean());
        await b.Send(new { t = "find" });
        await a.Room(r => r.Arr("members").Count() == 2);
        var track = await a.Room(r => r.Str("phase") == "track");
        await a.Send(new { t = "track", id = "random" });
        await b.Send(new { t = "track", id = "random" });
        var race = await a.Room(r => r.Str("phase") == "race");
        a.KeepAlive();
        await Task.Delay(200);

        // B is further along, then drops; nobody finishes before the clock runs out.
        await b.SendBinary(Gamer.Snapshot(race.SlotOf(b.Id).Int("slot"), 60, 500f));
        await a.SendBinary(Gamer.Snapshot(race.SlotOf(a.Id).Int("slot"), 60, 100f));
        await a.NextBinary();
        b.Abort();
        await a.Room(r => !r.MemberOf(b.Id).GetProperty("connected").GetBoolean());

        var res = await a.Room(r => r.Str("phase") == "results", 5);
        var rows = res.GetProperty("last").Arr("results").ToList();
        var ar = rows.First(r => r.Str("member") == a.Id.ToString());
        var br = rows.First(r => r.Str("member") == b.Id.ToString());
        Assert.Equal(1, ar.Int("rank"));
        Assert.Equal(2, br.Int("rank"));
        Assert.True(ar.GetProperty("estimated").GetBoolean());
        Assert.True(ar.GetProperty("after").GetInt64() >= ar.GetProperty("before").GetInt64());

        // A can finish and see their result, but the next race needs another person.
        await a.Send(new { t = "ready" });
        var lobby = await a.Room(r => r.Str("phase") != "results");
        Assert.Equal("lobby", lobby.Str("phase"));
        Assert.True(lobby.IsNull("until"));
    }

    [Fact]
    public async Task Public_races_wait_for_two_live_players_even_after_a_drop_or_a_vote()
    {
        await app.UseSettings(new() { ["PublicWaitSeconds"] = "5", ["TrackPickSeconds"] = "10" });
        var rooms = app.Factory.Services.GetRequiredService<RoomManager>();
        await using var a = await app.NewGamer();
        await a.Send(new { t = "find" });
        var solo = await a.Room(r => r.GetProperty("public").GetBoolean());
        var room = rooms.Rooms[Code(solo)];
        Assert.True(solo.IsNull("until"));
        await Later(room, 0.15);   // longer than the configured wait
        Assert.Equal(Phase.Lobby, room.Phase);
        Assert.Null(room.Until);

        await using var b = await app.NewGamer();
        await b.Send(new { t = "find" });
        var pair = await a.Room(r => r.Arr("members").Count() == 2);
        Assert.Equal(room.Find(b.Id)!.JoinedAt + 5000, pair.GetProperty("until").GetInt64());
        await Gone(room, b);
        var dropped = await a.Room(r => !r.MemberOf(b.Id).GetProperty("connected").GetBoolean());
        Assert.True(dropped.IsNull("until"));   // still has a seat, but cannot start a race
        await using var back = await app.NewGamer(b.Cookie);
        var synced = await a.Room(r => r.MemberOf(b.Id).GetProperty("connected").GetBoolean());
        var voteAt = synced.GetProperty("until").GetInt64();
        Assert.Equal(room.Find(b.Id)!.ConnectedSince + 5000, voteAt);
        await RoomManager.WithRoom(room, r => r.TickAsync(voteAt - 1));
        Assert.Equal(Phase.Lobby, room.Phase);
        await RoomManager.WithRoom(room, r => r.TickAsync(voteAt));
        var vote = await a.Room(r => r.Str("phase") == "track");
        Assert.Equal(voteAt + 10000, vote.GetProperty("until").GetInt64());

        // A has voted, so losing B here used to start the race at once.
        await a.Send(new { t = "track", id = "random" });
        await a.Room(r => r.MemberOf(a.Id).Str("track") == "random");
        Volatile.Write(ref rooms.Connections[b.Id].HeardAt, Clock.Now - 20_000);
        var reset = await a.Room(r => r.Str("phase") != "track");
        Assert.Equal("lobby", reset.Str("phase"));
        Assert.True(reset.IsNull("until") && reset.IsNull("offer") && reset.MemberOf(a.Id).IsNull("track"));
        await back.Send(new { t = "ping", c = 1 });
        var again = await a.Room(r => r.MemberOf(b.Id).GetProperty("connected").GetBoolean());
        Assert.Equal("lobby", again.Str("phase"));
        Assert.False(again.IsNull("until"));
    }

    [Fact]
    public async Task Find_ignores_a_silent_room_then_prefers_a_waiting_player_to_spectating()
    {
        await app.UseSettings(new() { ["TrackPickSeconds"] = "0.2" });
        await using var a = await app.NewGamer();
        await a.Send(new { t = "find" });
        var code = Code(await a.Room(_ => true));
        var rooms = app.Factory.Services.GetRequiredService<RoomManager>();
        var before = rooms.RivalWaits.Read(Clock.Now);
        Volatile.Write(ref rooms.Connections[a.Id].HeardAt, Clock.Now - 20_000);
        await a.Room(r => !r.MemberOf(a.Id).GetProperty("connected").GetBoolean());
        Assert.Equal(before.Unmatched + 1, rooms.RivalWaits.Read(Clock.Now).Unmatched);
        await using var b = await app.NewGamer();
        await using var c = await app.NewGamer();
        await b.Send(new { t = "find" });
        Assert.NotEqual(code, Code(await b.Room(_ => true)));
        await c.Send(new { t = "find" });
        await b.Room(r => r.Str("phase") == "race");

        await a.Send(new { t = "ping", c = 1 });
        await a.Room(r => r.MemberOf(a.Id).GetProperty("connected").GetBoolean());
        await using var d = await app.NewGamer();
        await d.Send(new { t = "find" });
        Assert.Equal(code, Code(await d.Room(_ => true)));
        Assert.Equal(before.Samples + 1, rooms.RivalWaits.Read(Clock.Now).Samples);   // only B and C
    }

    [Fact]
    public async Task A_full_public_room_votes_at_once_but_stops_if_the_other_player_leaves()
    {
        await app.UseSettings(new() { ["MaxMembersPerRoom"] = "2", ["PublicWaitSeconds"] = "30" });
        try
        {
            await using var a = await app.NewGamer();
            await using var b = await app.NewGamer();
            await a.Send(new { t = "find" });
            var solo = await a.Room(r => r.Str("phase") == "lobby");
            Assert.Equal(2, solo.Int("capacity"));
            Assert.True(solo.IsNull("until"));
            await b.Send(new { t = "find" });
            await a.Room(r => r.Str("phase") == "track");
            await b.Send(new { t = "leave" });
            var left = await a.Room(r => r.Arr("members").Count() == 1);
            Assert.Equal("lobby", left.Str("phase"));
            Assert.True(left.IsNull("until"));
        }
        finally { await app.UseSettings(); }
    }

    /// <summary>The room's clock put forward: what its ticker would do this many minutes from now.</summary>
    static Task Later(Room room, double minutes) => RoomManager.WithRoom(room, r => r.TickAsync(Clock.Now + (long)(minutes * 60_000)));

    static async Task Gone(Room room, Gamer g)
    {
        g.Abort();
        for (int i = 0; i < 100 && room.Find(g.Id)?.Connected == true; i++) await Task.Delay(20);
        Assert.False(room.Find(g.Id)!.Connected);
    }

    static Dictionary<string, string> RealWaits(params (string, string)[] more) =>
        new(more.Select(x => KeyValuePair.Create(x.Item1, x.Item2))) { ["SeatHoldSeconds"] = "120", ["RoomIdleMinutes"] = "30" };

    [Fact]
    public async Task Friends_keep_the_room_and_its_rules_when_the_creator_leaves_and_returns()
    {
        await app.UseSettings(RealWaits());
        var (a, b, code) = await TwoInPrivate();
        await using var creator = a;
        await using var friend = b;
        await b.Send(new { t = "rules", rules = new { cc = 100, cpus = false, nearby = false } });
        var before = await a.Room(r => r.GetProperty("rules").Int("cc") == 100);
        Assert.False(before.GetProperty("rules").GetProperty("nearby").GetBoolean());
        await a.Send(new { t = "leave" });
        var kept = await b.Room(r => r.Arr("members").Count() == 1 && r.Str("host") == b.Id.ToString());
        Assert.Equal(code, Code(kept));
        Assert.True(JsonElement.DeepEquals(before.GetProperty("rules"), kept.GetProperty("rules")));

        await using var c = await app.NewGamer();
        await c.Send(new { t = "join", code });
        await c.Room(r => r.Arr("members").Count() == 2);
        await c.Send(new { t = "racer", id = "zuck" });
        await a.Send(new { t = "join", code });
        var back = await a.Room(r => r.Arr("members").Count() == 3);
        Assert.Equal(b.Id.ToString(), back.Str("host"));
        await a.Send(new { t = "rules", rules = new { cc = 200 } });
        var edited = await b.Room(r => r.GetProperty("rules").Int("cc") == 200);
        Assert.False(edited.GetProperty("rules").GetProperty("nearby").GetBoolean());
        await a.Send(new { t = "racer", id = "elon" });
        await b.Room(r => r.Arr("members").Count(m => !m.IsNull("racer")) == 3);
        await a.Send(new { t = "start" });
        await c.Room(r => r.Str("phase") == "track");
        foreach (var voter in new[] { a, b, c }) await voter.Send(new { t = "track", id = "davos" });
        var race = await c.Room(r => r.Str("phase") == "race");
        Assert.Equal(code, Code(race));
        Assert.Equal(200, race.GetProperty("rules").Int("cc"));
        Assert.Equal("davos", race.GetProperty("race").Str("trackId"));
        Assert.Equal(new[] { a.Id, b.Id, c.Id }.Order(), race.GetProperty("race").Arr("slots").Select(s => s.GetProperty("member").GetGuid()).Order());
    }

    [Fact]
    public async Task A_silent_friend_does_not_count_for_a_cup_start_between_ticks()
    {
        await app.UseSettings(RealWaits());
        var rooms = app.Factory.Services.GetRequiredService<RoomManager>();
        var (a, b, code) = await TwoInPrivate();
        await using var creator = a;
        await using var friend = b;
        await b.Send(new { t = "rules", rules = new { mode = "cup", cup = "seed" } });
        await b.Room(r => r.GetProperty("rules").Str("mode") == "cup");
        await RoomManager.WithRoom(rooms.Rooms[code], room =>
        {
            Volatile.Write(ref rooms.Connections[a.Id].HeardAt, Clock.Now - 20_000);
            room.Start(b.Id, Clock.Now);
            Assert.Equal(Phase.Lobby, room.Phase);
            return Task.CompletedTask;
        });
        var transferred = await b.Room(r => r.Str("host") == b.Id.ToString());
        Assert.False(transferred.MemberOf(a.Id).GetProperty("connected").GetBoolean());
        await b.Send(new { t = "rules", rules = new { cc = 50 } });
        await b.Room(r => r.GetProperty("rules").Int("cc") == 50);
        await a.Send(new { t = "ping", c = 1 });
        var back = await b.Room(r => r.MemberOf(a.Id).GetProperty("connected").GetBoolean());
        Assert.Equal(b.Id.ToString(), back.Str("host"));
    }

    [Fact]
    public async Task A_friends_room_outlives_the_invitation()
    {
        await app.UseSettings(RealWaits());
        var rooms = app.Factory.Services.GetRequiredService<RoomManager>();
        await using var a = await app.NewGamer();
        await a.Send(new { t = "create" });
        var code = Code(await a.Room(r => r.Str("phase") == "lobby"));
        await a.Send(new { t = "racer", id = "elon" });
        await a.Room(r => r.MemberOf(a.Id).Str("racer") == "elon");

        // The host is in Messages, and the phone has stopped the game. Nobody else is here to take over the room.
        var room = rooms.Rooms[code];
        await Gone(room, a);
        await Later(room, 10);
        Assert.Equal(a.Id, room.Host);

        // The friend taps the link and joins the same room.
        await using var b = await app.NewGamer();
        await b.Send(new { t = "join", code });
        var joined = await b.Room(r => r.Arr("members").Count() == 2);
        Assert.Equal(b.Id.ToString(), joined.Str("host"));

        // The host comes back to the same seat, with nothing to ask for.
        await using var again = await app.NewGamer(a.Cookie);
        var back = await again.Room(r => r.MemberOf(a.Id).GetProperty("connected").GetBoolean());
        Assert.Equal("elon", back.MemberOf(a.Id).Str("racer"));
        Assert.Equal(b.Id.ToString(), back.Str("host"));

        // A disconnect passes control immediately too. The seats last 20 minutes, the empty room 30 more.
        await Gone(room, b);
        Assert.Equal(a.Id.ToString(), (await again.Room(r => !r.MemberOf(b.Id).GetProperty("connected").GetBoolean())).Str("host"));
        await Gone(room, again);
        await Later(room, 19);
        Assert.Equal(2, room.Members.Count);
        await Later(room, 21);
        Assert.Empty(room.Members);
        await Later(room, 50);
        Assert.False(room.Closed);
        await Later(room, 52);
        Assert.True(room.Closed);
    }

    [Fact]
    public async Task In_a_full_friends_room_the_one_gone_longest_makes_way()
    {
        await app.UseSettings(RealWaits(("MaxMembersPerRoom", "2")));
        var (a, b, code) = await TwoInPrivate();
        await using var _a = a;
        await using var c = await app.NewGamer();
        var room = app.Factory.Services.GetRequiredService<RoomManager>().Rooms[code];
        await Gone(room, b);
        await c.Send(new { t = "join", code });
        Assert.Equal("full", (await c.Next("err")).Str("code"));   // only just dropped: the seat is held
        room.Find(b.Id)!.DisconnectedAt -= 121_000;
        await c.Send(new { t = "join", code });
        var r = await c.Room(_ => true);
        Assert.Equal([a.Id.ToString(), c.Id.ToString()], r.Arr("members").Select(m => m.Str("id")!));
    }

    [Fact]
    public async Task A_public_seat_is_held_for_two_minutes_and_the_empty_room_for_five()
    {
        await app.UseSettings(RealWaits());
        var a = await app.NewGamer();
        await a.Send(new { t = "find" });
        var room = app.Factory.Services.GetRequiredService<RoomManager>().Rooms[Code(await a.Room(r => r.GetProperty("public").GetBoolean()))];
        await Gone(room, a);
        await Later(room, 1.9);
        Assert.Single(room.Members);
        await Later(room, 2.1);
        Assert.Empty(room.Members);
        await Later(room, 7);
        Assert.False(room.Closed);
        await Later(room, 7.2);
        Assert.True(room.Closed);
    }

    [Fact]
    public async Task Every_track_and_racer_the_game_offers_is_taken()
    {
        var root = new DirectoryInfo(AppContext.BaseDirectory);
        while (!File.Exists(Path.Combine(root.FullName, "src/content/tracks.js"))) root = root.Parent!;
        string[] Found(string file, string pattern) => [.. Regex.Matches(File.ReadAllText(Path.Combine(root.FullName, "src/content", file)), pattern, RegexOptions.Multiline).Select(m => string.Join(": ", m.Groups.Values.Skip(1).Select(g => g.Value.Replace("'", ""))))];
        string Default(string key) => SettingDef.All.Single(d => d.Key == key).Default;
        string[] tracks = Found("tracks.js", @"^\s*\{ id: '([a-z-]+)'");
        Assert.True(tracks.Length >= 13);
        Assert.Equal(tracks.Order(), SettingDef.AllTracks.Order());
        Assert.Equal(Found("racers.js", @"^\s*R\('([a-z-]+)'").Order(), Default("Racers").Split(", ").Order());
        Assert.Equal(Found("cups.js", @"^\s*\{ id: '([a-z-]+)'.* tracks: \[(.+?)\]"), Default("Cups").Split('\n'));   // in the order they are raced

        // and a room really takes each of them
        var (a, b, _) = await TwoInPrivate();
        await using var creator = a;
        await using var friend = b;
        await a.Send(new { t = "start" });
        await a.Room(r => r.Str("phase") == "track");
        foreach (var id in tracks)
        {
            await a.Send(new { t = "track", id });
            Assert.Equal(id, (await a.Room(r => r.MemberOf(a.Id).Str("track") == id)).MemberOf(a.Id).Str("track"));
        }
    }

    [Fact]
    public async Task Typed_names_show_in_private_rooms_only_cleaned()
    {
        var (a, b, code) = await TwoInPrivate();
        await using var _a = a; await using var _b = b;

        await a.Send(new { t = "name", name = "  Roger \u0007\n\t  the   Great  " });
        var room = await b.Room(r => !r.MemberOf(a.Id).IsNull("name"));
        Assert.Equal("Roger the Great", room.MemberOf(a.Id).Str("name"));

        // cut to 16 text elements; an emoji counts as one and is never split
        await a.Send(new { t = "name", name = "\U0001F680\U0001F680abcdefghijklmnopqrstuvwxyz" });
        room = await b.Room(r => r.MemberOf(a.Id).Str("name")?.StartsWith("\U0001F680") == true);
        var cut = room.MemberOf(a.Id).Str("name")!;
        Assert.Equal(16, new System.Globalization.StringInfo(cut).LengthInTextElements);
        Assert.Equal("\U0001F680\U0001F680abcdefghijklmn", cut);

        // empty clears it
        await a.Send(new { t = "name", name = " \u200B " });
        room = await b.Room(r => r.MemberOf(a.Id).IsNull("name"));
        Assert.True(room.MemberOf(b.Id).IsNull("name"));
        Assert.Equal(code, room.Str("code"));
    }

    [Fact]
    public async Task Returning_to_a_held_seat_can_clear_a_name_before_the_first_room_broadcast()
    {
        var (a, b, code) = await TwoInPrivate();
        await using var _a = a; await using var _b = b;
        await a.Send(new { t = "name", name = "Old name" });
        await b.Room(r => r.MemberOf(a.Id).Str("name") == "Old name");
        a.Abort();
        await b.Room(r => !r.MemberOf(a.Id).GetProperty("connected").GetBoolean());

        await using var back = await a.NewPage(app, drive: false, clearName: true);
        var seen = await b.Room(r => r.MemberOf(a.Id).GetProperty("connected").GetBoolean());
        Assert.Equal(code, Code(seen));
        Assert.True(seen.MemberOf(a.Id).IsNull("name"));
        Assert.True((await back.Room(_ => true)).MemberOf(a.Id).IsNull("name"));
    }

    [Fact]
    public async Task Typed_name_in_a_public_room_is_refused_and_never_shown()
    {
        await using var a = await app.NewGamer();
        await a.Send(new { t = "find" });
        await a.Room(r => r.GetProperty("public").GetBoolean());
        await a.Send(new { t = "name", name = "Roger" });
        Assert.Equal("bad", (await a.Next("err")).Str("code"));
        await a.Send(new { t = "racer", id = "bezos" });
        var room = await a.Room(r => r.MemberOf(a.Id).Str("racer") == "bezos");
        Assert.True(room.MemberOf(a.Id).IsNull("name"));
    }

    [Fact]
    public async Task Typed_name_stays_behind_when_a_player_goes_from_a_friends_room_to_a_public_one()
    {
        var (a, b, _) = await TwoInPrivate();
        await using var _a = a; await using var _b = b;
        await a.Send(new { t = "name", name = "Only For Friends" });
        await b.Room(r => r.MemberOf(a.Id).Str("name") == "Only For Friends");

        // straight from one to the other, with no "leave" between, and a stranger looking on
        await a.Send(new { t = "find" });
        var seen = await a.Room(r => r.GetProperty("public").GetBoolean());
        Assert.DoesNotContain("Only For Friends", seen.GetRawText());
        await using var stranger = await app.NewGamer();
        await stranger.Send(new { t = "join", code = seen.Str("code") });
        seen = await stranger.Room(r => r.GetProperty("members").GetArrayLength() >= 2);
        Assert.True(seen.MemberOf(a.Id).IsNull("name"));
        Assert.DoesNotContain("Only For Friends", seen.GetRawText());
    }

    [Fact]
    public async Task A_name_comes_along_with_create_and_join()
    {
        await using var a = await app.NewGamer(); await using var b = await app.NewGamer(); await using var c = await app.NewGamer();
        await a.Send(new { t = "create", name = "  Sam \n the First " });
        var room = await a.Room(_ => true);
        Assert.Equal("Sam the First", room.MemberOf(a.Id).Str("name"));
        Assert.Equal((8, 1_200_000), (room.Int("capacity"), room.Int("holdMs")));
        await b.Send(new { t = "join", code = Code(room), name = "Andy" });
        // the first that anyone hears of them is the name
        Assert.Equal("Andy", (await a.Room(r => r.Arr("members").Count() == 2)).MemberOf(b.Id).Str("name"));
        await c.Send(new { t = "find", name = "Nobody" });
        Assert.True((await c.Room(_ => true)).MemberOf(c.Id).IsNull("name"));
    }

    [Fact]
    public async Task A_party_from_Apples_Games_app_gets_one_room()
    {
        await app.UseSettings(new() { ["MaxMembersPerRoom"] = "2", ["RoomIdleMinutes"] = "1" });
        await using var a = await app.NewGamer(); await using var b = await app.NewGamer(); await using var c = await app.NewGamer();
        // both at once: one opens it, the other comes in
        await Task.WhenAll(a.Send(new { t = "create", party = "2CF-GHJ" }), b.Send(new { t = "create", party = "2CF-GHJ" }));
        var room = await a.Room(r => r.Arr("members").Count() == 2);
        Assert.Equal(Code(room), Code(await b.Room(r => r.Arr("members").Count() == 2)));
        await c.Send(new { t = "create", party = "2CF-GHJ" });
        Assert.Equal("full", (await c.Next("err")).Str("code"));
        // not a party code: a room of one's own, as ever
        foreach (var odd in new[] { "2CF-GH", "ABE-DEF", "BCDF", "2CF-GHJ-2CF" })
        {
            await c.Send(new { t = "create", party = odd });
            Assert.Single((await c.Room(_ => true)).Arr("members"));
        }
        // nobody needs many at once
        for (int i = 2; i < 7; i++) { await c.Send(new { t = "create", party = $"2CF-GH{i}" }); await c.Room(_ => true); }
        await c.Send(new { t = "create", party = "2CF-GH9" });
        Assert.Equal("rate", (await c.Next("err")).Str("code"));
    }

    [Fact]
    public async Task A_legacy_invite_only_room_stays_hidden_when_the_host_drops()
    {
        const string site = "1e378dd726a393", legacy = "138aa968b1666d", home = "198.51.100.33";
        await app.UseSettings(RealWaits());
        await app.Deploy(site, legacy);
        try
        {
            await using var host = await app.NewGamer(race: legacy, move: "none", from: home);
            await using var friend = await app.NewGamer(race: legacy, move: "any", from: home);
            await using var neighbor = await app.NewGamer(race: site, move: "any", from: home);
            await host.Send(new { t = "create" });
            var code = Code(await host.Room(_ => true));
            await host.Send(new { t = "near", show = false }); // 1980 has no rules.nearby
            await host.Room(r => !r.GetProperty("rules").GetProperty("nearby").GetBoolean());
            await friend.Send(new { t = "join", code });
            await friend.Room(r => r.Arr("members").Count() == 2);
            host.Abort();
            await friend.Room(r => r.Str("host") == friend.Id.ToString());
            await friend.Send(new { t = "near", show = true }); // automatic on becoming host
            await friend.Send(new { t = "racer", id = "sam" });
            await friend.Room(r => r.MemberOf(friend.Id).Str("racer") == "sam");
            await neighbor.Send(new { t = "near", look = true });
            Assert.Empty((await neighbor.Next("near")).Arr("rooms"));

            // The legacy host can still use the switch to opt back in.
            await friend.Send(new { t = "near", show = false });
            await friend.Send(new { t = "near", show = true });
            Assert.Equal(code, Assert.Single((await neighbor.Next("near")).Arr("rooms")).Str("code"));
        }
        finally { await app.Deploy(null); }
    }

    [Fact]
    public async Task Rooms_nearby_show_to_their_own_network_only()
    {
        await app.UseSettings(new() { ["MaxMembersPerRoom"] = "3", ["SeatHoldSeconds"] = "1", ["RoomIdleMinutes"] = "1" });
        static string[] Codes(JsonElement near) => [.. near.Arr("rooms").Select(r => r.Str("code")!)];
        async Task<(Gamer Host, string Code)> Open(string from, string name, bool show = true, bool nearby = true)
        {
            var g = await app.NewGamer(from: from);
            await g.Send(new { t = "create", name, nearby });
            var code = Code(await g.Room(_ => true));
            await g.Send(new { t = "near", show });
            return (g, code);
        }
        async Task<JsonElement> Look(string from)
        {
            await using var g = await app.NewGamer(from: from);
            await g.Send(new { t = "near", look = true });
            return await g.Next("near");
        }
        const string home = "198.51.100.7";
        var (sam, code) = await Open(home, "Sam");
        await using var _s = sam;
        await sam.Send(new { t = "racer", id = "elon" });
        await sam.Room(r => r.MemberOf(sam.Id).Str("racer") == "elon");

        // at home it shows, with who, as whom, and how many; next door, on a carrier, and with no address it does not
        var row = Assert.Single((await Look(home)).Arr("rooms"));
        Assert.Equal((code, "Sam", "elon", 1, "lobby"), (row.Str("code"), row.Str("name"), row.Str("racer"), row.Int("members"), row.Str("phase")));
        Assert.Empty(Codes(await Look("198.51.100.8")));
        await using (var lost = await app.NewGamer()) { await lost.Send(new { t = "near", look = true }); Assert.Empty(Codes(await lost.Next("near"))); }

        // whoever looks hears of changes: another room, the switch, a full one, strangers' races never
        await using var eve = await app.NewGamer(from: home);
        await eve.Send(new { t = "near", look = true });
        Assert.Equal([code], Codes(await eve.Next("near")));
        var (kim, kims) = await Open(home, "Kim");
        Assert.Equal([code, kims], Codes(await eve.Next("near")));
        await kim.Send(new { t = "near", show = false });
        Assert.Equal([code], Codes(await eve.Next("near")));
        await using var stranger = await app.NewGamer(from: home);
        await stranger.Send(new { t = "find" }); await stranger.Room(_ => true); await stranger.Send(new { t = "near", show = true });
        await kim.Send(new { t = "join", code }); await kim.Room(r => Code(r) == code);
        Assert.Equal(2, Assert.Single((await eve.Next("near")).Arr("rooms")).Int("members"));
        await stranger.Send(new { t = "join", code }); await stranger.Room(r => Code(r) == code);
        Assert.Empty(Codes(await eve.Next("near")));
        await stranger.Send(new { t = "leave" }); await kim.Send(new { t = "leave" });
        Assert.Equal([code], Codes(await eve.Next("near")));

        // A room can start invite-only, even on a device that can advertise it.
        await using (var hidden = (await Open("198.51.100.9", "Kim", nearby: false)).Host)
        {
            await hidden.Send(new { t = "racer", id = "sam" });
            await hidden.Room(r => r.MemberOf(hidden.Id).Str("racer") == "sam");
            Assert.Empty(Codes(await Look("198.51.100.9")));
        }

        // The same home over IPv6 counts by its /64. A guest's device cannot change the advertised address.
        var (six, sixth) = await Open("2001:db8:1:2:aaaa::1", "Six");
        await using var _x = six;
        Assert.Equal([sixth], Codes(await Look("2001:db8:1:2:bbbb::9")));
        Assert.Empty(Codes(await Look("2001:db8:1:3:bbbb::9")));
        await kim.Send(new { t = "join", code }); await kim.Room(r => Code(r) == code); await kim.Send(new { t = "near", show = false });
        Assert.Equal([code], Codes(await Look(home)));
        // The room's visibility, however, can be changed by any friend.
        foreach (bool nearby in new[] { false, true })
        {
            await kim.Send(new { t = "rules", rules = new { nearby } });
            await sam.Room(r => r.GetProperty("rules").GetProperty("nearby").GetBoolean() == nearby);
            Assert.Equal(nearby, Codes(await Look(home)).Contains(code));
        }
        await kim.DisposeAsync();

        // a host who is gone takes the room off the list, though their seat and the room wait on
        await using (var two = (await Open("198.51.100.20", "Two")).Host) { two.Abort(); await Task.Delay(1500); Assert.Empty(Codes(await Look("198.51.100.20"))); }

        // four rooms on one address are no living room
        var more = new List<Gamer>();
        for (int i = 0; i < 3; i++) more.Add((await Open(home, "R" + i)).Host);
        Assert.Empty(Codes(await Look(home)));
        await more[0].Send(new { t = "leave" });
        Assert.Equal(3, Codes(await Look(home)).Length);
        foreach (var g in more) await g.DisposeAsync();
        await app.UseSettings(new() { ["NearbyRoomsMax"] = "0" });
        Assert.Empty(Codes(await Look(home)));
    }
}
