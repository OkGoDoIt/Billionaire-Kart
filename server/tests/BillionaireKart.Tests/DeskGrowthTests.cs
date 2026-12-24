using System.Net;
using System.Net.Http.Json;
using System.Text.RegularExpressions;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Desk;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace BillionaireKart.Tests;

/// <summary>A link made in the admin, from the press on "Make link" to the people who are counted for it.</summary>
[Collection("app")]
public sealed class DeskGrowthTests(TestApp app)
{
    const string Chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";

    async Task<string> Do(string act, params (string, string)[] with) => Uri.UnescapeDataString((await (await app.Admin).Press("/admin/growth/links", act, with.ToDictionary(x => x.Item1, x => x.Item2))).Address);
    /// <summary>Somebody opens an address of the game, as src/core/tally.js reports it.</summary>
    async Task<Guid> Visit(string? query, Guid? who = null, string? referrer = null, bool site = false)
    {
        var visitor = who ?? Guid.NewGuid(); var q = Microsoft.AspNetCore.WebUtilities.QueryHelpers.ParseQuery(query); string? Of(string k) => q.TryGetValue(k, out var v) ? v.ToString() : null;
        var v = new { visitor, visit = Guid.NewGuid(), started = 0, landing = "home", first_page = site ? "front" : "play", site, game = !site, @ref = referrer, utm_source = Of("utm_source"), utm_campaign = Of("utm_campaign"), screen = new[] { 1920, 1080 }, view = new[] { 1500, 800 } };
        var req = new HttpRequestMessage(HttpMethod.Post, "/api/tally") { Content = JsonContent.Create(new { v, sent = 1, e = new[] { new { n = "page", s = 1, t = 1 } } }) }; req.Headers.TryAddWithoutValidation("User-Agent", Chrome);
        Assert.Equal(HttpStatusCode.NoContent, (await app.Http().SendAsync(req)).StatusCode); return visitor;
    }
    static string Query(DeskBook b, string tag) => new Uri(b.Links.Single(l => l.Tag == tag).Url).Query;

    [Fact]
    public async Task A_visit_through_a_posted_link_is_counted_as_that_link_and_no_other()
    {
        await app.UseSettings();
        Assert.Equal("/admin/growth/links/r-tests", await Do("post-link", ("site", "Reddit"), ("opens", "front"), ("note", "r/Tests")));
        // the same place and note again is another link, and so is one without a note, which has the day
        Assert.Equal("/admin/growth/links/reddit-r-tests", await Do("post-link", ("site", "Reddit"), ("opens", "race"), ("track", "davos"), ("note", "r/tests")));
        Assert.StartsWith("/admin/growth/links/boingboing-", await Do("post-link", ("site", "Reddit"), ("other", "Boïng Boing"), ("opens", "track"), ("track", "no-such-track")));
        Assert.Equal("/admin/growth/links", await Do("post-link", ("opens", "front")));   // nowhere to post it
        // the browser made the address and copied it, so that one is saved, if it is one and is free
        (string, string)[] Copied(string note, string source, string tag) => [("site", "Bluesky"), ("opens", "front"), ("note", note), ("source", source), ("tag", tag), ("copied", "yes")];
        Assert.Equal("/admin/growth/links/hawai-i", await Do("post-link", Copied("Hawai‘i", "bluesky", "hawai-i"))); Assert.Equal("/admin/growth/links/bluesky-ni-hao", await Do("post-link", Copied("nǐ hǎo", "bluesky", "bluesky-ni-hao")));
        Assert.Equal("/admin/growth/links/hawaii", await Do("post-link", Copied("Hawaii", "bluesky", "hawai-i")));   // that one is another link's by now
        Assert.Equal("/admin/growth/links/dhaka-gross", await Do("post-link", Copied("Ḍhākā GROẞ", "a&b", "x|y")));
        var b = await app.Book(); Assert.Equal(["Reddit, r/Tests", "Reddit, r/tests (2)"], b.Links.Where(l => l.Site == "Reddit").Select(l => l.Name).Order(StringComparer.Ordinal));
        Assert.Equal("/t/davos/", b.Links.Single(l => l.Tag == "reddit-r-tests").Path); Assert.Equal("/", b.Links.Single(l => l.Tag.StartsWith("boingboing-", StringComparison.Ordinal)).Path);

        var played = await Visit(Query(b, "r-tests")); var looked = await Visit(Query(b, "r-tests"), site: true);
        var loud = await Visit("?utm_source=REDDIT&utm_campaign=R-Tests");   // some apps and people change the case
        var other = await Visit(Query(b, "reddit-r-tests"));
        var plain = await Visit(null, referrer: "https://www.reddit.com/r/tests/"); var gpt = await Visit("?utm_source=chatgpt.com");   // what ChatGPT adds by itself
        var regular = await Visit(null); await Visit(Query(b, "r-tests"), regular);   // here before the link was
        var stray = await Visit("?utm_source=forum.example&utm_campaign=a%7Cb%2Fc");   // a tag that was not made here

        b = await app.Book(); string? Tag(Guid who) => b.Find(who.ToString())!.Came.Link; string Label(Guid who) => b.Find(who.ToString())!.Came.Label;
        Assert.All([played, looked, loud], p => { Assert.Equal("r-tests", Tag(p), ignoreCase: true); Assert.Equal("Reddit, r/Tests", Label(p)); });
        Assert.Equal("Reddit, r/tests (2)", Label(other)); Assert.Equal(("Reddit", (string?)null), (Label(plain), Tag(plain))); Assert.Equal(("ChatGPT", (string?)null), (Label(gpt), Tag(gpt))); Assert.Null(Tag(regular));
        Assert.Contains(b.Links, l => l is { Tag: "a|b/c", Made: false }); Assert.DoesNotContain('|', Label(stray));

        // the list says so too: two played, and one only read the website
        var admin = await app.Admin; var html = await admin.GetStringAsync("/admin/growth/links/r-tests"); var row = Regex.Match(html, "data-id=\"r-tests\".*?</a>", RegexOptions.Singleline).Value;
        Assert.Contains("<b>2</b>", row); Assert.Contains("1 only the website", row); Assert.Contains("1 person opened it who had been here before.", html);
        Assert.Equal(HttpStatusCode.OK, (await admin.GetAsync("/admin/growth/links/" + Uri.EscapeDataString("a|b/c"))).StatusCode); Assert.Contains("utm_campaign=a%7Cb%2Fc", await admin.GetStringAsync("/admin/growth/links/" + Uri.EscapeDataString("a|b/c")));

        // a new name goes with everybody who came by it, and never makes them people of the website itself
        await Do("name-link", ("id", "r-tests"), ("name", "Reddit")); b = await app.Book();
        Assert.Equal("Reddit", b.Links.Single(l => l.Tag == "r-tests").Name); Assert.NotEqual("Reddit", Label(played)); Assert.Equal(Label(played), Label(loud)); Assert.Equal("Reddit", Label(plain));
        await Do("name-link", ("id", "a|b/c"), ("name", "The forum")); Assert.True((await app.Book()).Links.Single(l => l.Tag == "a|b/c") is { Made: true, Name: "The forum" });

        // deleted and brought back, it is the same link
        using var scope = app.Factory.Services.CreateScope(); var db = scope.ServiceProvider.GetRequiredService<KartDb>(); var l = await db.PostedLinks.AsNoTracking().SingleAsync(x => x.Tag == "reddit-r-tests");
        await Do("unpost-link", ("id", l.Tag)); Assert.False(await db.PostedLinks.AnyAsync(x => x.Tag == l.Tag)); (string, string)[] back = [("id", l.Tag), ("name", l.Name), ("source", l.Source), ("path", l.Path), ("at", l.MadeAt.ToString("O"))];
        await Do("repost-link", back); await Do("repost-link", back); Assert.Equal(l.MadeAt, (await db.PostedLinks.AsNoTracking().SingleAsync(x => x.Tag == l.Tag)).MadeAt);
        await db.PostedLinks.ExecuteDeleteAsync();
    }
}
