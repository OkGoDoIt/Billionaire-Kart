using System.Net;
using System.Net.Http.Json;
using System.Runtime.CompilerServices;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Desk;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace BillionaireKart.Tests;

/// <summary>When the admin's book is made again, and what it takes over from the last one. The races share the process with it, so it must not be made for nothing.</summary>
[Collection("app")]
public sealed class DeskBooksTests(TestApp app)
{
    async Task<T> Db<T>(Func<KartDb, Task<T>> ask) { using var scope = app.Factory.Services.CreateScope(); return await ask(scope.ServiceProvider.GetRequiredService<KartDb>()); }

    T Get<T>() where T : notnull => app.Factory.Services.GetRequiredService<T>();
    /// <summary>Books of this test's own, at the usual pace unless it says otherwise.</summary>
    DeskBooks Books(double soonest = 10, int rest = 30, double stale = 60, double unlooked = 300, double full = .9, IHostApplicationLifetime? host = null, Twins? twins = null) =>
        new(Get<IServiceScopeFactory>(), twins ?? Get<Twins>(), host ?? Get<IHostApplicationLifetime>(), Get<ILogger<DeskBooks>>())
        { Soonest = TimeSpan.FromSeconds(soonest), Rest = rest, Stale = TimeSpan.FromSeconds(stale), Unlooked = TimeSpan.FromSeconds(unlooked), Full = full };

    /// <summary>Holds up every load in its middle, once it has read the visits, for as long as <paramref name="meanwhile"/> takes. It gets a way to wait until a load is there.</summary>
    async Task Held(Func<Func<Task>, Task> meanwhile)
    {
        using var scope = app.Factory.Services.CreateScope(); var db = scope.ServiceProvider.GetRequiredService<KartDb>();
        await using var tx = await db.Database.BeginTransactionAsync(); await db.Database.ExecuteSqlRawAsync("LOCK TABLE known_people IN ACCESS EXCLUSIVE MODE");
        await meanwhile(async () =>
        {
            for (int i = 0; i < 200; i++)
            {
                if (await Db(d => d.Database.SqlQuery<bool>($"SELECT EXISTS (SELECT 1 FROM pg_locks WHERE NOT granted AND relation = 'known_people'::regclass) AS \"Value\"").FirstAsync())) return;
                await Task.Delay(50);
            }
            throw new InvalidOperationException("No load began.");
        });
    }

    /// <summary>One more report of a visit. Without events it is a heartbeat.</summary>
    async Task Tell(Guid visitor, Guid visit, params (int Seq, string Name, object Props)[] events)
    {
        long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(); using var http = app.Http(); http.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1");
        var v = new { visitor, visit, started = now - 60_000, landing = "home", device = "phone" };
        var res = await http.PostAsJsonAsync("/api/tally", new { v, sent = now, live = true, active = 40, e = events.Select(e => new { n = e.Name, s = e.Seq, t = now - 1000 + e.Seq, p = e.Props }) });
        Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);
    }

    /// <summary>What a watching page gets once nothing is left over from other tests.</summary>
    static async Task<DeskBook> Settled(DeskBooks books)
    {
        var last = await books.NewestAsync(default);
        for (int i = 0; i < 50; i++) { await Task.Delay(100); var next = await books.NewestAsync(default); if (next == last) return last; last = next; }
        throw new InvalidOperationException("The book is made again and again.");
    }

    [Fact]
    public async Task The_steering_a_new_player_was_given_is_kept_by_the_browser_and_stays_theirs()
    {
        await app.UseSettings(); using var books = Books(soonest: 0, rest: 0);
        async Task<string?> Race(Guid visitor, string? given, string controls = "touch", string? keeps = null, string origin = TestApp.Origin)
        {
            long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(); var visit = Guid.NewGuid(); using var http = app.Http();
            var req = new HttpRequestMessage(HttpMethod.Post, "/api/tally") { Content = JsonContent.Create(new { v = new { visitor, visit, started = now - 5000, landing = "home", device = "phone", steering_given = given }, sent = now, live = true, active = 5, e = new[] { new { n = "race_start", s = 1, t = now - 1000, p = new { race = 1, track = "davos", controls = new[] { controls }, racers = new[] { "elon" } } } } }) };
            req.Headers.Add("Origin", origin); req.Headers.TryAddWithoutValidation("User-Agent", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1"); if (keeps != null) req.Headers.Add("Cookie", keeps);
            var res = await http.SendAsync(req); Assert.Equal(HttpStatusCode.NoContent, res.StatusCode); return res.Headers.TryGetValues("Set-Cookie", out var set) ? set.FirstOrDefault(c => c.StartsWith("bk_steering=")) : null;
        }
        Guid fresh = Guid.NewGuid(), old = Guid.NewGuid(), desk = Guid.NewGuid(), native = Guid.NewGuid(), odd = Guid.NewGuid();
        // the page itself has to read it, so it is not hidden from scripts
        var cookie = await Race(fresh, "linear"); Assert.StartsWith("bk_steering=linear;", cookie); Assert.DoesNotContain("httponly", cookie, StringComparison.OrdinalIgnoreCase);
        Assert.Null(await Race(fresh, "grip", keeps: "bk_steering=linear")); Assert.Null(await Race(native, "fixed", origin: "bkapp://game")); Assert.Null(await Race(odd, "<b>"));
        // who had raced by touch before is not new to it, and who had only a keyboard is
        await Race(old, null); await Race(old, "smooth"); await Race(desk, null, "keyboard"); await Race(desk, "instant");
        var book = await Settled(books); Assert.Equal(["linear", null, "instant", "fixed", null], new[] { fresh, old, desk, native, odd }.Select(v => book.Of(v).Given));
    }

    [Fact]
    public async Task A_book_is_made_again_when_something_happened_and_keeps_what_did_not_change()
    {
        await app.UseSettings(); await using var gamer = await app.NewGamer();
        using var books = Books(); using var eager = Books(soonest: 0, rest: 0);
        Guid phone = Guid.NewGuid(), tablet = Guid.NewGuid(), visit = Guid.NewGuid(), other = Guid.NewGuid();
        await Tell(phone, visit, (1, "page", new { name = "front" }), (2, "boot", new { ms = 900 })); await Tell(tablet, other, (1, "boot", new { ms = 700 }));

        var first = await Settled(eager); Assert.True(first.Of(phone).Here);
        await Tell(phone, visit); Assert.Same(first, await eager.NewestAsync(default));   // a heartbeat is nothing new

        await Tell(phone, visit, (3, "share", new { how = "copied" }), (4, "share", new { how = "copied" })); var second = await eager.NewestAsync(default); Assert.NotSame(first, second);
        Assert.Equal(["page:front", "boot", "share:", "share:"], second.VisitById[visit].Moments.Select(m => m.What)); Assert.Equal(["page:front", "share:"], second.VisitById[visit].Did);
        Assert.Equal("copied", Assert.Single(second.VisitById[visit].Notes, n => n.Key == "share:").About); Assert.Equal((.9, .7), (second.VisitById[visit].Load, second.VisitById[other].Load));
        Assert.Same(first.VisitById[other].Done, second.VisitById[other].Done);

        // nobody has heard of them for a while
        await Db(db => db.AnalyticsVisits.Where(v => v.Id == visit).ExecuteUpdateAsync(u => u.SetProperty(v => v.LastSeenAt, v => v.LastSeenAt.AddMinutes(-4))));
        var third = await eager.NewestAsync(default); Assert.True(second.Of(phone).Here); Assert.False(third.Of(phone).Here);

        // the server found out that two are one, and nothing else happened
        await Db(db => db.AnalyticsVisits.Where(v => v.Id == visit || v.Id == other).ExecuteUpdateAsync(u => u.SetProperty(v => v.PlayerId, gamer.Id)));
        await Db(async db => { await SamePerson.RefreshAsync(db); return true; }); Assert.NotSame(third.Of(phone), third.Of(tablet)); var fourth = await eager.NewestAsync(default); Assert.Same(fourth.Of(phone), fourth.Of(tablet));

        // at the usual pace one that was just made does for now, until the owner changes something
        var usual = await books.GetAsync(); await Tell(phone, visit, (5, "boot", new { ms = 800 })); Assert.Same(usual, await books.NewestAsync(default)); books.Forget(); Assert.NotSame(usual, await books.GetAsync());
    }

    [Fact]
    public async Task There_is_one_load_at_a_time_and_none_for_nobody_or_after_the_server_was_told_to_stop()
    {
        await app.UseSettings(); using var gone = new CancellationTokenSource(); await gone.CancelAsync();
        using var books = Books();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => books.GetAsync(gone.Token));
        var all = await Task.WhenAll(Enumerable.Range(0, 8).Select(_ => Task.Run(() => books.GetAsync()))); Assert.Single(all.Distinct());
        var dropped = await Weak(books); all = []; await Task.Delay(100); books.Drop(); Assert.False(dropped.IsAlive, "The memory did not go back.");

        using var stopping = Books(host: new Stopping(gone.Token));
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => stopping.GetAsync());
    }

    [Fact]
    public async Task What_the_owner_changed_during_a_load_is_in_the_next_page_and_a_stop_ends_a_load()
    {
        await app.UseSettings(); using var stop = new CancellationTokenSource(); using var books = Books(); using var stopping = Books(host: new Stopping(stop.Token));
        Task<DeskBook>? before = null, after = null;
        await Held(async begun =>
        {
            before = books.NewestAsync(default); await begun(); books.Forget(); after = books.GetAsync();
        });
        Assert.NotSame(await before!, await after!); Assert.Same(await after!, await books.GetAsync());

        await Held(async begun =>
        {
            var page = stopping.GetAsync(); await begun(); await stop.CancelAsync();
            await Assert.ThrowsAnyAsync<OperationCanceledException>(() => page.WaitAsync(TimeSpan.FromSeconds(10)));
        });
    }

    [Fact]
    public async Task A_name_a_ban_and_a_problem_that_is_fixed_are_put_into_the_book_that_is_there()
    {
        await app.UseSettings(); await using var gamer = await app.NewGamer(); Guid phone = Guid.NewGuid(), visit = Guid.NewGuid(); await Tell(phone, visit, (1, "boot", new { ms = 900 }), (2, "error", new { message = "TypeError: " + phone, where = "src/a.js:1:1" }));
        await Db(db => db.AnalyticsVisits.Where(v => v.Id == visit).ExecuteUpdateAsync(u => u.SetProperty(v => v.PlayerId, gamer.Id)));
        var admin = await app.Admin; var book = await app.Book(); var p = book.Of(phone); var problem = book.VisitById[visit].Reports[0].Problem; string page = $"/admin/people/all/{p.Key}", called = p.Name; long revision = book.Revision; Assert.False(p.Star);
        async Task Same(string what) { Assert.True(ReferenceEquals(book, await Get<DeskBooks>().GetAsync()), what); Assert.True(book.Revision > revision, what); revision = book.Revision; }   // and a watching page hears of it

        var named = await admin.Press(page, "name", new() { ["id"] = p.Key, ["name"] = "Pat from work" }); await Same("name"); Assert.Equal(("Pat from work", true, true), (p.Name, p.Star, p.Friend)); Assert.Contains("Pat from work", named.Html);
        await admin.Undo(named); await Same("name, taken back"); Assert.Equal((called, false, false), (p.Name, p.Star, p.Friend));
        var home = await admin.Press(page, "home", new() { ["id"] = p.Key, ["country"] = "FR" }); await Same("home"); Assert.Equal((null, "FR"), p.Home); await admin.Undo(home); await Same("home, taken back"); Assert.Null(p.Home);
        var ban = await admin.Press(page, "ban", new() { ["id"] = p.Key }); await Same("ban"); Assert.True(p.Banned); await admin.Undo(ban); await Same("ban, taken back"); Assert.False(p.Banned);
        var done = await admin.Press($"/admin/problems/current/p{problem.Id}", "fixed", new() { ["id"] = $"{problem.Id}" }); await Same("fixed"); Assert.False(problem.Open); await admin.Undo(done); await Same("fixed, taken back"); Assert.True(problem.Open);

        // a load that goes on may have read it from before
        using var books = Books(); Task<DeskBook>? before = null, after = null; await books.GetAsync(); books.Forget();
        await Held(async begun => { before = books.NewestAsync(default); await begun(); await books.PutAsync(Touched.Names); after = books.GetAsync(); });
        Assert.NotSame(await before!, await after!);
    }

    [Fact]
    public async Task The_next_load_waits_in_proportion_to_the_last_except_for_somebody_who_comes_back()
    {
        await app.UseSettings(); using var books = Books(soonest: 0, rest: 1_000_000); using var back = Books(soonest: 0, rest: 1_000_000, stale: .5);
        Guid phone = Guid.NewGuid(), visit = Guid.NewGuid();
        DeskBook first = await books.GetAsync(), old = await back.GetAsync(); await Tell(phone, visit, (1, "boot", new { ms = 900 }));
        Assert.Same(first, await books.NewestAsync(default)); Assert.Same(first, await books.GetAsync());

        await Task.Delay(1000); Assert.Null(old.Find(phone.ToString())); Assert.NotNull((await back.GetAsync()).Find(phone.ToString()));
    }

    [Fact]
    public async Task The_book_goes_by_itself_when_nobody_looks_and_before_the_next_one_when_memory_is_short()
    {
        await app.UseSettings(); using var alone = Books(unlooked: .3); var book = await Weak(alone);
        for (int i = 0; i < 100 && book.IsAlive; i++) await Task.Delay(100);
        Assert.False(book.IsAlive, "It is still there.");

        using var full = Books(full: 0); book = await Weak(full); Task<DeskBook>? next = null;
        await Held(async begun =>
        {
            full.Forget(); next = full.GetAsync(); await begun();
            GC.Collect(); GC.WaitForPendingFinalizers(); GC.Collect(); Assert.False(book.IsAlive, "Both were there at once.");
        });
        Assert.NotEmpty((await next!).Releases.Concat<object>((await next!).Visits));
    }

    [Fact]
    public async Task Pairs_found_after_a_load_come_into_the_book_that_is_there_unless_the_owner_spoke_meanwhile()
    {
        await app.UseSettings(); Guid safari = Guid.NewGuid(), copy = Guid.NewGuid(), a = Guid.NewGuid(), b = Guid.NewGuid();
        await Tell(safari, a, (1, "boot", new { ms = 900 })); await Tell(copy, b, (1, "boot", new { ms = 900 })); string[] screen = ["""{"screen": [377, 811], "dpr": 3, "gpu": "Adreno 750"}""", $"Pair Creek {safari}"];
        await Db(db => db.Database.ExecuteSqlAsync($"UPDATE analytics_visits SET context = context || {screen[0]}::jsonb, system = 'iOS 26.9', country = 'AU', city = {screen[1]}, provider = 'Pair Net' WHERE id IN ({a}, {b})"));
        await Db(db => db.Database.ExecuteSqlAsync($"UPDATE analytics_visits SET started_at = started_at - interval '6 minutes', last_seen_at = last_seen_at - interval '5 minutes' WHERE id = {a}"));
        bool Asks(DeskBook book) => book.Alike.Any(t => t.A == book.Of(safari) && t.B == book.Of(copy) || t.A == book.Of(copy) && t.B == book.Of(safari));

        var slow = new Slow(Get<IServiceScopeFactory>()); var twins = new Twins(slow, Get<ILogger<Twins>>()) { AMoment = TimeSpan.FromMilliseconds(50) }; using var books = Books(rest: 1_000_000, twins: twins);
        var book = await books.GetAsync(); Assert.False(Asks(book)); Assert.False(book.AlikeKnown); int things = book.Keep("things", () => 1); long revision = book.Revision;
        slow.Go.Set(); for (int i = 0; i < 100 && twins.Changes == 0; i++) await Task.Delay(100);
        Assert.Same(book, await books.NewestAsync(default)); Assert.True(Asks(book)); Assert.True(book.AlikeKnown); Assert.NotEqual(revision, book.Revision); Assert.Equal(2, book.Keep("things", () => things + 1));

        // what a comparison finds that began before the owner said who is whom is not taken
        slow = new Slow(Get<IServiceScopeFactory>()); twins = new Twins(slow, Get<ILogger<Twins>>()) { AMoment = TimeSpan.FromSeconds(30) };
        await Db(async db => { var asked = twins.AskAsync(book, db); await slow.Began.Task; twins.Forget(); slow.Go.Set(); await asked; return true; });
        Assert.Equal(0, twins.Changes); Assert.False(Asks(book));
    }

    /// <summary>The database comes only once it is let go.</summary>
    sealed class Slow(IServiceScopeFactory real) : IServiceScopeFactory
    {
        public readonly ManualResetEventSlim Go = new(); public readonly TaskCompletionSource Began = new(TaskCreationOptions.RunContinuationsAsynchronously);
        public IServiceScope CreateScope() { Began.TrySetResult(); Go.Wait(TimeSpan.FromSeconds(30)); return real.CreateScope(); }
    }

    [MethodImpl(MethodImplOptions.NoInlining)]
    static async Task<WeakReference> Weak(DeskBooks books) { books.Forget(); return new(await books.GetAsync()); }

    sealed class Stopping(CancellationToken now) : IHostApplicationLifetime
    {
        public CancellationToken ApplicationStarted => default;
        public CancellationToken ApplicationStopping => now;
        public CancellationToken ApplicationStopped => default;
        public void StopApplication() { }
    }
}
