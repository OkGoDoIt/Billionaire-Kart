using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Desk;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Place = BillionaireKart.Server.Desk.Place;

namespace BillionaireKart.Tests;

/// <summary>What holds for the whole admin (server/.../Desk): who may see it, that every place answers, that nothing written by a stranger becomes a part of a page, and who You is.</summary>
[Collection("app")]
public sealed class DeskTests(TestApp app)
{
    const string Chrome = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";
    async Task<T> Db<T>(Func<KartDb, Task<T>> ask) { using var scope = app.Factory.Services.CreateScope(); return await ask(scope.ServiceProvider.GetRequiredService<KartDb>()); }

    static IEnumerable<DeskList> AllLists => Enum.GetValues<Place>().SelectMany(Lists.In);
    static string Address(DeskList l) => new Ask { Place = l.Place, ListKey = l.Key }.ToString();
    /// <summary>Every list of every place, and the first two things in each, have to answer.</summary>
    internal static async Task EveryPage(HttpClient admin, Action<string, string>? look = null)
    {
        async Task<string> Open(string page) { using var res = await admin.GetAsync(page); var html = await res.Content.ReadAsStringAsync(); Assert.True(res.StatusCode == HttpStatusCode.OK, $"{(int)res.StatusCode} {page}\n{html}"); look?.Invoke(page, html); return html; }
        await Open("/admin"); await Open("/admin?you=in");
        foreach (var l in AllLists)
        {
            var html = await Open(Address(l)); await Open(Address(l) + "?you=in");
            foreach (var id in Regex.Matches(html, "data-id=\"([^\"]+)\"").Select(m => WebUtility.HtmlDecode(m.Groups[1].Value)).Distinct().Take(2)) await Open(new Ask { Place = l.Place, ListKey = l.Key, Id = id }.ToString());
        }
    }

    [Fact]
    public async Task Nothing_of_the_admin_is_open_without_signing_in()
    {
        await app.UseSettings();
        // whatever is under /admin, also what somebody adds later
        var routes = app.Factory.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>().Where(e => e.RoutePattern.RawText?.TrimStart('/').StartsWith("admin", StringComparison.OrdinalIgnoreCase) == true).ToList();
        Assert.True(routes.Count > 10);
        foreach (var r in routes) Assert.True(r.RoutePattern.RawText!.TrimStart('/') == "admin/signin" || r.Metadata.GetMetadata<IAuthorizeData>() != null && r.Metadata.GetMetadata<IAllowAnonymous>() == null || r.Metadata.GetMetadata<AuthorizationPolicy>() != null, r.RoutePattern.RawText);

        var anon = app.Http(); var visit = Guid.NewGuid();
        foreach (var page in new[] { "/admin", "/admin/people/all", "/admin/people/all?part=rows&rows=5", "/admin/people/all?part=find&find=a", "/admin/people/all?part=values&dim=where", "/admin/explore/own?m=races&by=track&part=csv", "/admin/live", $"/admin/visit/{visit}.json", "/admin/players", "/admin/analytics", "/admin/nowhere", "/admin/failed", "/admin/signout" })
        {
            using var res = await anon.GetAsync(page); Assert.True(res.StatusCode == HttpStatusCode.Redirect, $"{(int)res.StatusCode} {page}"); Assert.Contains("/admin/signin", res.Headers.Location!.ToString()); Assert.Empty(await res.Content.ReadAsStringAsync());
        }
        foreach (var act in new[] { "name", "remove", "setting", "nothing-like-it" }) Assert.Equal(HttpStatusCode.Redirect, (await anon.PostAsync("/admin/do/" + act, new FormUrlEncodedContent([KeyValuePair.Create("sure", "yes")]))).StatusCode);
    }

    [Fact]
    public async Task A_press_is_only_taken_from_one_of_our_forms_and_a_final_one_only_with_the_answer()
    {
        await app.UseSettings(); await using var gamer = await app.NewGamer(); var who = Guid.NewGuid(); await Visit(app.Http(), who, gamer.Cookie); await app.Book();
        await Db(db => db.Players.Where(p => p.Id == gamer.Id).ExecuteUpdateAsync(u => u.SetProperty(p => p.Mu, 40)));
        var admin = await app.Admin; var token = await admin.TokenAsync(); Task<double> Mu() => Db(db => db.Players.Where(p => p.Id == gamer.Id).Select(p => p.Mu).SingleAsync());
        async Task<HttpStatusCode> Post(string act, params (string, string)[] with) { using var res = await admin.PostAsync("/admin/do/" + act, new FormUrlEncodedContent(with.Select(x => KeyValuePair.Create(x.Item1, x.Item2)))); return res.StatusCode; }
        (string, string) id = ("id", who.ToString()), sure = ("sure", "yes"), ours = ("__RequestVerificationToken", token);
        foreach (var act in new[] { "name", "ban", "me", "reset", "remove", "setting", "post-link", "delete-share" }) Assert.Equal(HttpStatusCode.BadRequest, await Post(act, id, sure));
        foreach (var act in new[] { "reset", "remove", "delete-share" }) Assert.Equal(HttpStatusCode.BadRequest, await Post(act, id, ours));
        Assert.Equal(HttpStatusCode.NotFound, await Post("nothing-like-it", ours));
        Assert.Equal(40, await Mu()); Assert.NotNull((await app.Book()).Find(who.ToString()));
        // and it never leads out of the admin
        foreach (var to in new[] { "https://elsewhere.example/admin", "//elsewhere.example", "/play", "/admin/do/remove" })
        {
            using var res = await admin.PostAsync("/admin/do/reset", new FormUrlEncodedContent([.. new[] { id, sure, ours, ("back", to) }.Select(x => KeyValuePair.Create(x.Item1, x.Item2))])); Assert.Equal("/admin", res.Headers.Location!.ToString());
        }
        Assert.Equal(25, await Mu());
    }

    static readonly string[] Garbage = ["/zzz", "/p99999999999999999999", "/r1", "/" + Guid.Empty, "/zzz%2Byyy", "/zzz@visit-zzz", "/%3Cscript%3E", "/%27%3B--", "?in=2026-13-45", "?in=2019-01-01..2019-01-02", "?in=9999-12-31", "?on=%7C%7C!&where=!&track=no-such-track&racer=&city=a%7Cb", "?by=nonsense&and=nonsense&m=nonsense&sort=-nonsense&as=nonsense",
        "?who=zzz&problem=zzz&day=zzz&hour=99&place=99&spot=99&days=0-&many=x-y&load=-", "?beside=zz~~on:~:x&at=~~:~r~model:&q=%00%27%22%3C", "?part=values&dim=nonsense", "?part=values&dim=track", "?part=rows&rows=-5", "?part=rows&rows=999999999", "?part=find&find=%3Cscript%3E", "?part=nonsense&rows=7", "?rows=4999"];

    [Fact]
    public async Task Every_place_answers_with_nothing_on_record_and_whatever_the_address_says()
    {
        await app.UseSettings();
        await using (var empty = await app.OnEmptyDatabase())
        {
            using var first = await AdminTests.SignedIn(app, empty.Factory); await EveryPage(first);
            foreach (var l in AllLists) foreach (var odd in Garbage) await first.Read(Address(l) + odd);
            Assert.Contains("Nobody is here now", await first.Read("/admin"));
        }
        // and with whatever the other tests left, which is a good deal
        var admin = await app.Admin; await app.Book(); await EveryPage(admin);
        foreach (var l in AllLists) foreach (var odd in Garbage) await admin.Read(Address(l) + odd);
        Assert.Contains("not here any more", await admin.Read("/admin/people/all/zzz"));
        foreach (var nothing in new[] { "/admin/nowhere", "/admin/people/all/a/b", $"/admin/visit/{Guid.NewGuid()}.json", "/admin/people/all?part=csv" }) Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync(nothing)).StatusCode);
    }

    [Fact]
    public async Task Addresses_from_before_lead_to_where_the_same_thing_is()
    {
        await app.UseSettings(); var who = Guid.NewGuid(); var visit = await Visit(app.Http(), who); await Db(db => db.AnalyticsVisits.Where(v => v.Id == visit).ExecuteUpdateAsync(u => u.SetProperty(v => v.Model, "Google Pixel 7").SetProperty(v => v.Language, "en-US"))); await app.Book(); var admin = await app.Admin;
        foreach (var (was, now) in new[]
        {
            ("/admin/players", "/admin/people/all"), ($"/admin/players?playerId={who}", $"/admin/people/all/{who}"), ("/admin/players?number=12", "/admin/people/all?q=%2312"), ("/admin/races", "/admin/racing/online"), ("/admin/shares", "/admin/growth/shared"), ("/admin/problem?id=7", "/admin/problems/current/p7"),
            ($"/admin/analytics/person?id={who}", $"/admin/people/all/{who}"), ($"/admin/analytics/pair?a={who}&b=x", $"/admin/people/all/{who}%2Bx"), ($"/admin/analytics/visit?id={visit}", $"/admin/people/all/{who}%40visit-{visit}"),
            ("/admin/analytics", "/admin/explore/people"), ("/admin/analytics?view=network&days=7", "/admin/explore/map?in=7"), ("/admin/analytics?view=racing&days=30&track=davos&device=desktop", "/admin/racing/all?in=30&track=davos&on=computer"), ("/admin/analytics?view=nonsense&country=SE", "/admin/explore/people?where=SE"),
            // what has another name or other values now
            ("/admin/analytics?view=people&model=Google%20Pixel%207&language=en-US", "/admin/people/all?model=Pixel%207&language=en"), ("/admin/analytics?view=people&via=testflight", "/admin/people/all?beta=yes"), ("/admin/analytics?view=people&app=ios&browser=safari", "/admin/people/all?ours=ios&app=Safari"), ("/admin/analytics?view=people&installed=no", "/admin/people/all?app=!our%20app%7CHome%20Screen"),
            // and what is nothing at all
            ("/admin/problem?id=abc", "/admin/problems/current/pabc"), ("/admin/problem?id=", "/admin/problems"), ("/admin/analytics/visit?id=nonsense", "/admin/people/all/nonsense"), ("/admin/analytics/visit", "/admin/people/all/"),
        })
        {
            using var res = await admin.GetAsync(was); Assert.Equal((was, HttpStatusCode.Redirect, now), (was, res.StatusCode, res.Headers.Location?.ToString())); await admin.Read(now);
        }
        Assert.Contains($"data-id=\"{who}\"", await admin.Read("/admin/people/all?model=Pixel%207&language=en"));

        // the address of Problems is the same, and what stood behind it is not
        foreach (var (was, period, list) in new[] { ("days=7", "Last 7 days", "current"), ("days=30&all=true", "Last 30 days", "fixed"), ("tests=true", null, "tests"), ("days=4-7", "Since ", "current") })
        {
            var html = await admin.Read("/admin/problems?" + was); if (period != null) Assert.Contains("Period: " + period, html); Assert.Matches($"data-k=\"ls-{list}\" aria-current", html); Assert.Equal(was == "days=4-7", html.Contains("data-k=\"x-days\""));
        }
    }

    [Fact]
    public async Task What_strangers_write_is_said_and_never_becomes_a_part_of_a_page()
    {
        await app.UseSettings(); await using var gamer = await app.NewGamer();
        const string Bad = "\"><img src=x onerror=alert(1)>", Tag = "<script>alert(2)</script>", Quote = "' onmouseover='alert(3)"; var who = Guid.NewGuid();
        // everything that a browser or an app says of itself, and everything that a player types
        var visit = await Visit(app.Http(), who, gamer.Cookie, new { landing = "home", first_page = Bad, utm_source = Bad, utm_medium = Tag, utm_campaign = Tag, @ref = "https://evil.example/" + Bad, device = Bad, platform = Tag, browser = "app", app = Bad, app_version = Bad, app_store = Tag, lang = Tag, build = Tag, quality = Bad, hw = new { model = Bad, maker = Tag, osVersion = Tag } }, "Mozilla " + Tag + Bad,
            ("page", new { name = Bad, track = Tag }), ("screen", new { name = Tag }), ("race_start", new { race = 1, track = Tag, mode = Bad, level = Tag, cc = Bad, racers = new[] { Bad }, controls = new[] { Tag } }), ("race_end", new { race = 1, track = Tag, outcome = Bad, rank = 1 }),
            ("share", new { how = Bad, via = Tag, id = Bad }), ("cup_end", new { cup = Bad, rank = 1 }), ("tv_fail", new { why = Bad, link = Tag }), ("error", new { message = Bad, where = Tag, stack = Bad + "\n" + Tag }), ("load_fail", new { tag = Tag, src = Bad }));
        await Db(async db =>
        {
            db.KnownPeople.Add(new KnownPerson { VisitorId = who, PlayerId = gamer.Id, Name = Bad, HomeCity = Tag, HomeCountry = "SE", SetAt = DateTimeOffset.UtcNow }); db.PostedLinks.Add(new() { Name = Bad, Tag = "evil-tag", Source = Tag, Path = "/", MadeAt = DateTimeOffset.UtcNow });
            db.KeptPictures.Add(new KeptPicture { Name = Tag, Address = "/admin/explore/own?m=people&by=where", At = DateTimeOffset.UtcNow }); db.RoomStays.Add(new RoomStay { Id = Guid.NewGuid(), Room = Guid.NewGuid(), Code = "VVVV", PlayerId = gamer.Id, Name = Quote, JoinedAt = DateTimeOffset.UtcNow.AddMinutes(-5), LeftAt = DateTimeOffset.UtcNow });
            db.Shares.Add(new Share { Id = "evilshare1", PlayerId = gamer.Id, CreatedAt = DateTimeOffset.UtcNow, Racer = Tag, TrackId = Tag, Title = Bad, Description = Tag, Image = [0xFF, 0xD8] });
            await db.AnalyticsVisits.Where(v => v.Id == visit).ExecuteUpdateAsync(u => u.SetProperty(v => v.City, Bad).SetProperty(v => v.Region, Tag).SetProperty(v => v.Provider, Quote).SetProperty(v => v.Model, Bad).SetProperty(v => v.System, Tag)); return await db.SaveChangesAsync();
        });
        try
        {
            var b = await app.Book(); var p = b.Of(who); Assert.Equal(Bad, p.Name); var admin = await app.Admin; int told = 0;
            void Look(string page, string html) { Assert.DoesNotContain("<img src=x", html); Assert.DoesNotContain("<script>alert", html); Assert.DoesNotContain("' onmouseover='", html); if (html.Contains("&lt;img src=x") || html.Contains("&lt;script&gt;")) told++; }
            await EveryPage(admin, Look);
            var problem = b.Problems.First(x => x.Reports.Any(r => r.P == p));
            foreach (var page in new[] { $"/admin/people/all/{who}", $"/admin/people/all/{who}@visit-{visit}", $"/admin/racing/all/r{p.Races[0].Id}", $"/admin/problems/current/p{problem.Id}", "/admin/growth/links/evil-tag", "/admin/growth/shared/evilshare1", "/admin/people/all?part=find&find=img", "/admin/people/all?part=values&dim=city", "/admin/people/all?q=" + Uri.EscapeDataString(Bad), "/admin/people/all?city=" + Uri.EscapeDataString(Bad), "/admin/explore/own?m=people&by=city" })
                Look(page, await admin.GetStringAsync(page));
            Assert.True(told > 10, $"{told} pages say it");
        }
        finally { await Db(async db => { await db.PostedLinks.ExecuteDeleteAsync(); await db.KeptPictures.ExecuteDeleteAsync(); await db.KnownPeople.Where(k => k.VisitorId == who).ExecuteDeleteAsync(); await db.Players.Where(p => p.Id == gamer.Id).ExecuteDeleteAsync(); await db.RoomStays.Where(s => s.PlayerId == gamer.Id).ExecuteDeleteAsync(); await db.AnalyticsVisits.Where(v => v.VisitorId == who).ExecuteDeleteAsync(); return await db.ProblemReports.CountAsync(); }); }
    }

    [Fact]
    public async Task How_a_race_was_steered_and_who_got_into_online_play_is_read_from_what_the_game_says()
    {
        await app.UseSettings(); Guid who = Guid.NewGuid(), stranger = Guid.NewGuid(); object Start(int race, string controls, string? setting) => new { race, track = "davos", mode = "race", controls = new[] { controls }, settings = new { steering = setting } };
        object End(int race, string? steered, int walls, string outcome = "finished") => new { race, outcome, rank = 2, time = 90, walls, rescues = 1, p = new[] { new { steering = steered } } };
        await Visit(app.Http(), who, events: [("boot", new { ms = 900 }), ("race_start", Start(1, "touch", "classic")), ("race_end", End(1, "smooth", 4)), ("race_start", Start(2, "touch", "smooth")), ("race_end", End(2, null, 2)), ("race_start", Start(3, "touch", "classic")), ("race_end", End(3, "classic", 9, "quit")), ("race_start", Start(4, "keyboard", null)), ("race_end", End(4, "other", 0)),
            ("online_connect", new { ok = true, ms = 300 }), ("online_connect", new { ok = false, was = "connecting", why = "timeout", ms = 9000 }), ("online_connect", new { ok = false, was = "ready", in_room = true })]);
        var b = await app.Book(); var s = b.About([who]);
        // what steered it, or else the setting it began with. Falls and wall hits are of finished races, as one that was given up had less time for them
        Assert.Equal("classic 1, smooth 2", s.By("races", "steering")); Assert.Equal((3, 2), (b.About([who], "steering:smooth").N("walls"), s.N("walls"))); Assert.Equal(1, s.N("falls"));
        // a connection that was lost is no try
        Assert.Equal([false, true], b.OnlineTries.Where(t => t.V.P == b.Of(who)).Select(t => t.Worked).Order()); var admin = await app.Admin;
        Assert.Contains("2 tries to get into online play, and 1 failed.", System.Text.RegularExpressions.Regex.Replace(await admin.Read($"/admin/racing/online?who={who}"), "<[^>]+>", "")); Assert.DoesNotContain("to get into online play", await admin.Read($"/admin/racing/online?who={who}&track=davos"));
        Assert.Contains("steering=smooth", await admin.Read($"/admin/racing/all/r{b.Of(who).Races[0].Id}"));
    }

    /// <summary>One visit with one race, by whatever this browser is. Its second report brings the cookie that the first one was given.</summary>
    internal static async Task<Guid> Visit(HttpClient http, Guid visitor, string? cookie = null, object? more = null, string agent = Chrome, params (string Name, object Props)[] events)
    {
        long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(); var visit = Guid.NewGuid(); var v = JsonSerializer.SerializeToNode(more ?? new { landing = "home", device = "desktop", platform = "desktop" })!.AsObject(); v["visitor"] = visitor.ToString(); v["visit"] = visit.ToString(); v["started"] = now - 60_000;
        if (events.Length == 0) events = [("boot", new { ms = 900 }), ("race_start", new { race = 1, track = "davos", mode = "race" }), ("race_end", new { race = 1, outcome = "finished", rank = 2, time = 90 }), ("error", new { message = "TypeError: x", where = "src/you.js:1:1" })];
        for (int i = 0; i < 2; i++)
        {
            var req = new HttpRequestMessage(HttpMethod.Post, "/api/tally") { Content = new StringContent(JsonSerializer.Serialize(new { v, sent = now, live = false, active = 40, e = events.Select((x, n) => new { n = x.Name, s = n + 1, t = now - 50_000 + n * 1000, p = x.Props }) }), Encoding.UTF8, "text/plain") };
            req.Headers.Add("Origin", TestApp.Origin); req.Headers.TryAddWithoutValidation("User-Agent", agent); if (cookie != null) req.Headers.Add("Cookie", cookie);
            Assert.Equal(HttpStatusCode.NoContent, (await http.SendAsync(req)).StatusCode);
        }
        return visit;
    }

    [Fact]
    public async Task The_owner_is_one_person_in_no_figure_and_a_browser_becomes_theirs_by_signing_in_or_by_the_private_link()
    {
        await app.UseSettings(); await using var mine = await app.NewGamer(); await using var friends = await app.NewGamer();
        Guid desk = Guid.NewGuid(), cleared = Guid.NewGuid(), agent = Guid.NewGuid(), phone = Guid.NewGuid(), friend = Guid.NewGuid(), stranger = Guid.NewGuid();
        await Visit(app.Http(), friend, friends.Cookie); await Visit(app.Http(), stranger); Assert.Null((await app.Book()).You);
        try
        {
            // the browser in which the admin is open
            using var browser = await AdminTests.SignedIn(app); await Visit(browser, desk); Assert.Null((await app.Book()).You);
            await browser.Read("/admin"); var b = await app.Book(); Assert.Equal(b.Of(desk), b.You); Assert.NotEqual(b.Of(friend), b.You);
            // the private link, which is no use to anybody who guesses
            var path = app.Factory.Services.GetRequiredService<You>().Path; using var other = app.Http(cookies: true); Assert.Contains(path, await browser.Read($"/admin/people/all/{desk}"));
            foreach (var wrong in new[] { "/api/you/x", path[..^1], path[..^1] + (path[^1] == '0' ? '1' : '0') }) Assert.Equal(HttpStatusCode.NotFound, (await other.GetAsync(wrong)).StatusCode);
            var opened = await other.GetAsync(path); Assert.Equal((HttpStatusCode.Redirect, "/play"), (opened.StatusCode, opened.Headers.Location!.ToString()));
            await Visit(other, agent, mine.Cookie); b = await app.Book(); Assert.Equal(b.You, b.Of(agent)); Assert.Equal(2, b.You!.Devices.Count);
            // what they add later finds them: the same browser with its storage cleared, and a phone with the same online name
            await Visit(browser, cleared); await Visit(app.Http(), phone, mine.Cookie); b = await app.Book(); var you = b.You!; Assert.Equal((4, 4), (you.Devices.Count, you.Races.Count)); Assert.Equal((you, you), (b.Of(cleared), b.Of(phone))); Assert.False(b.Of(stranger).You);

            // in no figure and on no list, until they are asked in
            Guid[] all = [desk, friend, stranger]; var without = b.About(all) with { You = false }; var with = b.About(all); Assert.Equal((2, 2, 2), (without.N("people"), without.N("races"), without.N("reports"))); Assert.Equal((3, 6), (with.N("people"), with.N("races")));
            foreach (var m in Measures.List) Assert.Empty((b.About([desk]) with { You = false }).Rows(m.From));
            var admin = await app.Admin; Assert.DoesNotContain($"data-id=\"{you.Key}\"", await admin.Read("/admin/people/all")); Assert.Contains($"data-id=\"{you.Key}\"", await admin.Read("/admin/people/all?you=in")); Assert.Contains("<h1>You", await admin.Read($"/admin/people/all/{phone}"));

            // but somebody's friend, as anybody is: two evenings in one room
            await Db(async db => { foreach (int day in new[] { 1, 3 }) { var room = Guid.NewGuid(); var at = DateTimeOffset.UtcNow.AddDays(-day); foreach (var p in new[] { mine.Id, friends.Id }) db.RoomStays.Add(new RoomStay { Id = Guid.NewGuid(), Room = room, Code = "TTTT", PlayerId = p, JoinedAt = at, LeftAt = at.AddMinutes(9), Races = [1] }); } return await db.SaveChangesAsync(); });
            b = await app.Book(); Assert.Contains(b.You!, b.Of(friend).Bonds.Where(x => x.Together).Select(x => x.Who)); Assert.True(b.Of(friend).Friend); Assert.False(b.Of(stranger).Friend); Assert.Contains($"data-id=\"{b.Of(friend).Key}\"", await admin.Read("/admin/people/friends")); Assert.Contains("You", await admin.Read($"/admin/people/all/{friend}"));

            // "Not mine" lets go of one, and the rest stay
            var gone = await admin.Press($"/admin/people/all/{desk}", "notmine", new() { ["id"] = phone.ToString() }); b = await app.Book(); Assert.False(b.Of(phone).You); Assert.Equal(b.You, b.Of(desk)); Assert.Equal(b.You, b.Of(agent)); await admin.Undo(gone); b = await app.Book(); Assert.Equal(b.You, b.Of(phone));
        }
        finally { await Db(async db => { await db.PersonLinks.Where(l => l.B == You.Browser || l.B == You.Visitor).ExecuteDeleteAsync(); await db.RoomStays.Where(s => s.Code == "TTTT").ExecuteDeleteAsync(); await SamePerson.RefreshAsync(db); return true; }); }
    }
}
