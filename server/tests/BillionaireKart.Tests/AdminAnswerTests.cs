using System.Net;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Desk;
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
        // and its page no longer says what it gave
        Assert.DoesNotContain("Valuation</th>", await admin.Read($"/admin/racing/rated/x{rated.Id}")); Assert.Contains("Count this race again", await admin.Read($"/admin/racing/rated/x{rated.Id}"));
        // taken back it is as if nothing had been done, and never twice
        await admin.Undo(done); Assert.Equal((27, 9, 1), await Rating()); await admin.Undo(done); Assert.Equal((27, 9, 1), await Rating());
        await db.Races.Where(r => r.RoomCode == "BCDF" && r.Results.Any(x => x.PlayerId == gamer.Id)).ExecuteDeleteAsync();
    }

    [Fact]
    public async Task However_much_there_is_to_say_and_to_remember_the_bar_and_its_undo_are_there()
    {
        // a browser drops a cookie of more than 4,096 bytes, as this client does
        var admin = await app.Admin; string name = new('\u00e9', 160), places = string.Join(',', Enumerable.Range(0, 400).Select(i => i % 2 == 0 ? "SE" : "DE")), page = "/admin/explore/own?m=people&by=where"; using var scope = app.Factory.Services.CreateScope(); var db = scope.ServiceProvider.GetRequiredService<KartDb>();
        var kept = new KeptPicture { Name = name, Address = $"{page}&where={places}", At = DateTimeOffset.UtcNow }; db.KeptPictures.Add(kept); await db.SaveChangesAsync();
        try
        {
            var books = app.Factory.Services.GetRequiredService<DeskBooks>(); var book = await app.Book(); var done = await admin.Press(page, "drop-picture", new() { ["id"] = kept.Id.ToString() }); Assert.Equal($"No longer kept: {name}.", done.Says); Assert.False(await db.KeptPictures.AnyAsync());
            await admin.Undo(done); Assert.Equal(name, (await db.KeptPictures.AsNoTracking().SingleAsync()).Name); Assert.Same(book, await books.GetAsync());   // nothing that the book has was changed
            Assert.Null((await admin.Press(page, "take-back", new() { ["key"] = "long gone" })).Undo); Assert.Same(book, await books.GetAsync());   // nor by a press that does nothing

            // both fields filled to the end, as often as one likes
            var link = new Dictionary<string, string> { ["other"] = new('S', 40), ["note"] = new('N', 40), ["opens"] = "front" }; foreach (var end in new[] { "", " (2)", " (3)" }) Assert.Equal($"Made: {link["other"]}, {link["note"]}{end}", (await admin.Press("/admin/growth/links", "post-link", link)).Says);
        }
        finally { await db.KeptPictures.ExecuteDeleteAsync(); await db.PostedLinks.Where(l => l.Name.StartsWith("SSSS")).ExecuteDeleteAsync(); }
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
            Assert.Contains("Enter a time, such as 1:52.0.", refused);
            Assert.Matches("name=\"track:davos\"[^>]* value=\"9999\" aria-invalid=\"true\"", refused);
            Assert.Contains("value=\"61\"", refused);
            Assert.Matches("for=\"t-davos\"(?:(?!class=\"rr\").)*?id=\"set-say\"", refused);   // in the row of the field that is wrong
            Assert.Contains("value=\"1:52.5\"", await Save("TrackMinRaceSeconds", ("track:davos", "1:52.5"), ("track:mars-colony", "61"))); Assert.Equal((112.5, 61), (app.Settings.Current.TrackMinRaceSeconds["davos"], app.Settings.Current.TrackMinRaceSeconds["mars-colony"]));
            Assert.Contains("Pick one of the places.", await Save("AdminTimeZone", ("value", "Mars/Olympus_Mons")));
            Assert.Equal("Europe/Stockholm", app.Settings.Current.AdminTimeZone.Id);
        }
        finally { await app.UseSettings(); }
    }
}
