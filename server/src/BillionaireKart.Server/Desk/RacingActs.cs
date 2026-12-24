using BillionaireKart.Server.Data;
using BillionaireKart.Server.Rooms;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Desk;

/// <summary>Voiding a rated race, and counting it again. Ratings build on each other, so only somebody whose latest rated race it was gets the valuation from before
/// it back, and whoever has been in another one since keeps theirs. A valuation is always worked out from the races on record and which of them count, and never from
/// what it is now. So the same races give the same valuations, in whatever order they were voided and counted.</summary>
public static class RacingActs
{
    public static void Add()
    {
        Preparations.Add(RoomsNow.Ask); Preparations.Add(RaceDetail.Ask);
        Acts.Add("void-race", a => Set(a, true)); Acts.Add("count-race", a => Set(a, false));
    }

    static async Task<Done> Set(Act a, bool voided)
    {
        if (!long.TryParse(a["id"], out long id)) return Done.No("That race is not here any more."); var db = a.Db; await using var tx = await db.Database.BeginTransactionAsync();
        // two presses at once wait for each other here, and a race that ends meanwhile waits below, as it holds the same players (Rating/RatingService.cs)
        if (await db.Races.FromSql($"SELECT * FROM races WHERE id = {id} FOR UPDATE").FirstOrDefaultAsync() is not { } race) return Done.No("That race is not here any more."); var name = Analytics.Names.Track(race.TrackId);
        if (race.VoidedAt != null == voided) return Done.No(voided ? $"The race on {name} is voided already." : $"The race on {name} counts already.");
        var ids = await Rated(db).Where(r => r.RaceId == id).Select(r => r.PlayerId!.Value).ToListAsync(); var players = await db.Players.FromSql($"SELECT * FROM players WHERE id = ANY({ids}) ORDER BY id FOR UPDATE").ToListAsync();
        race.VoidedAt = voided ? DateTimeOffset.UtcNow : null; await db.SaveChangesAsync(); int moved = 0;
        foreach (var p in players)
        {
            p.Races = await Rated(db).CountAsync(r => r.PlayerId == p.Id && r.Race.VoidedAt == null);   // the old admin did not always lower it
            var own = await Rated(db).Where(r => r.PlayerId == p.Id && (p.ResetAt == null || r.Race.EndedAt > p.ResetAt)).OrderBy(r => r.RaceId).Select(r => new { Counts = r.Race.VoidedAt == null, r.MuBefore, r.SigmaBefore, r.MuAfter, r.SigmaAfter }).ToListAsync();
            if (own.Count == 0) continue;   // reset since, so none of them says anything of it
            var (mu, sigma) = own.LastOrDefault(r => r.Counts) is { } last ? (last.MuAfter!.Value, last.SigmaAfter!.Value) : (own[0].MuBefore!.Value, own[0].SigmaBefore!.Value);
            if ((p.Mu, p.Sigma) == (mu, sigma)) continue; (p.Mu, p.Sigma) = (mu, sigma); moved++;
        }
        await db.SaveChangesAsync(); await tx.CommitAsync();
        var went = moved == 0 ? "No valuation changed." : $"{Say.Many(moved, "valuation")} went back to what {(moved == 1 ? "it was" : "they were")} {(voided ? "before" : "after")} it.";
        return new($"{(voided ? $"Voided the race on {name}." : $"The race on {name} counts again.")} {went}", new(voided ? "count-race" : "void-race", new() { ["id"] = a["id"]! }));
    }
    /// <summary>What a race did to somebody's rating. Whoever was too fast in it was not rated.</summary>
    static IQueryable<RaceResult> Rated(KartDb db) => db.RaceResults.AsNoTracking().Where(r => r.PlayerId != null && !r.Voided && r.MuBefore != null && r.SigmaBefore != null && r.MuAfter != null && r.SigmaAfter != null);

    /// <summary>Everybody's latest rated race that counts, by player.</summary>
    static Dictionary<Guid, long> Latest(DeskBook b) => b.Keep("latest-rated", () => b.Meets.Concat(b.Unseen).Where(m => m.Rated is { Voided: false }).SelectMany(m => m.Rated!.Results.Where(r => r.PlayerId != null && !r.Voided).Select(r => (Who: r.PlayerId!.Value, m.Rated!.Id))).GroupBy(x => x.Who).ToDictionary(g => g.Key, g => g.Max(x => x.Id)));

    public static Markup VoidButton(Screen d, Meet m)
    {
        if (m.Rated is not { } r) return Markup.Empty; var with = new Dictionary<string, string> { ["id"] = r.Id.ToString(System.Globalization.CultureInfo.InvariantCulture) }; if (r.Voided) return Acts.Button(d, "count-race", "Count this race again", with);
        var latest = Latest(d.Book); var rated = OnlinePage.Parts(d.Book, m).Where(p => p.Result is { PlayerId: not null, Voided: false, MuBefore: not null }).ToLookup(p => p.Result!.PlayerId!.Value is var id && d.Book.Resets.TryGetValue(id, out var at) && at >= r.Ended ? "reset" : latest.GetValueOrDefault(id) == r.Id ? "back" : "later");
        string Told(string which, Func<bool, string> rest) => rated[which].ToList() is { Count: > 0 } who ? $"{Say.Cap(Say.List(who.Select(p => p.Inside)))} {rest(who.Count > 1 || who[0].P is { You: true })}" : "";
        var text = string.Join(' ', new[] { Told("back", many => $"{(many ? "go" : "goes")} back to the valuation from before it."), Told("later", many => $"{(many ? "have" : "has")} been in a rated race since, and {(many ? "keep" : "keeps")} the valuation of today."), Told("reset", many => $"had the valuation reset since, and {(many ? "keep" : "keeps")} it.") }.Where(t => t.Length > 0));
        return Acts.Button(d, "void-race", "Void this race", with, sure: new("Void this race?", text.Length > 0 ? text : "Nobody’s valuation changes.", "Void this race"));
    }
}
