using System.Net;
using System.Text.RegularExpressions;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Rating;
using BillionaireKart.Server.Rooms;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace BillionaireKart.Tests;

/// <summary>Voiding a rated race in the admin, and counting it again: who gets a rating back, and who keeps theirs.</summary>
[Collection("app")]
public sealed class RatedRaceTests(TestApp app)
{
    [Fact]
    public async Task Voiding_gives_ratings_back_only_where_nothing_came_after_and_can_be_undone()
    {
        await app.UseSettings();
        await using var a = await app.NewGamer(); await using var b = await app.NewGamer();
        async Task<Dictionary<Guid, (double Mu, double Sigma, int Races)>> Now()
        {
            using var scope = app.Factory.Services.CreateScope(); Guid[] ids = [a.Id, b.Id];
            return await scope.ServiceProvider.GetRequiredService<KartDb>().Players.Where(p => ids.Contains(p.Id)).ToDictionaryAsync(p => p.Id, p => (p.Mu, p.Sigma, p.Races));
        }
        async Task<long> Race(string code, params Guid[] order)
        {
            var entries = order.Select((id, i) => new RatedEntry(i, i == 0 ? "sam" : "elon", id, null, 100 + i, false, false, false)).Append(new RatedEntry(7, "zuck", null, CpuLevel.Normal, 120, false, false, false)).ToList();
            await app.Factory.Services.GetRequiredService<RatingService>().RateAndStoreAsync(code, "davos", 150, CpuLevel.Normal, DateTimeOffset.UtcNow.AddMinutes(-3), entries);
            using var scope = app.Factory.Services.CreateScope(); return (await scope.ServiceProvider.GetRequiredService<KartDb>().Races.SingleAsync(r => r.RoomCode == code)).Id;
        }
        var start = await Now(); long first = await Race("VOIDA", a.Id, b.Id); var one = await Now(); long second = await Race("VOIDB", b.Id); var two = await Now();
        Assert.NotEqual(start[a.Id], one[a.Id]); Assert.NotEqual(one[b.Id], two[b.Id]);

        var admin = await app.Admin; await app.Book(); var page = await admin.GetStringAsync("/admin/racing/rated/x" + first); Assert.Contains("Void this race", page);
        var field = Regex.Match(page, "name=\"(__RequestVerificationToken)\" value=\"([^\"]+)\"");
        async Task Do(string act, long race, bool token = true)
        {
            var with = new Dictionary<string, string> { ["id"] = race.ToString(), ["back"] = "/admin/racing/rated" }; if (token) with[field.Groups[1].Value] = WebUtility.HtmlDecode(field.Groups[2].Value);
            Assert.Equal(token ? HttpStatusCode.Redirect : HttpStatusCode.BadRequest, (await admin.PostAsync("/admin/do/" + act, new FormUrlEncodedContent(with))).StatusCode);
        }
        await Do("void-race", first, token: false); Assert.Equal(two, await Now());

        // B has been in another race since, and keeps the rating of today
        await Do("void-race", first); var now = await Now(); Assert.Equal(start[a.Id], now[a.Id]); Assert.Equal(two[b.Id], now[b.Id]);
        await Do("void-race", first); Assert.Equal(now, await Now());
        await Do("count-race", first); Assert.Equal(two, await Now());

        // the latest race of B, void and back
        await Do("void-race", second); now = await Now(); Assert.Equal(one[b.Id], now[b.Id]); Assert.Equal(two[a.Id], now[a.Id]);
        await Do("count-race", second); Assert.Equal(two, await Now());
        Assert.Contains("Void this race", await admin.GetStringAsync("/admin/racing/rated/x" + second));
    }
}
