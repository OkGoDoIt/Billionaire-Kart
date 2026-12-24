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

    /// <summary>Books of this test's own.</summary>
    DeskBooks Books(bool hurry = false, IHostApplicationLifetime? host = null)
    {
        T Get<T>() where T : notnull => app.Factory.Services.GetRequiredService<T>(); host ??= Get<IHostApplicationLifetime>();
        return hurry ? new(Get<IServiceScopeFactory>(), Get<Twins>(), host, Get<ILogger<DeskBooks>>()) { Soonest = TimeSpan.Zero, Rest = 0 } : new(Get<IServiceScopeFactory>(), Get<Twins>(), host, Get<ILogger<DeskBooks>>());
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
    public async Task A_book_is_made_again_when_something_happened_and_keeps_what_did_not_change()
    {
        await app.UseSettings(); await using var gamer = await app.NewGamer();
        using var books = Books(); using var eager = Books(hurry: true);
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
