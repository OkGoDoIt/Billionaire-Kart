using System.Net;
using System.Text.RegularExpressions;
using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace BillionaireKart.Tests;

/// <summary>What the admin's buttons do, and that the page says it where the button is.</summary>
[Collection("app")]
public sealed class AdminAnswerTests(TestApp app)
{
    static async Task<HttpResponseMessage> Post(HttpClient admin, string page, string handler, params (string Name, string Value)[] fields)
    {
        var token = Regex.Match(await admin.GetStringAsync(page), "name=\"__RequestVerificationToken\" type=\"hidden\" value=\"([^\"]+)\"").Groups[1].Value;
        return await admin.PostAsync(page + handler, new FormUrlEncodedContent(fields.Append(("__RequestVerificationToken", token)).Select(f => KeyValuePair.Create(f.Item1, f.Item2))));
    }

    [Fact]
    public async Task Voiding_a_race_gives_the_rating_back_past_a_later_race_that_was_not_rated()
    {
        await app.UseSettings();
        await using var gamer = await app.NewGamer();
        using var scope = app.Factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<KartDb>();
        var now = DateTimeOffset.UtcNow;
        Race Raced(double before, double after, bool tooFast) => new()
        {
            RoomCode = "BCDF", TrackId = "datacenter-dash", Cc = 150, StartedAt = now.AddMinutes(-5), EndedAt = now,
            Results = [new() { Racer = "zuck", PlayerId = gamer.Id, Rank = 1, MuBefore = before, SigmaBefore = before / 3, MuAfter = after, SigmaAfter = after / 3, Voided = tooFast }],
        };
        Race rated = Raced(24, 27, false), tooFast = Raced(27, 27, true);
        db.Races.Add(rated);
        await db.SaveChangesAsync();
        db.Races.Add(tooFast);
        await db.SaveChangesAsync();
        await db.Players.Where(p => p.Id == gamer.Id).ExecuteUpdateAsync(u => u.SetProperty(p => p.Mu, 27).SetProperty(p => p.Sigma, 9).SetProperty(p => p.Races, 1));
        Task<(double, double, int)> Rating() => db.Players.AsNoTracking().Where(p => p.Id == gamer.Id).Select(p => new ValueTuple<double, double, int>(p.Mu, p.Sigma, p.Races)).SingleAsync();

        var admin = await app.Admin;
        // the race they were too fast in changed nothing, so voiding it gives nothing back
        Assert.Equal(HttpStatusCode.Redirect, (await Post(admin, "/admin/races", "?handler=Void", ("id", tooFast.Id.ToString()))).StatusCode);
        Assert.Equal((27, 9, 1), await Rating());
        db.Races.Add(Raced(27, 27, true));
        await db.SaveChangesAsync();
        Assert.Equal(HttpStatusCode.Redirect, (await Post(admin, "/admin/races", "?handler=Void", ("id", rated.Id.ToString()))).StatusCode);
        Assert.Equal((24, 8, 0), await Rating());
        var page = WebUtility.HtmlDecode(await admin.GetStringAsync("/admin/races"));
        Assert.Matches($"id=\"race-{rated.Id}\"[\\s\\S]*?Voided the race and restored 1 rating\\.[\\s\\S]*?</section>", page);
        Assert.Contains("Datacenter Dash", page);
        Assert.DoesNotContain("datacenter-dash", page);
        await db.Races.Where(r => r.RoomCode == "BCDF" && r.Results.Any(x => x.PlayerId == gamer.Id)).ExecuteDeleteAsync();
    }

    [Fact]
    public async Task A_setting_is_answered_beside_itself_and_a_refused_one_keeps_what_was_typed()
    {
        await app.UseSettings();
        var admin = await app.Admin;
        static string Form(string page, string key) => Regex.Match(page, $"<form [^>]*id=\"{key}\"[\\s\\S]*?</form>").Value;
        try
        {
            await Post(admin, "/admin/settings", "", ("key", "AdminTimeZone"), ("value", "Europe/Stockholm"));
            var page = await admin.GetStringAsync("/admin/settings");
            Assert.Contains("Saved", Form(page, "AdminTimeZone"));
            Assert.Matches("value=\"Europe/Stockholm\" selected", Form(page, "AdminTimeZone"));
            Assert.DoesNotContain(">Saved<", await admin.GetStringAsync("/admin/settings"));   // said once
            var refused = await Post(admin, "/admin/settings", "", ("key", "TrackMinRaceSeconds"), ("track:davos", "9999"), ("track:mars-colony", "61"));
            var form = Form(await refused.Content.ReadAsStringAsync(), "TrackMinRaceSeconds");
            Assert.Contains("Enter seconds from 0 to 3600 for Davos", form);
            Assert.Contains("autofocus", form);
            Assert.Contains("value=\"9999\"", form);
            Assert.Contains("value=\"61\"", form);
            Assert.Equal(HttpStatusCode.OK, (await Post(admin, "/admin/settings", "", ("key", "AdminTimeZone"), ("value", "Mars/Olympus_Mons"))).StatusCode);
            Assert.Equal("Europe/Stockholm", app.Settings.Current.AdminTimeZone.Id);
        }
        finally { await app.UseSettings(); }
    }
}
