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
    async Task<string?> Visit(Guid visitor, double minutesAgo, object? more = null, string? cookies = null, string origin = TestApp.Origin, string? from = Sydney, int minutes = 3, string? player = null, string agent = Safari)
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
            req.Headers.Add("Origin", origin); req.Headers.TryAddWithoutValidation("User-Agent", agent);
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

        // One iCloud account on a phone and a Mac; a made-up short one joins nothing; an app gets no cookie
        Guid phone = Guid.NewGuid(), mac = Guid.NewGuid(), odd = Guid.NewGuid(), other = Guid.NewGuid(); string account = Guid.NewGuid().ToString("N");
        Assert.Null(await Visit(phone, 200, new { browser = "app", app = "ios", hw = new { model = "iPhone18,1", account } }, origin: "bkapp://game"));
        await Visit(mac, 100, new { browser = "app", app = "macos", device = "desktop", hw = new { model = "Mac17,9", account } }, origin: "bkapp://game");
        await Visit(odd, 90, new { hw = new { account = "0" } }); await Visit(other, 80, new { hw = new { account = "0" } });
        Assert.True(await Same(phone, mac)); Assert.False(await Same(odd, other)); Assert.False(await Same(phone, home));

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
        await Do(async db =>
        {
            db.KnownPeople.Add(new KnownPerson { VisitorId = before, Name = "Earlier visit", SetAt = DateTimeOffset.UtcNow });
            await db.SaveChangesAsync();
        });
        var delete = new HttpRequestMessage(HttpMethod.Post, "/api/player/delete") { Content = new StringContent(JsonSerializer.Serialize(new { visitor = home }), Encoding.UTF8, "application/json"), Headers = { { "Cookie", cookie }, { "Origin", TestApp.Origin } } };
        var gone = await app.Http().SendAsync(delete);
        Assert.Equal(HttpStatusCode.NoContent, gone.StatusCode);
        Assert.Contains(gone.Headers.GetValues("Set-Cookie"), c => c.StartsWith("bk_browser=;"));
        Assert.Equal(0, await Db(db => db.AnalyticsVisits.CountAsync(v => v.VisitorId == before || v.VisitorId == after || v.VisitorId == home)));
        Assert.False(await Db(db => db.KnownPeople.AnyAsync(k => k.VisitorId == before)));
        Assert.True(await Db(db => db.AnalyticsVisits.AnyAsync(v => v.VisitorId == stranger)));
    }

    [Fact]
    public async Task The_admin_combines_and_separates_and_their_word_stands()
    {
        await app.UseSettings();
        await using var one = await app.NewGamer(); await using var two = await app.NewGamer();
        Guid a = Guid.NewGuid(), b = Guid.NewGuid(), c = Guid.NewGuid(), a2 = Guid.NewGuid();
        await Visit(a, 400, cookies: one.Cookie); await Visit(b, 300, new { screen = new[] { 1800, 1169 }, dpr = 2 }, cookies: two.Cookie); await Visit(c, 200, new { screen = new[] { 820, 1180 } });
        var admin = await app.Admin;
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
        // Safari, and a minute later a Home Screen copy, on what looks like one iPhone
        Guid safari = Guid.NewGuid(), homeScreen = Guid.NewGuid(), mac = Guid.NewGuid(), bigPhone = Guid.NewGuid(), nativeApp = Guid.NewGuid(), meanwhile = Guid.NewGuid(), farAway = Guid.NewGuid();
        await Visit(safari, 60); await Visit(homeScreen, 56, new { standalone = true });
        await Visit(mac, 500, new { platform = "desktop", device = "desktop", screen = new[] { 1800, 1169 }, dpr = 2 });   // their Mac, or their flatmate's
        await Visit(bigPhone, 700, new { screen = new[] { 440, 956 } });
        await Visit(nativeApp, 900, new { browser = "app", app = "ios", edition = "store", hw = new { model = "iPhone18,1", osVersion = "27.2" } }, origin: "bkapp://game");
        await Visit(meanwhile, 59);   // at the same moment as the first
        await Visit(farAway, 52, new { tz = "Europe/London" });
        Guid[] here = [safari, homeScreen, mac, bigPhone, nativeApp, meanwhile, farAway];
        await Do(db => db.AnalyticsVisits.Where(v => here.Contains(v.VisitorId)).ExecuteUpdateAsync(u => u.SetProperty(v => v.Country, "AU").SetProperty(v => v.City, "Likely Creek")));
        async Task<List<Likeness>> Found() { var net = await Net(); return await Db(db => Likeness.Best(db, net, 50)); }
        bool Has(List<Likeness> all, Guid x, Guid y) => all.Any(l => l.A.Visitors.Concat(l.B.Visitors).ToHashSet().IsSupersetOf([x, y]));
        var found = await Found();
        Assert.DoesNotContain(found, l => l.A.Visitors.Contains(nativeApp) || l.B.Visitors.Contains(nativeApp));
        var pair = Assert.Single(found, l => l.A.Visitors.Contains(safari) && l.B.Visitors.Contains(homeScreen) || l.A.Visitors.Contains(homeScreen) && l.B.Visitors.Contains(safari));
        Assert.Contains("Left the browser and opened the installed game a minute later", pair.Reasons);
        Assert.Contains("The same internet provider in Likely Creek", pair.Reasons);
        Assert.Equal("Very likely", pair.Word);
        foreach (var (x, y) in new[] { (safari, mac), (safari, bigPhone), (homeScreen, nativeApp), (safari, meanwhile), (safari, farAway), (homeScreen, farAway) }) Assert.False(Has(found, x, y));
        Assert.False(await Same(safari, homeScreen));   // suggested is not joined

        // who shares a room is two people
        await Visit(safari, 20, cookies: host.Cookie); await Visit(homeScreen, 10, new { standalone = true }, cookies: guest.Cookie);
        var at = DateTimeOffset.UtcNow.AddMinutes(-15);
        await Do(async db => { var room = Guid.NewGuid(); foreach (var p in new[] { host.Id, guest.Id }) db.RoomStays.Add(new RoomStay { Id = Guid.NewGuid(), Room = room, Code = "XXXX", PlayerId = p, JoinedAt = at, LeftAt = at.AddMinutes(5), Races = [1] }); await db.SaveChangesAsync(); });
        Assert.False(Has(await Found(), safari, homeScreen));
        await Do(db => db.RoomStays.Where(s => s.PlayerId == host.Id || s.PlayerId == guest.Id).ExecuteDeleteAsync());
        Assert.True(Has(await Found(), safari, homeScreen));
        // a no is remembered
        await Do(db => SamePerson.ApartAsync(db, safari, homeScreen));
        Assert.False(Has(await Found(), safari, homeScreen));
    }

    /// <summary>A phone on a carrier that places it in another state, and Safari giving a made-up screen.</summary>
    [Fact]
    public async Task A_carriers_far_off_city_and_a_made_up_screen_do_not_hide_a_match()
    {
        await app.UseSettings();
        Guid otherBrowser = Guid.NewGuid(), safari = Guid.NewGuid(), elsewhere = Guid.NewGuid();
        await Visit(otherBrowser, 900, new { standalone = true }, from: null);
        await Visit(safari, 894, new { screen = new[] { 414, 896 }, view = new[] { 402, 660 } }, from: null);
        await Visit(elsewhere, 880, from: null);
        Assert.StartsWith("iPhone 16 Pro, 17", await Db(db => db.AnalyticsVisits.Where(v => v.VisitorId == safari).Select(v => v.Model).SingleAsync()));
        async Task Place(Guid who, string city, string provider, string? connection) => await Do(db => db.AnalyticsVisits.Where(v => v.VisitorId == who).ExecuteUpdateAsync(u => u.SetProperty(v => v.Country, "US").SetProperty(v => v.City, city).SetProperty(v => v.Provider, provider).SetProperty(v => v.Connection, connection)));
        await Place(otherBrowser, "Bay Town", "Phone Company", "cellular"); await Place(safari, "Desert Town", "Phone Company", "cellular?"); await Place(elsewhere, "Boston", "Harbor Cable", "wifi");
        var net = await Net(); var found = await Db(db => Likeness.Best(db, net, 100));
        var pair = Assert.Single(found, l => l.A.Visitors.Concat(l.B.Visitors).ToHashSet().SetEquals([otherBrowser, safari]));
        Assert.Contains("Both on Phone Company", pair.Reasons);
        // a home connection in another city does say something
        await Place(safari, "Desert Town", "Desert Cable", "wifi"); await Place(otherBrowser, "Bay Town", "Bay Cable", "wifi");
        Assert.DoesNotContain(await Db(db => Likeness.Best(db, net, 100)), l => l.A.Visitors.Concat(l.B.Visitors).ToHashSet().SetEquals([otherBrowser, safari]));
    }

    [Fact]
    public async Task Testing_is_in_no_figure_however_it_is_done_and_the_admin_can_say_so_too()
    {
        await app.UseSettings();
        const string Chrome = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36";
        Guid claude = Guid.NewGuid(), dev = Guid.NewGuid(), runner = Guid.NewGuid(), early = Guid.NewGuid(), driven = Guid.NewGuid(), real = Guid.NewGuid(), desktop = Guid.NewGuid(), atWork = Guid.NewGuid();
        object desk(string? store = null) => new { device = "desktop", platform = "desktop", browser = store == null ? "chrome" : "app", app = store == null ? null : "windows", app_store = store, screen = new[] { 1024, 768 } };
        await Visit(claude, 50, desk(), agent: Chrome.Replace("Chrome/", "Claude/19.28495.1 Chrome/")); await Visit(dev, 50, desk("dev"), origin: "bkapp://game", agent: Chrome + " Electron/45.7.0 BillionaireKart/1.0.0");
        await Visit(early, 50, desk(), agent: Chrome + " Electron/45.7.0"); await Visit(driven, 50, new { webdriver = true }); await Visit(real, 50, desk(), agent: Chrome); await Visit(desktop, 50, desk("direct"), origin: "bkapp://game", agent: Chrome + " Electron/45.7.0 BillionaireKart/1.0.0");
        Task<bool> Left(Guid who) => Db(db => db.AnalyticsVisits.Where(v => v.VisitorId == who).AllAsync(v => v.Automated));
        foreach (var who in new[] { claude, dev, early, driven }) Assert.True(await Left(who));
        foreach (var who in new[] { real, desktop }) Assert.False(await Left(who));   // someone in Chrome, and someone with the desktop app
        using (var app_ = JsonDocument.Parse("{\"app\":\"windows\",\"app_store\":\"direct\"}")) using (var web = JsonDocument.Parse("{}"))
        {
            Assert.True(Testing.Is(app_.RootElement, Chrome, "Microsoft Corporation"));   // a GitHub machine trying the app
            Assert.False(Testing.Is(web.RootElement, Chrome, "Microsoft Corporation"));   // somebody at Microsoft
            Assert.False(Testing.Is(app_.RootElement, Chrome, "Google LLC"));
        }

        using var renderer = JsonDocument.Parse("""{"tz":"Etc/Unknown","gpu":"ANGLE SwiftShader"}""");
        Assert.True(Testing.Is(renderer.RootElement, Chrome, "Internet Archive"));
        Assert.False(Testing.Is(renderer.RootElement, Chrome, "Another network"));
        using var ordinary = JsonDocument.Parse("{}");
        Assert.False(Testing.Is(ordinary.RootElement, Chrome, "Internet Archive"));
        Assert.True(Testing.Is(ordinary.RootElement, "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; Shap-User/0.1.0", null));   // a page fetcher that names itself, and has no graphics to play on

        // Machines that say nothing of themselves, each beside the players it must not be taken for.
        const string iPhone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1", Linux = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36", Windows = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";
        const string Rented = "ANGLE (NVIDIA Corporation, NVIDIA L40S-3Q/PCI/SSE2, OpenGL 4.5.0)";
        static string Tab(string gpu, int bars) => JsonSerializer.Serialize(new { gpu, screen = new[] { 1280, 800 }, view = new[] { 1280, 800 - bars } });
        foreach (var (test, said, agent, network) in new (bool, string, string, string?)[]
        {
            // App Review, and people at Apple: with TestFlight, with the store's app on the office Wi-Fi, before the app has answered, and in Safari
            (true, """{"app":"ios","app_store":"appstore","hw":{"network":"wired"}}""", iPhone, "Apple Inc."),
            (true, """{"app":"ipados","app_store":"appstore","hw":{"network":"wired"}}""", iPhone, "Apple Inc."),
            (false, """{"app":"ios","app_store":"appstore","hw":{"network":"wired","installer":"testflight"}}""", iPhone, "Apple Inc."),
            (false, """{"app":"ios","app_store":"appstore","hw":{"network":"wifi"}}""", iPhone, "Apple Inc."),
            (false, """{"app":"ios","app_store":"appstore"}""", iPhone, "Apple Inc."), (false, """{"cores":4}""", iPhone, "Apple Inc."),
            // an iPhone on a cable somewhere else, through Private Relay, and at a company
            (false, """{"app":"ios","app_store":"appstore","hw":{"network":"wired"}}""", iPhone, "Comcast Cable Communications, LLC"),
            (false, """{"cores":4}""", iPhone, "Cloudflare, Inc."), (false, """{"cores":4}""", iPhone, "Akamai Technologies, Inc."), (false, """{"cores":4}""", iPhone, "Microsoft Corporation"), (false, """{"cores":4}""", iPhone, "Facebook, Inc."),
            // the rented browser, and people: with its bars, on another service with the same card, on a cloud computer, on a VPN there, and at home
            (true, Tab(Rented, 0), Linux, "Leaseweb USA, Inc."), (false, Tab(Rented, 87), Linux, "Leaseweb USA, Inc."),
            (false, Tab(Rented, 0), Linux, "Amazon.com, Inc."), (false, Tab("ANGLE (NVIDIA, NVIDIA Tesla T4 Direct3D11)", 0), Windows, "Leaseweb USA, Inc."),
            (false, Tab("ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 4060/PCI/SSE2, OpenGL 4.5.0)", 0), Linux, "Leaseweb USA, Inc."), (false, Tab("ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 4060/PCI/SSE2, OpenGL 4.5.0)", 0), Linux, null),
            // Safari in a simulator, and iPhones: as they are, one with 8 cores some day, and in Brave, which makes the number up
            (true, """{"cores":8,"prefs":{"p3":true}}""", iPhone, null), (false, """{"cores":4,"prefs":{"p3":true}}""", iPhone, null), (false, """{"cores":8,"prefs":{"p3":true,"hdr":true}}""", iPhone, null),
            (false, """{"cores":8,"prefs":{"p3":true}}""", iPhone + " Brave/1", null), (false, """{"cores":18,"mem":32,"prefs":{}}""", iPhone, null),   // and somebody trying out Chrome's phone view
            // a MacBook with a touchscreen, which older games took for an iPad, and Chrome on an iPad
            (false, """{"platform":"ios","cores":18,"mem":32,"ua":{"platform":"macOS"}}""", Chrome, null), (false, """{"platform":"ios","cores":4}""", Chrome.Replace("Chrome/", "CriOS/"), null),
            // Facebook's looks at a link, and people who work there
            (true, """{"cores":4,"mem":32}""", iPhone, "Facebook, Inc."), (true, """{"ua":{"platform":"Linux"}}""", Windows, "Facebook, Inc."), (false, """{"ua":{"platform":"Windows"}}""", Windows, "Facebook, Inc."), (false, """{"ua":{"platform":"Linux"}}""", Linux, "Facebook, Inc."),
            (false, """{"app":"linux","app_store":"snap","gpu":"ANGLE (Mesa, llvmpipe (LLVM 20.1.2 128 bits))"}""", Linux, null),   // a computer without a graphics driver
        })
        {
            using var visit = JsonDocument.Parse(said);
            Assert.True(test == Testing.Is(visit.RootElement, agent, network), $"{said} from {network}, {agent}");
        }

        var admin = await app.Admin;
        async Task Mark(Guid who, bool on)
        {
            var token = Regex.Match(await admin.GetStringAsync($"/admin/analytics/person?id={who}"), "name=\"__RequestVerificationToken\" type=\"hidden\" value=\"([^\"]+)\"").Groups[1].Value;
            Assert.Equal(HttpStatusCode.Redirect, (await admin.PostAsync("/admin/analytics/person?handler=Testing", new FormUrlEncodedContent(new Dictionary<string, string> { ["id"] = who.ToString(), ["on"] = on ? "true" : "false", ["__RequestVerificationToken"] = token }))).StatusCode);
        }
        await Mark(real, true); await Visit(real, 10, desk(), agent: Chrome);   // and whatever it does from now on
        Assert.True(await Left(real)); Assert.Null((await Net()).Of(real));
        Assert.Contains("Left out as testing", await admin.GetStringAsync($"/admin/analytics/person?id={real}"));
        Assert.Contains("The browser in Claude", await admin.GetStringAsync("/admin/analytics?days=7&view=people"));
        await Mark(real, false);
        Assert.False(await Left(real)); Assert.NotNull((await Net()).Of(real));

        // A wrong guess can be seen and undone: it has a page, and once counted it stays counted, whatever the rule says of its next visit.
        var guessed = Guid.NewGuid();
        await Visit(guessed, 50, new { cores = 8, prefs = new { p3 = true } });
        Assert.True(await Left(guessed)); Assert.Null((await Net()).Of(guessed));
        var left = WebUtility.HtmlDecode(await admin.GetStringAsync("/admin/analytics?days=7&view=people"));
        Assert.Contains($"person?id={guessed}", left);
        foreach (string group in new[] { "Not players:", "Simulators", "Automated browsers", "Development builds" }) Assert.Contains(group, left);   // each with its reason
        Assert.Equal(["simulator"], await Db(db => db.AnalyticsVisits.Where(v => v.VisitorId == guessed).Select(v => v.LeftOut!).ToListAsync()));
        await Mark(guessed, false); await Visit(guessed, 10, new { cores = 8, prefs = new { p3 = true } });
        Assert.False(await Left(guessed)); Assert.NotNull((await Net()).Of(guessed));
    }

    /// <summary>Presses one of the admin's buttons, on the page it is on.</summary>
    async Task Press(string page, string handler, params (string, string)[] fields)
    {
        var admin = await app.Admin; string path = page.Split('?')[0];
        var token = Regex.Match(await admin.GetStringAsync(page), "name=\"__RequestVerificationToken\" type=\"hidden\" value=\"([^\"]+)\"").Groups[1].Value;
        var res = await admin.PostAsync($"{path}?handler={handler}", new FormUrlEncodedContent(fields.Append(("__RequestVerificationToken", token)).Select(f => KeyValuePair.Create(f.Item1, f.Item2))));
        Assert.Equal(HttpStatusCode.Redirect, res.StatusCode);
    }
    static string Person(Guid visitor) => $"/admin/analytics/person?id={visitor}";
    async Task<string> Read(string page) => WebUtility.HtmlDecode(await (await app.Admin).GetStringAsync(page));

    [Fact]
    public async Task Left_out_and_counted_are_said_of_the_person_and_last()
    {
        await app.UseSettings();
        await using var gamer = await app.NewGamer();
        Guid mac = Guid.NewGuid(), cleared = Guid.NewGuid(), phone = Guid.NewGuid(), stranger = Guid.NewGuid();
        Task<bool> Left(Guid who) => Db(db => db.AnalyticsVisits.Where(v => v.VisitorId == who).AllAsync(v => v.Automated));
        var cookies = await Visit(mac, 500, cookies: gamer.Cookie); await Visit(stranger, 490);
        await Press(Person(mac), "Name", ("id", mac.ToString()), ("name", "Test Pilot"));
        await Press(Person(mac), "Testing", ("id", mac.ToString()), ("on", "true"));
        // the same browser after its storage was cleared, and a new phone with the same online name
        await Visit(cleared, 400, new { nth = 1 }, cookies!.Split("; ").Single(c => c.StartsWith("bk_browser="))); await Visit(phone, 300, cookies: gamer.Cookie);
        Assert.True(await Same(mac, cleared, phone));
        foreach (var who in new[] { mac, cleared, phone }) Assert.True(await Left(who));
        Assert.False(await Left(stranger)); Assert.Null((await Net()).Of(phone));
        // Somebody else's after all: counted, on its own, and the name stays where it was, though it was given to the one that leaves
        await Press(Person(phone), "Separate", ("id", phone.ToString()), ("other", mac.ToString()));
        Assert.False(await Left(mac)); Assert.True(await Left(cleared)); Assert.True(await Left(phone));
        Assert.Contains("★ Test Pilot", await Read(Person(phone))); Assert.DoesNotContain("★ Test Pilot", await Read(Person(mac)));
        await Press(Person(mac), "Name", ("id", mac.ToString()), ("name", "Somebody Else"));   // who has played as the same player
        Assert.Contains("★ Test Pilot", await Read(Person(phone)));
        await Press(Person(phone), "Testing", ("id", phone.ToString()), ("on", "false"));
        Assert.False(await Left(cleared)); Assert.False(await Left(phone));

        // Counted against a rule, for good. A visit that says itself that it is driven stays out, and takes no other with it.
        var pane = Guid.NewGuid(); string claude = Safari + " Claude/19.28495.1";
        await Visit(pane, 200, agent: claude); await Visit(pane, 190, new { webdriver = true }, agent: claude);
        Assert.True(await Left(pane));
        await Press(Person(pane), "Testing", ("id", pane.ToString()), ("on", "false"));
        await Visit(pane, 100, agent: claude); await Visit(pane, 90, new { webdriver = true }); await Visit(pane, 80);
        await Do(SamePerson.RefreshAsync);
        Assert.Equal([false, true, false, true, false], await Db(db => db.AnalyticsVisits.Where(v => v.VisitorId == pane).OrderBy(v => v.StartedAt).Select(v => v.Automated).ToListAsync()));
        using var plain = JsonDocument.Parse("{}");
        Assert.False(Testing.Is(plain.RootElement, "Mozilla/5.0 (Linux; Android 11; CUBOT X50) AppleWebKit/537.36 Chrome/142.0.0.0 Mobile Safari/537.36", null));   // a phone, and no crawler
    }

    [Fact]
    public async Task A_ban_is_the_persons_and_follows_them_to_a_new_record_and_to_nobody_else()
    {
        await app.UseSettings();
        await using var one = await app.NewGamer(); await using var two = await app.NewGamer(); await using var bystander = await app.NewGamer(); await using var older = await app.NewGamer();
        async Task<bool> Banned(Gamer g) { var req = new HttpRequestMessage(HttpMethod.Post, "/api/session"); req.Headers.Add("Cookie", g.Cookie); return (await app.Http().SendAsync(req)).StatusCode == HttpStatusCode.Forbidden; }
        Guid phone = Guid.NewGuid(), laptop = Guid.NewGuid(), theirs = Guid.NewGuid(), install = Guid.NewGuid(), back = Guid.NewGuid(), mine = Guid.NewGuid();
        var cookies = await Visit(phone, 500, cookies: one.Cookie); await Visit(laptop, 400, cookies: two.Cookie); await Visit(theirs, 390, cookies: bystander.Cookie);
        // a driven browser that has carried both of their records joins nobody
        await Visit(install, 380, new { webdriver = true }, one.Cookie); await Visit(install, 370, new { webdriver = true }, bystander.Cookie);
        await Do(db => SamePerson.CombineAsync(db, [phone, laptop]));
        Assert.Contains("under both online names", await Read($"/admin/players?playerId={one.Id}"));
        await Press($"/admin/players?playerId={one.Id}", "Ban", ("id", one.Id.ToString()));
        Assert.True(await Banned(one)); Assert.True(await Banned(two)); Assert.False(await Banned(bystander));
        Assert.Contains("Banned</span>", await Read(Person(phone))); Assert.Contains("Banned</span>", await Read(Person(laptop)));

        // back in the same browser, on a record made since; one from before the ban is for the admin to decide
        await using var fresh = await app.NewGamer();
        string browser = cookies!.Split("; ").Single(c => c.StartsWith("bk_browser="));
        await Visit(back, 60, cookies: browser + "; " + fresh.Cookie); await Visit(back, 50, cookies: browser + "; " + older.Cookie);
        await Do(SamePerson.RefreshAsync);
        Assert.True(await Banned(fresh)); Assert.False(await Banned(older)); Assert.False(await Banned(bystander));
        // somebody the admin told apart from them has played on one of their records: their own next one is left alone
        await using var next = await app.NewGamer();
        await Visit(mine, 40, cookies: next.Cookie); await Do(db => SamePerson.ApartAsync(db, mine, laptop)); await Visit(mine, 30, cookies: two.Cookie);
        await Do(SamePerson.RefreshAsync);
        Assert.False(await Same(mine, laptop)); Assert.False(await Banned(next));
        await Press($"/admin/players?playerId={two.Id}", "Unban", ("id", one.Id.ToString()));
        await Do(SamePerson.RefreshAsync);
        foreach (var g in new[] { one, two, fresh }) Assert.False(await Banned(g));
    }

    [Fact]
    public async Task A_traveler_is_suggested_and_two_strangers_are_not()
    {
        await app.UseSettings();
        // One iPhone: Safari at home, and the Home Screen copy at home and then abroad. Somebody with the same phone, who only ever played abroad.
        Guid safari = Guid.NewGuid(), copy = Guid.NewGuid(), abroad = Guid.NewGuid(), atOnce = Guid.NewGuid(), carrier1 = Guid.NewGuid(), carrier2 = Guid.NewGuid();
        await Visit(safari, 60 * 80); await Visit(copy, 60 * 72, new { standalone = true }); await Visit(copy, 60 * 24, new { standalone = true, tz = "Europe/Lisbon" });
        await Visit(abroad, 60 * 20, new { tz = "Europe/Lisbon" });
        await Visit(atOnce, 60 * 78); await Visit(atOnce, 60 * 80 - 30, new { tz = "Europe/Lisbon" });   // half an hour after the first, and half a world away
        await Visit(carrier1, 60 * 60, new { screen = new[] { 440, 956 } }); await Visit(carrier2, 60 * 30, new { screen = new[] { 440, 956 }, tz = "Australia/Perth" });
        async Task Place(Guid who, string? zone, string city, string provider, string connection, double lat, double lon) => await Do(db => db.AnalyticsVisits.Where(v => v.VisitorId == who && (zone == null || EF.Functions.JsonContains(v.Context, $$"""{"tz":"{{zone}}"}""")))
            .ExecuteUpdateAsync(u => u.SetProperty(v => v.City, city).SetProperty(v => v.Provider, provider).SetProperty(v => v.Connection, connection).SetProperty(v => v.Latitude, lat).SetProperty(v => v.Longitude, lon)));
        foreach (var who in new[] { safari, copy, atOnce }) await Place(who, "Australia/Sydney", "Traveler Bay", "Home Cable", "wifi", -33.9, 151.2);
        await Place(copy, "Europe/Lisbon", "Hotel Hill", "Hotel Fiber", "wifi", 38.7, -9.1); await Place(abroad, null, "Other Hill", "Other Fiber", "wifi", 38.7, -9.1); await Place(atOnce, "Europe/Lisbon", "Hotel Hill", "Third Fiber", "wifi", 38.7, -9.1);
        // the same model on one carrier, a continent apart: that is half the country
        await Place(carrier1, null, "Bay Town", "Phone Company", "cellular", -33.9, 151.2); await Place(carrier2, null, "Desert Town", "Phone Company", "cellular", -31.9, 115.9);
        var net = await Net(); var found = await Db(db => Likeness.Best(db, net, 200));
        Likeness? Pair(Guid x, Guid y) => found.SingleOrDefault(l => l.A.Visitors.Concat(l.B.Visitors).ToHashSet().SetEquals([x, y]));
        Assert.Contains("The same internet provider in Traveler Bay", Pair(safari, copy)!.Reasons);
        Assert.Contains("Last seen in different time zones", Pair(safari, copy)!.Reasons);
        foreach (var (x, y) in new[] { (safari, abroad), (safari, atOnce), (carrier1, carrier2) }) Assert.Null(Pair(x, y));
        Assert.False(await Same(safari, copy));   // suggested is not joined
    }

    [Fact]
    public async Task The_page_of_a_person_counts_the_whole_record()
    {
        await app.UseSettings();
        Guid who = Guid.NewGuid(), driven = Guid.NewGuid(); var now = DateTimeOffset.UtcNow; var first = now.AddDays(-300);
        await Do(async db =>
        {
            for (int i = 0; i <= 1200; i++)
            {
                var at = i == 0 ? first : now.AddHours(-6 * i / 10.0 - 2);
                db.AnalyticsVisits.Add(new AnalyticsVisit { Id = Guid.NewGuid(), VisitorId = who, PersonId = who, StartedAt = at, LastSeenAt = at.AddMinutes(1), ActiveSeconds = 60, Opened = true, Context = """{"tzo":60}""", Country = i == 0 ? "PT" : i == 1 ? "KR" : "JP", City = i == 0 ? "Lisbon" : i == 1 ? null : "Osaka" });
            }
            db.AnalyticsVisits.Add(new AnalyticsVisit { Id = Guid.NewGuid(), VisitorId = driven, PersonId = driven, StartedAt = now.AddHours(-1), LastSeenAt = now.AddHours(-1), Automated = true, Opened = true, Context = """{"webdriver":true}""" });
            await db.SaveChangesAsync();
        });
        await Do(db => SamePerson.CombineAsync(db, [who, driven]));
        var page = await Read(Person(who));
        Assert.Contains("First came " + first.AddHours(1).ToString("MMM d, yyyy", System.Globalization.CultureInfo.InvariantCulture), page);
        Assert.Contains("1,201", page); Assert.Contains("From</dt><dd>Lisbon, Portugal", page);
        Assert.Contains("🇯🇵 Osaka, Japan", page);   // the flag of the place beside it
        Assert.DoesNotContain("browsers and apps", page);   // the driven one is in neither count
        await Do(db => db.AnalyticsVisits.Where(v => v.PersonId == who).ExecuteDeleteAsync());
    }
}
