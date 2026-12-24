using static BillionaireKart.Server.Desk.Pictures;

namespace BillionaireKart.Server.Desk;

/// <summary>
/// What people did right after something, or right before it. Everybody is counted once, with the first time they did it, so the rows add up to the people above
/// them. A row leads on to what came after that one. The way so far is in the address: "after.finished.shared", or "before.started".
/// </summary>
public static class NextPicture
{
    const int MostSteps = 12; const string Begin = "begin";   // before the first thing of all there is nothing
    static readonly string[] Starts = ["front", "guide", "directory", "quiz", "support", "tvguide", "download", "preview", "play", "opened", "menu", "racers", "tracks", "cups", "online", "howto", "items", "records", "options", "started", "finished", "quit", "restarted", Deeds.Closed, "cup", "cupdone", "room", "invited", "shared", "trackshare", "challenge", "padjoin", "tvon", "tvfail", "getapp", "fetched", "installed", "lost", "crash", Deeds.Left, Deeds.Later, Deeds.Another];
    static string Name(string kind) => kind == Begin ? "Nothing, it was the first thing they did" : Deeds.Words[kind];

    static (bool After, string[] Way) Asked(View v)
    {
        var p = (v.Ask.And ?? "").Split('.'); var way = p.Skip(1).TakeWhile(k => Deeds.Words.ContainsKey(k) || k == Begin).Take(MostSteps).ToArray();
        return way.Length == 0 || !Starts.Contains(way[0]) ? (p[0] != "before", ["finished"]) : (p[0] != "before", way);
    }

    /// <summary>What each of them did next. The first one has to be in the period and the filters. What followed counts wherever and whenever it was.</summary>
    static List<(Person P, string Next)> Of(View v, bool after, string[] way) => v.Book.Keep($"next:{after}:{string.Join('.', way)}:{KeyOf(v)}", () =>
    {
        var visits = v.Scope.Rows(From.Everything).Cast<Visit>().ToHashSet(); var races = visits.SelectMany(v.Scope.RacesOf).ToHashSet(); var deeds = Deeds.Of(v.Book); var all = new List<(Person, string)>();
        foreach (var p in visits.Select(x => x.P!).Distinct())
        {
            // only what anybody would wait for: not the quarters of a race, or a part of a page scrolled by
            var d = deeds[p].Where(x => Deeds.Words.ContainsKey(x.Kind)).ToArray(); int at = Array.FindIndex(d, x => x.Kind == way[0] && visits.Contains(x.V) && (x.R == null || races.Contains(x.R))); if (at < 0) continue;
            int by = after ? 1 : -1, i = 1; string At(int n) => n < 0 ? Begin : n >= d.Length ? Deeds.Now : d[n].Kind; while (i < way.Length && At(at + i * by) == way[i] && way[i] is not (Begin or Deeds.Now or Deeds.Never)) i++;
            if (i < way.Length) { if (i == way.Length - 1 && At(at + i * by) == way[i]) all.Add((p, "")); continue; } all.Add((p, At(at + i * by)));
        }
        return all;
    });

    static IReadOnlyList<(string Kind, int N)> Rows(List<(Person P, string Next)> all) => [.. all.Where(x => x.Next != "").GroupBy(x => x.Next).Select(g => (g.Key, N: g.Count())).OrderByDescending(x => x.N).ThenBy(x => Name(x.Key), StringComparer.Ordinal)];

    public static Markup Says(View v)
    {
        var (after, way) = Asked(v); var rows = Rows(Of(v, after, way)); if (rows.Count == 0) return Markup.Of($"{Nothing}");
        return Markup.Of($"{(after && way is ["finished"] ? "After a finish" : $"{(after ? "After" : "Before")} they {Say.Low(Name(way[^1]))}")}: {Some(v, rows.Take(3).Select(r => (r.N, Say.Low(Name(r.Kind)))))}");
    }
    public static Markup Small(View v)
    {
        var (after, way) = Asked(v); var rows = Rows(Of(v, after, way)).Take(4).ToList(); double most = Math.Max(1, rows.Select(r => r.N).DefaultIfEmpty().Max());
        return Thumb(rows.Select((r, i) => Box(8, i * 8.5 + 1, r.N / most * 80, 5.5, "var(--accent)", .75)).Append(rows.Count > 0 ? Markup.Of($"<path d=\"M2 3.7V{N((rows.Count - 1) * 8.5 + 3.7)}{rows.Select((_, i) => Markup.Of($"M2 {N(i * 8.5 + 3.7)}h4"))}\" fill=\"none\" stroke=\"var(--edge)\"/>") : Markup.Empty));
    }

    public static Markup Large(View v)
    {
        if (!v.Scope.Rows(From.Everything).Any()) return None(v, "Nobody like that.", "Nobody has found the game yet.");
        var (after, way) = Asked(v); var all = Of(v, after, way); var rows = Rows(all); int n = all.Count; Ask To(bool a, IEnumerable<string> w) => v.Ask with { As = null, And = (a ? "after." : "before.") + string.Join('.', w) };
        var picks = Markup.Of($"""
            <div class="ask"><label class="pk"><span class="vh">After or before</span><select data-go data-k="nx-side"><option value="{To(true, way[..1])}"{(after ? Markup.Raw(" selected") : null)}>Right after</option><option value="{To(false, way[..1])}"{(after ? null : Markup.Raw(" selected"))}>Right before</option></select></label><span>somebody first</span>
            <label class="pk"><span class="vh">What they did</span><select data-go data-k="nx-what">{Starts.Select(k => Markup.Of($"<option value=\"{To(after, [k])}\"{(k == way[0] ? Markup.Raw(" selected") : null)}>{Say.Low(Deeds.Words[k])}</option>"))}</select></label></div>
            """);
        // the way so far: press one to go back to it
        var trail = way.Length == 1 ? null : Markup.Of($"<ol class=\"nx-way\" aria-label=\"The way so far\">{way.Select((k, i) => Markup.Of($"<li>{(i < way.Length - 1 ? Markup.Of($"<a class=\"lk\" href=\"{To(after, way[..(i + 1)])}\" data-k=\"nx-w{i}\">{Name(k)}</a>") : Markup.Of($"<b aria-current=\"step\">{Name(k)}</b>"))}</li>"))}</ol>");
        if (n == 0) return Markup.Of($"{picks}{trail}<div class=\"none-here flush\"><h2>Nobody did that.</h2></div>");
        bool ends = rows.Count == 0; double most = ends ? 1 : rows[0].N;
        var list = ends ? null : Markup.Of($"<div class=\"br\">{rows.Select(r => Markup.Of($"<a class=\"br-r\" href=\"{To(after, way.Append(r.Kind))}\" data-k=\"nx-{r.Kind}\" aria-label=\"{Name(r.Kind)}: {Say.People(r.N)}\"><i class=\"bar\" style=\"width:{N(r.N / most * 100)}%\"></i><span class=\"nm\">{Name(r.Kind)}</span><span class=\"pc n\">{Share(r.N, n)}</span><span class=\"q n\">{Say.Num(r.N)}</span></a>"))}</div>");
        int show = int.TryParse(v.Ask.As, out int k) ? k : 0; var people = all.Select(x => x.P).OrderByDescending(p => p.Last).ToList();
        return Markup.Of($"{picks}{trail}{(ends ? null : Markup.Of($"<h2 class=\"nx-h\">What {(n == 1 ? "this person" : $"these {Say.Num(n)} people")} did {(after ? "then" : "before that")}</h2>"))}{list}<h2 class=\"nx-h who\">{(n == 1 ? "The person" : $"The {Say.Num(n)} people")}</h2>{Folk(v, people, more => v.Ask with { As = more.ToString() }, show)}");
    }
}
