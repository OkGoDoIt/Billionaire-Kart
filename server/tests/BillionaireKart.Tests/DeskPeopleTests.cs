using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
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
    /// <summary>The page after an act, and the Undo that its bar offers.</summary>
    sealed record After(string Address, string Html)
    {
        public (string Act, Dictionary<string, string> With)? Undo => Regex.Match(Html, "<div id=\"undo\".*?</div>", RegexOptions.Singleline).Value is var bar && Regex.Match(bar, "action=\"/admin/do/(\\w+)\"") is { Success: true } m ? (m.Groups[1].Value, Fields(bar)) : null;
        public static Dictionary<string, string> Fields(string html) => Regex.Matches(html, "<input type=\"hidden\" name=\"([^\"]+)\" value=\"([^\"]*)\">").ToDictionary(x => x.Groups[1].Value, x => WebUtility.HtmlDecode(x.Groups[2].Value));
    }
    static async Task<After> Do(HttpClient admin, string page, string act, Dictionary<string, string> with)
    {
        var html = await admin.GetStringAsync(page); var form = Regex.Match(html, "<form method=\"post\" action=\"/admin/do/.*?</form>", RegexOptions.Singleline).Value; var token = After.Fields(form)["__RequestVerificationToken"];
        var res = await admin.PostAsync("/admin/do/" + act, new FormUrlEncodedContent(new Dictionary<string, string>(with) { ["back"] = page, ["__RequestVerificationToken"] = token }));
        Assert.Equal(HttpStatusCode.Redirect, res.StatusCode); var to = res.Headers.Location!.ToString(); return new(to, await admin.GetStringAsync(to));
    }
    static async Task<After> Undo(HttpClient admin, After done) { var (act, with) = done.Undo!.Value; return await Do(admin, done.Address, act, with); }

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
        await Do(admin, page, "name", new() { ["id"] = phone.ToString(), ["name"] = "Maple <b>" }); await Do(admin, page, "name", new() { ["id"] = tablet.ToString(), ["name"] = "Birch" });
        var same = await Do(admin, page, "same", new() { ["a"] = phone.ToString(), ["b"] = tablet.ToString() }); Assert.Single(await People(phone, tablet)); Assert.Equal(2, (await People(phone, stranger)).Count);
        await Undo(admin, same); Assert.Equal(2, (await People(phone, tablet)).Count); Assert.Contains("Maple &lt;b&gt;", await admin.GetStringAsync(page)); Assert.Contains("Birch", await admin.GetStringAsync($"/admin/people/all/{tablet}"));
        await Do(admin, page, "same", new() { ["a"] = phone.ToString(), ["b"] = tablet.ToString() });

        // where they live and what they are called do not take each other away
        await Do(admin, page, "home", new() { ["id"] = phone.ToString(), ["place"] = "other", ["country"] = "PT", ["city"] = "Lisbon" }); var named = await Do(admin, page, "name", new() { ["id"] = phone.ToString(), ["name"] = "Oak" });
        Assert.Contains("Lives in Lisbon", named.Html); Assert.Contains("<h1>Oak", named.Html); Assert.Contains("<h1>Birch", (await Undo(admin, named)).Html);

        // a ban is every online name's, and closes the connection; the stranger is not touched
        var ban = await Do(admin, page, "ban", new() { ["id"] = phone.ToString() }); Assert.Equal(2, await Banned()); for (int i = 0; i < 100 && (one.CloseStatus == null || two.CloseStatus == null); i++) await Task.Delay(20);
        Assert.Equal(WebSocketCloseStatus.PolicyViolation, one.CloseStatus); Assert.Equal(WebSocketCloseStatus.PolicyViolation, two.CloseStatus); await Undo(admin, ban); Assert.Equal(0, await Banned());

        // no player: out of all figures with every device, and back
        var left = await Do(admin, page, "leaveout", new() { ["id"] = phone.ToString() }); Assert.StartsWith("/admin/people/not/", left.Address); Assert.Contains("Count them", left.Html);
        Assert.Equal(0, await Db(db => db.AnalyticsVisits.CountAsync(v => (v.VisitorId == phone || v.VisitorId == tablet) && !v.Automated))); await Undo(admin, left); Assert.Equal(2, await Db(db => db.AnalyticsVisits.CountAsync(v => (v.VisitorId == phone || v.VisitorId == tablet) && !v.Automated)));

        // "This is me" said of the wrong person, with the owner known already: only they stop being the owner
        await Do(admin, page, "me", new() { ["id"] = stranger.ToString() }); var me = await Do(admin, page, "me", new() { ["id"] = phone.ToString() }); Assert.Single(await People(phone, tablet, stranger));
        await Undo(admin, me); Assert.Equal(2, (await People(phone, tablet, stranger)).Count); Assert.Single(await People(phone, tablet)); Assert.Contains("<h1>You", await admin.GetStringAsync($"/admin/people/all/{stranger}"));

        // gone means gone, and never without the answer
        var token = After.Fields(Regex.Match(await admin.GetStringAsync(page), "<form method=\"post\" action=\"/admin/do/.*?</form>", RegexOptions.Singleline).Value)["__RequestVerificationToken"];
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PostAsync("/admin/do/remove", new FormUrlEncodedContent(new Dictionary<string, string> { ["id"] = phone.ToString(), ["__RequestVerificationToken"] = token }))).StatusCode); Assert.Single(await People(phone, tablet));
        var gone = await Do(admin, page, "remove", new() { ["id"] = phone.ToString(), ["sure"] = "yes" }); Assert.Null(gone.Undo); Assert.Empty(await People(phone, tablet)); Assert.Single(await People(stranger)); Assert.Equal(1, await Db(db => db.Players.CountAsync(p => p.Id == one.Id || p.Id == two.Id || p.Id == other.Id)));
        Assert.Contains("not here any more", await admin.GetStringAsync(page));
        await Db(async db => { await db.PersonLinks.Where(l => l.A == stranger).ExecuteDeleteAsync(); await SamePerson.RefreshAsync(db); return true; });
    }
}
