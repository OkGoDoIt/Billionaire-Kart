using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Rooms;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace BillionaireKart.Tests;

/// <summary>Who is one person: joined only by what is certain, or by the admin. Two people wrongly made one is the failure that matters here.</summary>
[Collection("app")]
public sealed class SamePersonTests(TestApp app)
{
    const string Safari = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1";
    const string Sydney = "1.128.0.5";   // Telstra in the test files
    async Task<T> Db<T>(Func<KartDb, Task<T>> ask) { using var scope = app.Factory.Services.CreateScope(); return await ask(scope.ServiceProvider.GetRequiredService<KartDb>()); }
    Task Do(Func<KartDb, Task> act) => Db(async db => { await act(db); return true; });

    /// <summary>One visit by an iPhone that says <paramref name="more"/> of itself. Returns the browser's cookie, as the browser would keep it.</summary>
    async Task<string?> Visit(Guid visitor, double minutesAgo, object? more = null, string? cookies = null, string origin = TestApp.Origin, string? from = Sydney, int minutes = 3, string? player = null)
    {
        long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), at = now - (long)(minutesAgo * 60_000);
        var v = JsonSerializer.SerializeToNode(new { landing = "home", device = "phone", platform = "ios", screen = new[] { 402, 874 }, dpr = 3, tz = "Australia/Sydney", gpu = "Apple GPU" })!.AsObject();
        foreach (var (k, x) in JsonSerializer.SerializeToNode(more ?? new { })!.AsObject()) v[k] = x?.DeepClone();
        v["visitor"] = visitor.ToString(); v["visit"] = Guid.NewGuid().ToString(); v["started"] = at;
        string? kept = cookies;
        for (int i = 0; i < 2; i++)   // the second report brings the cookie the first was given
        {
            var body = new { v, sent = now, live = false, active = minutes * 60, player, e = new[] { new { n = "boot", t = at + 500, s = 1, p = new { ms = 900 } }, new { n = "screen", t = at + minutes * 60_000L, s = 2, p = (object)new { name = "main" } } as object } };
            var req = new HttpRequestMessage(HttpMethod.Post, "/api/tally") { Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "text/plain") };
            req.Headers.Add("Origin", origin); req.Headers.TryAddWithoutValidation("User-Agent", Safari);
            if (from != null) req.Headers.Add("X-Forwarded-For", from);
            if (kept != null) req.Headers.Add("Cookie", kept);
            var res = await app.Http().SendAsync(req);
            Assert.Equal(HttpStatusCode.NoContent, res.StatusCode);
            if (res.Headers.TryGetValues("Set-Cookie", out var set) && set.FirstOrDefault(c => c.StartsWith("bk_browser=")) is { } c) { Assert.Contains("httponly", c); kept = (kept == null ? "" : kept + "; ") + c.Split(';')[0]; }
        }
        return kept;
    }
    async Task<bool> Same(params Guid[] visitors) { await Do(SamePerson.RefreshAsync); return (await Db(db => db.AnalyticsVisits.Where(v => visitors.Contains(v.VisitorId)).Select(v => v.PersonId).Distinct().ToListAsync())).Count == 1; }
    Task<Network> Net() => Db(Network.Load);

    [Fact]
    public async Task What_is_certain_joins_and_what_only_looks_alike_does_not()
    {
        await app.UseSettings();
        // Safari cleared the page's storage, and the Home Screen copy began with Safari's cookies: the same browser both times
        Guid before = Guid.NewGuid(), after = Guid.NewGuid(), home = Guid.NewGuid(), stranger = Guid.NewGuid();
        var cookie = await Visit(before, 60 * 24 * 9);
        await Visit(after, 600, new { nth = 1 }, cookie);
        await Visit(home, 300, new { standalone = true }, cookie);
        // another iPhone of the same kind, on the same Wi-Fi, right after: two people, for all anyone knows
        await Visit(stranger, 296);
        Assert.True(await Same(before, after, home));
        Assert.False(await Same(home, stranger));
        // they are one new person, not three
        Assert.Equal([false, true, true], await Db(db => db.AnalyticsVisits.Where(v => new[] { before, after, home }.Contains(v.VisitorId)).OrderBy(v => v.StartedAt).Select(v => v.Back).ToListAsync()));

        // One Game Center account on a phone and a TV; a made-up short one joins nothing; an app gets no cookie
        Guid phone = Guid.NewGuid(), tv = Guid.NewGuid(), odd = Guid.NewGuid(), other = Guid.NewGuid(); string account = Guid.NewGuid().ToString("N");
        Assert.Null(await Visit(phone, 200, new { browser = "app", app = "ios", hw = new { model = "iPhone18,1", account } }, origin: "bkapp://game"));
        await Visit(tv, 100, new { browser = "app", app = "tvos", device = "tv", hw = new { model = "AppleTV14,1", account } }, origin: "bkapp://game");
        await Visit(odd, 90, new { hw = new { account = "0" } }); await Visit(other, 80, new { hw = new { account = "0" } });
        Assert.True(await Same(phone, tv)); Assert.False(await Same(odd, other)); Assert.False(await Same(phone, home));

        // The same online player in a browser and an app
        await using var gamer = await app.NewGamer();
        Guid web = Guid.NewGuid(), inApp = Guid.NewGuid();
        await Visit(web, 70, cookies: gamer.Cookie); await Visit(inApp, 50, new { browser = "app" }, origin: "bkapp://game", player: gamer.Cookie["bk_player=".Length..]);
        Assert.True(await Same(web, inApp));

        // A simulator that only says so later was a test all along
        var sim = Guid.NewGuid();
        await Visit(sim, 40, new { browser = "app" }, origin: "bkapp://game"); await Visit(sim, 30, new { browser = "app", hw = new { emulator = true } }, origin: "bkapp://game");
        Assert.True(await Db(db => db.AnalyticsVisits.Where(v => v.VisitorId == sim).AllAsync(v => v.Automated)));

        // Deleting from the Home Screen copy takes what the same browser sent under its earlier ids, and nobody else's
        var delete = new HttpRequestMessage(HttpMethod.Post, "/api/player/delete") { Content = new StringContent(JsonSerializer.Serialize(new { visitor = home }), Encoding.UTF8, "application/json"), Headers = { { "Cookie", cookie }, { "Origin", TestApp.Origin } } };
        var gone = await app.Http().SendAsync(delete);
        Assert.Equal(HttpStatusCode.NoContent, gone.StatusCode);
        Assert.Contains(gone.Headers.GetValues("Set-Cookie"), c => c.StartsWith("bk_browser=;"));
        Assert.Equal(0, await Db(db => db.AnalyticsVisits.CountAsync(v => v.VisitorId == before || v.VisitorId == after || v.VisitorId == home)));
        Assert.True(await Db(db => db.AnalyticsVisits.AnyAsync(v => v.VisitorId == stranger)));
    }

    [Fact]
    public async Task The_admin_combines_and_separates_and_their_word_stands()
    {
        await app.UseSettings();
        await using var one = await app.NewGamer(); await using var two = await app.NewGamer();
        Guid a = Guid.NewGuid(), b = Guid.NewGuid(), c = Guid.NewGuid(), a2 = Guid.NewGuid();
        await Visit(a, 400, cookies: one.Cookie); await Visit(b, 300, new { screen = new[] { 1800, 1169 }, dpr = 2 }, cookies: two.Cookie); await Visit(c, 200, new { screen = new[] { 820, 1180 } });
        var admin = await AdminTests.SignedIn(app);
        async Task<string> Page(string q) { var res = await admin.GetAsync("/admin/analytics" + q); var html = WebUtility.HtmlDecode(await res.Content.ReadAsStringAsync()); Assert.True(res.IsSuccessStatusCode, q + "\n" + html); return html; }
        async Task Post(string path, params (string, string)[] fields)
        {
            var token = Regex.Match(await admin.GetStringAsync($"/admin/analytics/person?id={b}"), "name=\"__RequestVerificationToken\" type=\"hidden\" value=\"([^\"]+)\"").Groups[1].Value;
            var res = await admin.PostAsync("/admin/analytics" + path, new FormUrlEncodedContent(fields.Append(("__RequestVerificationToken", token)).Select(f => KeyValuePair.Create(f.Item1, f.Item2))));
            Assert.Equal(HttpStatusCode.Redirect, res.StatusCode);
            Assert.DoesNotContain("handler", res.Headers.Location!.ToString());
        }
        await Post("/person?handler=Name", ("id", b.ToString()), ("name", "Robin Teller"));
        await Post("?days=7&view=people&handler=Combine", ("who", a.ToString()), ("who", b.ToString()), ("who", c.ToString()));
        Assert.True(await Same(a, b, c));
        // one person everywhere: one node with both players, one name, one row, one new visitor
        var net = await Net(); var robin = net.Of(a)!;
        Assert.Same(robin, net.Of(one.Id)); Assert.Same(robin, net.Of(two.Id)); Assert.Same(robin, net.Of(c));
        Assert.Equal((3, "★ Robin Teller"), (robin.Visitors.Length, robin.Name));
        Assert.Equal(1, await Db(db => db.AnalyticsVisits.CountAsync(v => v.PersonId == robin.Id && !v.Back)));
        var page = await Page($"/person?id={c}");
        foreach (var shown in new[] { "Robin Teller", "The 3 browsers and apps they play in", "You combined them", "Also plays as", "Not them" }) Assert.Contains(shown, page);
        Assert.Single(Regex.Matches(await Page("?days=7&view=people&order=first"), "<td class=\"name\"><a [^>]*><span>[^<]*</span><span>★ Robin Teller"));

        // taken back for one of them, the others stay together, though it was the one they hung on
        await Post("/person?handler=Separate", ("id", b.ToString()), ("other", a.ToString()));
        Assert.True(await Same(b, c)); Assert.False(await Same(a, b));
        // and nothing that is otherwise certain joins them again
        await Visit(a2, 100, cookies: one.Cookie); await Visit(a, 90, cookies: two.Cookie);
        Assert.True(await Same(a, a2)); Assert.False(await Same(a, b)); Assert.False(await Same(a2, c));
        // until the admin says so
        await Post($"/person?handler=Same", ("id", a.ToString()), ("other", c.ToString()));
        Assert.True(await Same(a, a2, b, c));
        Assert.Equal(HttpStatusCode.Redirect, (await app.Http().PostAsync("/admin/analytics?handler=Combine", new FormUrlEncodedContent([KeyValuePair.Create("who", a.ToString())]))).StatusCode);
    }

    [Fact]
    public async Task Likely_pairs_are_suggested_with_reasons_and_unlikely_ones_never()
    {
        await app.UseSettings();
        await using var host = await app.NewGamer(); await using var guest = await app.NewGamer();
        // Safari, and a minute later the app, on what looks like one iPhone
        Guid safari = Guid.NewGuid(), appOn = Guid.NewGuid(), mac = Guid.NewGuid(), bigPhone = Guid.NewGuid(), wrongModel = Guid.NewGuid(), meanwhile = Guid.NewGuid(), farAway = Guid.NewGuid();
        await Visit(safari, 60); await Visit(appOn, 56, new { browser = "app", app = "ios", standalone = true, hw = new { model = "iPhone18,1", osVersion = "27.2" } }, origin: "bkapp://game");
        await Visit(mac, 500, new { platform = "desktop", device = "desktop", screen = new[] { 1800, 1169 }, dpr = 2 });   // their Mac, or their flatmate's
        await Visit(bigPhone, 700, new { screen = new[] { 440, 956 } });
        await Visit(wrongModel, 900, new { browser = "app", app = "ios", hw = new { model = "iPhone17,1", osVersion = "27.2" } }, origin: "bkapp://game");   // an iPhone 16 Pro has that screen as well
        await Visit(meanwhile, 59);   // at the same moment as the first
        await Visit(farAway, 52, new { tz = "Europe/London" });
        Guid[] here = [safari, appOn, mac, bigPhone, wrongModel, meanwhile, farAway];
        await Do(db => db.AnalyticsVisits.Where(v => here.Contains(v.VisitorId)).ExecuteUpdateAsync(u => u.SetProperty(v => v.Country, "AU").SetProperty(v => v.City, "Likely Creek")));
        async Task<List<Likeness>> Found() { var net = await Net(); return await Db(db => Likeness.Best(db, net, 50)); }
        bool Has(List<Likeness> all, Guid x, Guid y) => all.Any(l => l.A.Visitors.Concat(l.B.Visitors).ToHashSet().IsSupersetOf([x, y]));
        var found = await Found();
        var pair = Assert.Single(found, l => l.A.Visitors.Contains(safari) && l.B.Visitors.Contains(appOn) || l.A.Visitors.Contains(appOn) && l.B.Visitors.Contains(safari));
        Assert.Contains("Left the browser and opened the app a minute later", pair.Reasons);
        Assert.Contains("The same internet provider in Likely Creek", pair.Reasons);
        Assert.Equal("Very likely", pair.Word);
        foreach (var (x, y) in new[] { (safari, mac), (safari, bigPhone), (appOn, wrongModel), (safari, meanwhile), (safari, farAway), (appOn, farAway) }) Assert.False(Has(found, x, y));
        Assert.False(await Same(safari, appOn));   // suggested is not joined

        // who shares a room is two people
        await Visit(safari, 20, cookies: host.Cookie); await Visit(appOn, 10, new { browser = "app", app = "ios", hw = new { model = "iPhone18,1", osVersion = "27.2" } }, origin: "bkapp://game", player: guest.Cookie["bk_player=".Length..]);
        var at = DateTimeOffset.UtcNow.AddMinutes(-15);
        await Do(async db => { var room = Guid.NewGuid(); foreach (var p in new[] { host.Id, guest.Id }) db.RoomStays.Add(new RoomStay { Id = Guid.NewGuid(), Room = room, Code = "XXXX", PlayerId = p, JoinedAt = at, LeftAt = at.AddMinutes(5), Races = [1] }); await db.SaveChangesAsync(); });
        Assert.False(Has(await Found(), safari, appOn));
        await Do(db => db.RoomStays.Where(s => s.PlayerId == host.Id || s.PlayerId == guest.Id).ExecuteDeleteAsync());
        Assert.True(Has(await Found(), safari, appOn));
        // a no is remembered
        await Do(db => SamePerson.ApartAsync(db, safari, appOn));
        Assert.False(Has(await Found(), safari, appOn));
    }
}
