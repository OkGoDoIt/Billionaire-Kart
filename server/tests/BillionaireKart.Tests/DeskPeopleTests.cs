using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Desk;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace BillionaireKart.Tests;

/// <summary>What the owner does to a person in the admin holds for the whole person, and its Undo gives back exactly what was there.</summary>
[Collection("app")]
public sealed class DeskPeopleTests(TestApp app)
{
    async Task<T> Db<T>(Func<KartDb, Task<T>> ask) { using var scope = app.Factory.Services.CreateScope(); return await ask(scope.ServiceProvider.GetRequiredService<KartDb>()); }
    async Task Visit(Guid visitor, string? cookie = null)
    {
        long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var body = new { v = new { visitor, visit = Guid.NewGuid(), started = now - 60_000, landing = "home", device = "phone", platform = "ios" }, sent = now, live = false, active = 40, e = new[] { new { n = "boot", t = now - 59_000, s = 1, p = new { ms = 900 } } } };
        var req = new HttpRequestMessage(HttpMethod.Post, "/api/tally") { Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "text/plain") };
        req.Headers.Add("Origin", TestApp.Origin); req.Headers.TryAddWithoutValidation("User-Agent", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1"); if (cookie != null) req.Headers.Add("Cookie", cookie);
        Assert.Equal(HttpStatusCode.NoContent, (await app.Http().SendAsync(req)).StatusCode);
    }
    [Fact]
    public async Task What_is_done_to_a_person_holds_for_all_of_them_and_can_be_taken_back()
    {
        await app.UseSettings(); await using var one = await app.NewGamer(); await using var two = await app.NewGamer(); await using var other = await app.NewGamer();
        Guid phone = Guid.NewGuid(), tablet = Guid.NewGuid(), stranger = Guid.NewGuid(); await Visit(phone, one.Cookie); await Visit(tablet, two.Cookie); await Visit(stranger, other.Cookie);
        app.Factory.Services.GetRequiredService<DeskBooks>().Forget();   // it is up to a minute old otherwise
        var admin = await app.Admin; string page = $"/admin/people/all/{phone}";
        Task<List<Guid>> People(params Guid[] visitors) => Db(db => db.AnalyticsVisits.Where(v => visitors.Contains(v.VisitorId)).Select(v => v.PersonId).Distinct().ToListAsync());
        Task<int> Banned() => Db(db => db.Players.CountAsync(p => (p.Id == one.Id || p.Id == two.Id || p.Id == other.Id) && p.BannedAt != null));

        // one person, and two again with everything each had
        await admin.Press(page, "name", new() { ["id"] = phone.ToString(), ["name"] = "Maple <b>" }); await admin.Press(page, "name", new() { ["id"] = tablet.ToString(), ["name"] = "Birch" });
        var same = await admin.Press(page, "same", new() { ["a"] = phone.ToString(), ["b"] = tablet.ToString() }); Assert.Single(await People(phone, tablet)); Assert.Equal(2, (await People(phone, stranger)).Count);
        await admin.Undo(same); Assert.Equal(2, (await People(phone, tablet)).Count); Assert.Contains("Maple &lt;b&gt;", await admin.GetStringAsync(page)); Assert.Contains("Birch", await admin.GetStringAsync($"/admin/people/all/{tablet}"));
        await admin.Press(page, "same", new() { ["a"] = phone.ToString(), ["b"] = tablet.ToString() });

        // where they live and what they are called do not take each other away
        await admin.Press(page, "home", new() { ["id"] = phone.ToString(), ["place"] = "other", ["country"] = "PT", ["city"] = "Lisbon" }); var named = await admin.Press(page, "name", new() { ["id"] = phone.ToString(), ["name"] = "Oak" });
        Assert.Contains("Lives in Lisbon", named.Html); Assert.Contains("<h1>Oak", named.Html); Assert.Contains("<h1>Birch", (await admin.Undo(named)).Html);

        // a ban is every online name's, and closes the connection; the stranger is not touched
        var ban = await admin.Press(page, "ban", new() { ["id"] = phone.ToString() }); Assert.Equal(2, await Banned()); for (int i = 0; i < 100 && (one.CloseStatus == null || two.CloseStatus == null); i++) await Task.Delay(20);
        Assert.Equal(WebSocketCloseStatus.PolicyViolation, one.CloseStatus); Assert.Equal(WebSocketCloseStatus.PolicyViolation, two.CloseStatus); await admin.Undo(ban); Assert.Equal(0, await Banned());

        // no player: out of all figures with every device, and back
        var left = await admin.Press(page, "leaveout", new() { ["id"] = phone.ToString() }); Assert.StartsWith("/admin/people/not/", left.Address); Assert.Contains("Count them", left.Html);
        Assert.Equal(0, await Db(db => db.AnalyticsVisits.CountAsync(v => (v.VisitorId == phone || v.VisitorId == tablet) && !v.Automated))); await admin.Undo(left); Assert.Equal(2, await Db(db => db.AnalyticsVisits.CountAsync(v => (v.VisitorId == phone || v.VisitorId == tablet) && !v.Automated)));

        // "This is me" said of the wrong person, with the owner known already: only they stop being the owner
        await admin.Press(page, "me", new() { ["id"] = stranger.ToString() }); var me = await admin.Press(page, "me", new() { ["id"] = phone.ToString() }); Assert.Single(await People(phone, tablet, stranger));
        await admin.Undo(me); Assert.Equal(2, (await People(phone, tablet, stranger)).Count); Assert.Single(await People(phone, tablet)); Assert.Contains("<h1>You", await admin.GetStringAsync($"/admin/people/all/{stranger}"));

        // gone means gone, and never without the answer
        var token = await admin.TokenAsync();
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsync("/admin/do/remove", new FormUrlEncodedContent(new Dictionary<string, string> { ["id"] = phone.ToString(), ["__RequestVerificationToken"] = token }))).StatusCode); Assert.Single(await People(phone, tablet));
        var gone = await admin.Press(page, "remove", new() { ["id"] = phone.ToString(), ["sure"] = "yes" }); Assert.Null(gone.Undo); Assert.Empty(await People(phone, tablet)); Assert.Single(await People(stranger)); Assert.Equal(1, await Db(db => db.Players.CountAsync(p => p.Id == one.Id || p.Id == two.Id || p.Id == other.Id)));
        Assert.Contains("not here any more", await admin.GetStringAsync(page));
        await Db(async db => { await db.PersonLinks.Where(l => l.A == stranger).ExecuteDeleteAsync(); await SamePerson.RefreshAsync(db); return true; });
    }

    /// <summary>What is on record about these people, as the owner's word can change it. A visit that is left out is in no count of first and later ones.</summary>
    Task<string> Record(Guid[] visitors, Guid[] players) => Db(async db => string.Join('\n',
        (await db.PersonLinks.AsNoTracking().Where(l => visitors.Contains(l.A) || visitors.Contains(l.B)).OrderBy(l => l.Id).ToListAsync()).Select(l => $"{l.Id} {l.A} {l.B} {l.Same} {l.At:O}")
            .Concat((await db.KnownPeople.AsNoTracking().Where(k => k.VisitorId != null && visitors.Contains(k.VisitorId.Value)).OrderBy(k => k.Id).ToListAsync()).Select(k => $"{k.Id} {k.Name} {k.VisitorId} {k.PlayerId} {k.HomeCity} {k.HomeCountry} {k.SetAt:O}"))
            .Concat((await db.Players.AsNoTracking().Where(p => players.Contains(p.Id)).OrderBy(p => p.Id).ToListAsync()).Select(p => $"{p.Id} {p.Mu} {p.Sigma} {p.BannedAt:O}"))
            .Concat((await db.AnalyticsVisits.AsNoTracking().Where(v => visitors.Contains(v.VisitorId)).OrderBy(v => v.Id).ToListAsync()).Select(v => $"{v.Id} {v.PersonId} {v.Automated} {v.LeftOut} {v.Back && !v.Automated}"))));

    [Fact]
    public async Task An_undo_puts_back_everything_that_a_press_changed_and_the_owner_stays_one_person()
    {
        await app.UseSettings(); await using var bad = await app.NewGamer(); await using var newcomer = await app.NewGamer(); await using var mine = await app.NewGamer();
        Guid banned = Guid.NewGuid(), innocent = Guid.NewGuid(), third = Guid.NewGuid(), me = Guid.NewGuid(), tablet = Guid.NewGuid(); Guid[] all = [banned, innocent, third, me, tablet], players = [bad.Id, newcomer.Id, mine.Id];
        await Visit(banned, bad.Cookie); await Visit(innocent, newcomer.Cookie); await Visit(third); await Visit(me, mine.Cookie); await Visit(tablet); await app.Book(); var admin = await app.Admin; static string Page(Guid of) => $"/admin/people/all/{of}"; static Dictionary<string, string> Id(Guid of) => new() { ["id"] = of.ToString() };
        Task<Guid> Person(Guid of) => Db(db => db.AnalyticsVisits.Where(v => v.VisitorId == of).Select(v => v.PersonId).FirstAsync()); Task<List<Guid>> Banned() => Db(db => db.Players.Where(p => players.Contains(p.Id) && p.BannedAt != null).Select(p => p.Id).ToListAsync());
        async Task<AdminHand.After> Round(Guid on, string act, Dictionary<string, string> with, string page = "")
        {
            var was = await Record(all, players); var done = await admin.Press(page.Length > 0 ? page : Page(on), act, with); Assert.NotEqual(was, await Record(all, players)); await admin.Undo(done); Assert.Equal(was, await Record(all, players)); return done;
        }
        try
        {
            // a ban holds for whom they turn out to be: the question says so, the other one is banned, and Undo lifts that ban alone
            await admin.Press(Page(banned), "ban", Id(banned)); await Db(db => db.Players.Where(p => p.Id == newcomer.Id).ExecuteUpdateAsync(u => u.SetProperty(p => p.CreatedAt, DateTimeOffset.UtcNow.AddSeconds(5)))); await app.Book();
            Assert.Contains("will be banned as well.", await admin.GetStringAsync($"{Page(banned)}?part=find&dim=same:{banned}&find="));
            var pair = new Dictionary<string, string> { ["a"] = banned.ToString(), ["b"] = innocent.ToString() }; await Round(banned, "same", pair); Assert.Equal([bad.Id], await Banned()); await admin.Press(Page(banned), "same", pair); Assert.Equal(2, (await Banned()).Count);
            await Round(banned, "unban", Id(banned)); await admin.Press(Page(banned), "same", new() { ["a"] = banned.ToString(), ["b"] = third.ToString() });

            // everything else, for somebody with three devices
            await Round(banned, "name", new(Id(banned)) { ["name"] = "Maple" }); await admin.Press(Page(banned), "name", new(Id(banned)) { ["name"] = "Marlowe" }); await Round(banned, "name", new(Id(banned)) { ["name"] = "Oak" }); await Round(banned, "home", new(Id(banned)) { ["place"] = "other", ["country"] = "PT" });
            await Round(banned, "leaveout", Id(banned)); foreach (var x in new[] { banned, innocent, third }) await Round(banned, "separate", Id(x)); await Round(banned, "apart", new() { ["a"] = banned.ToString(), ["b"] = tablet.ToString() });
            // left out they are three devices still, and one of them can be somebody else's: that one counts again
            var left = await admin.Press(Page(banned), "leaveout", Id(banned)); Assert.Contains("Not theirs", left.Html); await Round(banned, "separate", Id(third), left.Address); var one = await admin.Press(left.Address, "separate", Id(third)); Assert.Equal([third], await Db(db => db.AnalyticsVisits.Where(v => all.Contains(v.VisitorId) && !v.Automated && v.VisitorId != me && v.VisitorId != tablet).Select(v => v.VisitorId).ToListAsync())); await admin.Undo(one);
            await Round(banned, "count", Id(banned), left.Address); await admin.Press(left.Address, "count", Id(banned));

            // "This is me" said of the wrong person bans nothing of the owner's, and is taken back of all three at once, with the name they had
            await admin.Press(Page(me), "me", Id(me)); await Db(db => db.Players.Where(p => p.Id == mine.Id).ExecuteUpdateAsync(u => u.SetProperty(p => p.CreatedAt, DateTimeOffset.UtcNow.AddSeconds(5)))); var who = await Person(banned);
            await Round(banned, "me", Id(banned)); await admin.Press(Page(banned), "me", Id(banned)); Assert.Equal(await Person(me), await Person(third)); Assert.DoesNotContain(mine.Id, await Banned());
            var yours = await admin.GetStringAsync(Page(me)); Assert.Contains("None of these are mine", yours); var ids = System.Text.RegularExpressions.Regex.Match(yours, "name=\"ids\" value=\"([^\"]+)\"").Groups[1].Value; Assert.Equal(new[] { banned, innocent, third }.Order(), ids.Split(',').Select(Guid.Parse).Order());
            await Round(me, "notmine", Id(innocent)); await Round(me, "notmine", new() { ["ids"] = ids }); await admin.Press(Page(me), "notmine", new() { ["ids"] = ids });
            foreach (var x in new[] { banned, innocent, third }) Assert.Equal(who, await Person(x)); Assert.NotEqual(who, await Person(me)); Assert.Contains("<h1>Marlowe", await admin.GetStringAsync(Page(banned)));

            // "This is me" outranks what was said before it: after "Not mine", and after "Somebody else"
            await Round(banned, "me", Id(banned)); await admin.Press(Page(tablet), "apart", new() { ["a"] = me.ToString(), ["b"] = tablet.ToString() }); await Round(tablet, "me", Id(tablet)); await admin.Press(Page(tablet), "me", Id(tablet)); Assert.Equal(await Person(me), await Person(tablet)); Assert.Single((await app.Book()).People, p => p.You);
        }
        finally { await Db(async db => { await db.PersonLinks.Where(l => all.Contains(l.A) || all.Contains(l.B)).ExecuteDeleteAsync(); await db.KnownPeople.Where(k => k.VisitorId != null && all.Contains(k.VisitorId.Value)).ExecuteDeleteAsync(); await db.AnalyticsVisits.Where(v => all.Contains(v.VisitorId)).ExecuteDeleteAsync(); await SamePerson.RefreshAsync(db); return true; }); }
    }
}
