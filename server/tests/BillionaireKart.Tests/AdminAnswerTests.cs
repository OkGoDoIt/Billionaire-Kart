using System.Net;
using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace BillionaireKart.Tests;

/// <summary>What the admin's buttons do, and that the page says it where the button is.</summary>
[Collection("app")]
public sealed class AdminAnswerTests(TestApp app)
{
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
        Assert.Contains("No valuation changed.", (await admin.Press("/admin/racing/online", "void-race", new() { ["id"] = tooFast.Id.ToString() })).Says);
        Assert.Equal((27, 9, 1), await Rating());
        db.Races.Add(Raced(27, 27, true));
        await db.SaveChangesAsync();
        var done = await admin.Press("/admin/racing/online", "void-race", new() { ["id"] = rated.Id.ToString() });
        Assert.Equal("Voided the race on Datacenter Dash. 1 valuation went back to what it was before it.", done.Says); Assert.Equal((24, 8, 0), await Rating());
        // taken back it is as if nothing had been done, and never twice
        await admin.Undo(done); Assert.Equal((27, 9, 1), await Rating()); await admin.Undo(done); Assert.Equal((27, 9, 1), await Rating());
        await db.Races.Where(r => r.RoomCode == "BCDF" && r.Results.Any(x => x.PlayerId == gamer.Id)).ExecuteDeleteAsync();
    }

    [Fact]
    public async Task A_setting_is_answered_beside_itself_and_a_refused_one_keeps_what_was_typed()
    {
        await app.UseSettings();
        var admin = await app.Admin;
        async Task<string> Save(string key, params (string, string)[] fields)
        {
            var page = "/admin/settings/all/" + key;
            return WebUtility.HtmlDecode((await admin.Press(page, "setting", new(fields.Select(f => KeyValuePair.Create(f.Item1, f.Item2))) { ["id"] = key })).Html);
        }
        try
        {
            var saved = await Save("AdminTimeZone", ("value", "Europe/Stockholm"));
            Assert.Contains("Your time zone: Stockholm. It was Los Angeles.", saved);
            Assert.Matches("value=\"Europe/Stockholm\" selected", saved);
            Assert.DoesNotContain("It was Los Angeles", await admin.GetStringAsync("/admin/settings/all/AdminTimeZone"));   // said once
            var refused = await Save("TrackMinRaceSeconds", ("track:davos", "9999"), ("track:mars-colony", "61"));
            Assert.Contains("Davos Circuit: enter seconds from 0 to 3,600.", refused);
            Assert.Matches("name=\"track:davos\"[^>]* value=\"9999\" aria-invalid=\"true\"", refused);
            Assert.Contains("value=\"61\"", refused);
            Assert.Contains("Pick one of the places.", await Save("AdminTimeZone", ("value", "Mars/Olympus_Mons")));
            Assert.Equal("Europe/Stockholm", app.Settings.Current.AdminTimeZone.Id);
        }
        finally { await app.UseSettings(); }
    }
}
