using BillionaireKart.Server.Data;
using BillionaireKart.Server.Rooms;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Desk;

/// <summary>Voiding a rated race, and counting it again. Ratings build on each other, so only somebody whose latest rated race it was can get the valuation
/// from before it back. Whoever has been in another one since keeps theirs.</summary>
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
        var race = await db.Races.Include(r => r.Results).FirstOrDefaultAsync(r => r.Id == id); if (race == null) return Done.No("That race is not here any more."); var name = Analytics.Names.Track(race.TrackId);
        if (race.VoidedAt != null == voided) return Done.No(voided ? $"The race on {name} is voided already." : $"The race on {name} counts already.");
        // a race that ends meanwhile waits for this, as it holds the same players (Rating/RatingService.cs)
        var rated = race.Results.Where(r => r.PlayerId != null && !r.Voided && r is { MuBefore: not null, SigmaBefore: not null, MuAfter: not null, SigmaAfter: not null }).ToList(); var ids = rated.Select(r => r.PlayerId!.Value).ToList();
        var players = (await db.Players.FromSql($"SELECT * FROM players WHERE id = ANY({ids}) ORDER BY id FOR UPDATE").ToListAsync()).ToDictionary(p => p.Id); int moved = 0;
        foreach (var r in rated)
        {
            if (!players.TryGetValue(r.PlayerId!.Value, out var p)) continue; var latest = await db.RaceResults.Where(x => x.PlayerId == p.Id && x.Race.VoidedAt == null && !x.Voided).MaxAsync(x => (long?)x.RaceId);
            if (voided)
            {
                if (latest != race.Id) continue; p.Mu = r.MuBefore!.Value; p.Sigma = r.SigmaBefore!.Value; if (p.Races > 0) p.Races--;
            }
            else
            {
                // only while they are where the race found them: then it is as if it had never been voided
                if (latest > race.Id || p.Mu != r.MuBefore || p.Sigma != r.SigmaBefore) continue; p.Mu = r.MuAfter!.Value; p.Sigma = r.SigmaAfter!.Value; p.Races++;
            }
            moved++;
        }
        race.VoidedAt = voided ? DateTimeOffset.UtcNow : null; await db.SaveChangesAsync(); await tx.CommitAsync();
        var went = moved == 0 ? "No valuation changed." : voided ? $"{Say.Many(moved, "valuation")} went back to before it." : $"{Say.Many(moved, "valuation")} {(moved == 1 ? "is" : "are")} as after it again.";
        return new($"{(voided ? $"Voided the race on {name}." : $"The race on {name} counts again.")} {went}", new(voided ? "count-race" : "void-race", new() { ["id"] = a["id"]! }));
    }

    /// <summary>Everybody's latest rated race that counts, by player.</summary>
    static Dictionary<Guid, long> Latest(DeskBook b) => b.Keep("latest-rated", () => b.Meets.Concat(b.Unseen).Where(m => m.Rated is { Voided: false }).SelectMany(m => m.Rated!.Results.Where(r => r.PlayerId != null && !r.Voided).Select(r => (Who: r.PlayerId!.Value, m.Rated!.Id))).GroupBy(x => x.Who).ToDictionary(g => g.Key, g => g.Max(x => x.Id)));

    public static Markup VoidButton(Screen d, Meet m)
    {
        if (m.Rated is not { } r) return Markup.Empty; var with = new Dictionary<string, string> { ["id"] = r.Id.ToString(System.Globalization.CultureInfo.InvariantCulture) }; if (r.Voided) return Acts.Button(d, "count-race", "Count this race", with);
        var latest = Latest(d.Book); var rated = OnlinePage.Parts(d.Book, m).Where(p => p.Result is { PlayerId: not null, Voided: false, MuBefore: not null }).ToList(); var back = rated.Where(p => latest.GetValueOrDefault(p.Result!.PlayerId!.Value) == r.Id).ToList(); var stay = rated.Except(back).ToList();
        string Names(List<Part> who) => Say.Cap(Say.List(who.Select(p => p.P is { You: true } ? "you" : p.Name))); bool Many(List<Part> who) => who.Count > 1 || who[0].P is { You: true };
        var text = back.Count == 0 ? "" : $"{Names(back)} {(Many(back) ? "go" : "goes")} back to the valuation from before it."; if (stay.Count > 0) text += $"{(text.Length > 0 ? " " : "")}{Names(stay)} {(Many(stay) ? "have" : "has")} been in a rated race since, and {(Many(stay) ? "keep" : "keeps")} the valuation of today.";
        return Acts.Button(d, "void-race", "Void this race", with, sure: new("Void this race?", text.Length > 0 ? text : "Nobody’s valuation changes.", "Void this race"));
    }
}
