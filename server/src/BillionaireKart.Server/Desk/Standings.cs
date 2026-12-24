using System.Globalization;

namespace BillionaireKart.Server.Desk;

/// <summary>Who has the highest valuation: everybody who was in the rated races of the open list, with what they are worth now. Somebody with several online names stands here with the best of them.</summary>
public static class Standings
{
    const int Few = 8, Most = 500;
    sealed record One(Person P, double Worth, int Races);

    public static Markup Of(View v)
    {
        // some rated races are known only from the result, and who drove them belongs in the whole list
        var folk = v.Bare && v.Span.IsAll ? v.Book.People.Where(p => v.You || !p.You) : v.Scope.Rows(From.Races).Select(r => r.P).OfType<Person>().Distinct();
        // how often somebody raced is of the open list, as everything beside it is
        var here = v.Bare && v.Span.IsAll ? null : v.Scope.Rows(From.Races).Cast<RaceRun>().Where(r => r.P != null).GroupBy(r => r.P!).ToDictionary(g => g.Key, g => RaceRun.Races(g));
        List<One> all = [.. folk.Select(p => (P: p, Names: p.Online.Where(o => o.Rated > 0).ToList())).Where(x => x.Names.Count > 0).Select(x => new One(x.P, x.Names.Max(o => v.Screen.Settings.Valuation(o.Mu, o.Sigma)), here?.GetValueOrDefault(x.P) ?? x.Names.Sum(o => o.Rated))).OrderByDescending(x => x.Worth).ThenBy(x => Draw.Name(x.P), StringComparer.OrdinalIgnoreCase)];
        if (all.Count == 0) return Markup.Empty; double max = Math.Max(1, all[0].Worth);
        Markup Row(One x) => Markup.Of($"<a class=\"br-r\" href=\"{v.Screen.To(x.P)}\" data-k=\"worth-{x.P.Key}\"><i class=\"bar\" style=\"width:{(x.Worth / max * 100).ToString("0.##", CultureInfo.InvariantCulture)}%\"></i>{Draw.Face(x.P, 22, flag: false, dot: false)}<span class=\"nm\">{Draw.Name(x.P)}{Draw.Star(x.P)}{Draw.Tags(x.P)}</span><span class=\"pc n\">{Say.Races(x.Races)}</span><span class=\"q n\">{Say.Money(x.Worth)}</span></a>");
        return Markup.Of($"<section class=\"bd-ch\"><header><h2>Highest valuations</h2></header><div class=\"br worth\">{all.Take(Few).Select(Row)}{(all.Count > Few ? Markup.Of($"<details class=\"more\" id=\"worth-more\"><summary>All {Say.Num(all.Count)}</summary>{all.Skip(Few).Take(Most).Select(Row)}</details>") : null)}</div></section>");
    }
}
