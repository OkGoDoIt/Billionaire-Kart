using System.Net;
using System.Text.Json;
using BillionaireKart.Server.Web;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;

namespace BillionaireKart.Tests;

/// <summary>News of a friends' room for a phone whose player is in another app (Web/RoomNews.cs).</summary>
[Collection("app")]
public sealed class RoomNewsTests(TestApp app)
{
    static async Task<HttpResponseMessage> Ask(HttpClient http, string code, int members, string phase, CancellationToken ct = default, Gamer? by = null, string more = "")
    {
        var req = new HttpRequestMessage(HttpMethod.Get, $"/api/rooms/news?members={members}&phase={phase}{more}");
        if (by != null) req.Headers.Add("Cookie", by.Cookie);
        req.Headers.Add(RoomNews.Header, code);
        return await http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
    }

    static async Task<JsonElement> Read(HttpResponseMessage res) =>
        JsonDocument.Parse(await res.Content.ReadAsStringAsync().WaitAsync(TimeSpan.FromSeconds(5))).RootElement;

    static async Task Until(Func<bool> done)
    {
        for (int i = 0; i < 100 && !done(); i++) await Task.Delay(50);
        Assert.True(done());
    }

    [Fact]
    public async Task A_phone_that_is_away_hears_who_came_and_when_the_race_starts()
    {
        await app.UseSettings();
        var news = app.Factory.Services.GetRequiredService<RoomNews>();
        var http = app.Http();
        await using var a = await app.NewGamer();
        await a.Send(new { t = "create" });
        var code = (await a.Room(r => r.Str("phase") == "lobby")).Str("code")!;

        Assert.Equal(HttpStatusCode.NotFound, (await Ask(http, "ZZZZ", 1, "lobby")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Ask(http, "not a code", 1, "lobby")).StatusCode);

        var waiting = await Ask(http, code, 1, "lobby");
        var second = await Ask(http, code, 1, "lobby");
        var start = await Ask(http, code, 1, "lobby", more: "&only=start");
        var last = await Ask(http, code, 1, "lobby", more: "&only=start");
        Assert.Equal(HttpStatusCode.TooManyRequests, (await Ask(http, code, 1, "lobby")).StatusCode);   // four from one address
        Assert.Equal(4, news.Waiting);
        await a.Send(new { t = "racer", id = "elon" });   // a change, but no news
        await a.Room(r => r.MemberOf(a.Id).Str("racer") == "elon");
        Assert.Equal(4, news.Waiting);

        await using var b = await app.NewGamer();
        await b.Send(new { t = "join", code });
        var came = await Read(waiting);
        Assert.Equal((2, "lobby", false, false), (came.Int("members"), came.Str("phase"), came.GetProperty("again").GetBoolean(), came.GetProperty("gone").GetBoolean()));
        Assert.Equal(2, (await Read(second)).Int("members"));
        await Until(() => news.Waiting == 2);   // the two that want to hear only of a start
        Assert.Equal(2, (await Read(await Ask(http, code, 1, "lobby"))).Int("members"));   // came while the phone was on its way out: said at once

        // a name is only for somebody with a seat, and wait=0 never waits
        await b.Send(new { t = "name", name = "Sam" });
        await a.Room(r => r.MemberOf(b.Id).Str("name") == "Sam");
        using var snapshot = await Ask(http, code, 2, "lobby", by: a, more: "&wait=0");
        Assert.True(snapshot.Headers.CacheControl?.NoStore);
        Assert.True(waiting.Headers.CacheControl?.NoStore);
        var mine = await Read(snapshot);
        Assert.Equal((2, "Sam"), (mine.GetProperty("last").Int("n"), mine.GetProperty("last").Str("name")));
        Assert.True(mine.Int("capacity") >= 2);
        await using var stranger = await app.NewGamer();
        foreach (var by in new[] { null, stranger })
        {
            var seen = await (await Ask(http, code, 2, "lobby", by: by, more: "&wait=0")).Content.ReadAsStringAsync();
            Assert.DoesNotContain("Sam", seen);
        }

        await b.Send(new { t = "racer", id = "sam" });
        await a.Room(r => r.MemberOf(b.Id).Str("racer") == "sam");
        await a.Send(new { t = "start" });
        Assert.Equal("track", (await Read(start)).Str("phase"));
        Assert.Equal("track", (await Read(last)).Str("phase"));
    }

    [Fact]
    public async Task A_phone_that_is_away_hears_that_its_last_friend_has_left()
    {
        await app.UseSettings();
        var news = app.Factory.Services.GetRequiredService<RoomNews>();
        var http = app.Http();
        await using var a = await app.NewGamer();
        await a.Send(new { t = "create", unified = true, racer = "elon" });
        var code = (await a.Room(r => r.Str("phase") == "lobby")).Str("code")!;
        await a.Send(new { t = "local", key = "p2", racer = "sam" });   // two people at this phone are still nobody else
        await a.Room(r => r.Arr("members").Count() == 2);
        await using var b = await app.NewGamer();
        await b.Send(new { t = "join", code, screen = "own", racer = "zuck" });
        await a.Room(r => r.Arr("members").Count() == 3);

        // before anybody has come, the same room is worth waiting in; with company, one who is only away has not left
        var early = await Ask(http, code, 2, "lobby", by: a);
        Assert.Equal(3, (await Read(early)).Int("members"));
        var waiting = await Ask(http, code, 3, "lobby", by: a);
        var start = await Ask(http, code, 3, "lobby", by: a, more: "&only=start");
        Assert.Equal(2, news.Waiting);

        await b.Send(new { t = "leave" });
        Assert.True((await Read(waiting)).GetProperty("gone").GetBoolean());
        Assert.True((await Read(start)).GetProperty("gone").GetBoolean());
        Assert.Equal(HttpStatusCode.NotFound, (await Ask(http, code, 3, "lobby", by: a, more: "&wait=0")).StatusCode);   // left while the phone was on its way out
        Assert.Equal(HttpStatusCode.OK, (await Ask(http, code, 2, "lobby", by: a, more: "&wait=0")).StatusCode);           // an invitation nobody has answered yet
    }

    [Fact]
    public async Task Waiting_keeps_no_room_open_and_a_phone_that_hangs_up_is_forgotten()
    {
        await app.UseSettings(new() { ["SeatHoldSeconds"] = "0.2" });
        var news = app.Factory.Services.GetRequiredService<RoomNews>();
        await using var a = await app.NewGamer();
        await a.Send(new { t = "create" });
        var code = (await a.Room(r => r.Str("phase") == "lobby")).Str("code")!;

        using (var hang = new CancellationTokenSource())
        {
            var left = await Ask(app.Http(), code, 1, "lobby", hang.Token);
            Assert.Equal(1, news.Waiting);
            left.Dispose();
            await Until(() => news.Waiting == 0);
        }
        var waiting = await Ask(app.Http(), code, 1, "lobby");
        await a.DisposeAsync();   // the only player goes: the seat and the room end as they would with nobody waiting
        Assert.True((await Read(waiting)).GetProperty("gone").GetBoolean());

        await using var c = await app.NewGamer();
        await c.Send(new { t = "find" });
        var open = (await c.Room(r => r.GetProperty("public").GetBoolean())).Str("code")!;
        Assert.Equal(HttpStatusCode.NotFound, (await Ask(app.Http(), open, 1, "lobby")).StatusCode);   // strangers are no news
    }

    [Fact]
    public async Task A_deploy_answers_everybody_at_once()
    {
        await app.UseSettings();
        var server = new WebApplicationFactory<Program>();
        _ = server.Server;
        await using var a = await app.NewGamer(factory: server);
        await a.Send(new { t = "create" });
        var code = (await a.Room(r => r.Str("phase") == "lobby")).Str("code")!;
        var waiting = await Ask(app.Http(factory: server), code, 1, "lobby");
        var said = Read(waiting);
        await Task.Run(() => server.DisposeAsync().AsTask()).WaitAsync(TimeSpan.FromSeconds(10));
        Assert.True((await said).GetProperty("again").GetBoolean());
    }
}
