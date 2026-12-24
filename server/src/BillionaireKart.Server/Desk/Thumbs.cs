using System.Globalization;

namespace BillionaireKart.Server.Desk;

/// <summary>A picture's row in the library: what it says now, in a few words, and itself, 88 by 34. Both come from the same figures as the large one.</summary>
public static class Thumbs
{
    const int W = 88, H = 34;
    sealed record Small(Markup Say, Markup Pic);

    /// <summary>Remembered as long as the book is, as every page of Explore shows all of them.</summary>
    public static (Markup Say, Markup Pic) Peek(Screen d, Ask ask)
    {
        var a = ExplorePlace.Asked(ask); var key = $"peek:{d.Room.Mid}:{ask with { Id = null, Sort = null }}";
        var s = d.Book.Keep(key, () =>
        {
            // under its own address: a kept picture has its own filters and period
            var v = ask == d.Ask ? d.View : new Screen(d.Book, ask, d.Room, d.Settings, d.Services) { Tabs = d.Tabs }.View.Beside(d.View);
            if (a.Own is { } own) return new Small(own.Says(v), own.Small(v)); if (Sense.Wrong(a) != null) return new(Markup.Empty, Markup.Empty);
            var c = v.Scope.Count(a.M, a.By, a.And); return new(Says(d, a, c), Drawn(d, a, c));
        });
        return (s.Say, s.Pic);
    }

    // ---- in words ----
    /// <summary>As many as fit in about one line: "15 today · 12 yesterday". A number is never beside another one: "37 on 1 day".</summary>
    static Markup Some(Screen d, IEnumerable<(string V, string T, string? Before, Markup? G)> list)
    {
        double most = Math.Floor((d.Room.Mid - 104) / 6.3), n = -3; var s = new List<Markup>();
        foreach (var (v, t, before, g) in list)
        {
            n += v.Length + t.Length + 1 + (before == null ? 0 : before.Length + 1) + (g is { IsEmpty: false } ? 6 : 3); if (s.Count > 0 && n > most) break;
            s.Add(Markup.Of($"{(s.Count > 0 ? " · " : "")}{(before == null ? "" : before + " ")}{g}<b>{v}</b> {t}"));
        }
        return Markup.Join(s);
    }
    static string Worded(string by, Slot i) => by switch { "days" => "on " + Say.Low(i.Label), "place" => "came " + i.Label, "load" => "in " + Say.Low(i.Label), "many" => i.Key == "0" ? "with no races" : "with " + Say.Low(i.Label), "weekday" => "on " + i.Label, "hour" => "around " + i.Label, "week" or "first" => "in the " + Say.Low(i.Label), _ => i.Label };
    static Markup Says(Screen d, Shown a, Counted c)
    {
        var m = c.M; var has = c.Items.Where(i => i.F.N > 0 && i.F.V != null).ToList(); if (has.Count == 0) return Markup.Of($"Nothing here"); string F(Slot i) => Measures.Write(m, i.F); (string, string, string?, Markup?) One(Slot i, string? t = null, string? before = null) => (F(i), t ?? Worded(a.By, i), before, null);
        IEnumerable<Slot> most = has.OrderByDescending(i => i.F.V);
        switch (a.By)
        {
            case "day":
                var last = c.Items[^1]; var prev = c.Items.Count > 1 ? c.Items[^2] : null; var top = most.First(); string On(Slot i) => Dims.DayOf(i.Key) is { } x ? Say.OnDay(x) : i.Label;
                if (!m.Counts && m.Unit != Unit.Minutes || m.Key == "stay") return Some(d, new[] { (Measures.Write(m, c.Total), m.Unit == Unit.Share ? "in all" : "usually", (string?)null, (Markup?)null) }.Concat(prev != null && last.F.N > 0 ? [One(last, On(last))] : []));
                if (last.F.N == 0 && prev?.F.N is null or 0) return Some(d, [One(top, On(top), c.Items.Count(i => i.F.N > 0) > 1 ? "most" : null)]);
                return Some(d, new[] { One(last, On(last)) }.Concat(prev != null ? [One(prev, On(prev))] : []).Concat(top.Key != last.Key && top.Key != prev?.Key ? [One(top, On(top), "most")] : []));
            case "weekday" when a.And == "hour" && m.Counts:
                var (day, cell) = has.SelectMany(i => i.Parts.Select(p => (i, p))).MaxBy(x => x.p.F.V ?? 0); int n = (int)(cell.F.V ?? 0);
                return Markup.Of($"Most on {day.Label} around {c.Parts.First(p => p.Key == cell.Key).Label}, <b>{Say.Num(n)}</b> {(m.Key == "people" ? n == 1 ? "person" : "people" : Say.Low(m.Name))}");
            case "release": return Some(d, has.Take(2).Select(i => One(i, i.Key == d.Book.Live?.Key ? "on the live one" : "on the one of " + i.Label)));
            case "who": return Markup.Of($"{most.First().Label} <b>{F(most.First())}</b>");
            // a flag says the country by itself, which leaves room for more of them
            case "where" when m.Counts: double room = d.Room.Mid - 104; return Markup.Join(most.TakeWhile((i, n) => (room -= 33 + 7.6 * F(i).Length) > 0 && n < 7 || n == 0).Select(i => Markup.Of($"<span class=\"fl\" title=\"{i.Label}\">{Glyphs.Of(d.Book, "where", i.Key)}<span class=\"vh\">{i.Label}</span> <b>{F(i)}</b></span>")));
        }
        if (m.Key is "fps" or "load") return Some(d, (m.Key == "fps" ? has.OrderBy(i => i.F.V) : most).Select((i, n) => One(i, before: n == 0 ? "Slowest" : null)));
        if (!m.Counts && m.Unit != Unit.Minutes) return Some(d, new[] { (Measures.Write(m, c.Total), "in all", (string?)null, (Markup?)null) }.Concat(has.Select(i => One(i))));
        return Some(d, (c.By!.Order != null && a.By != "far" || c.By.Time ? has : most).Select(i => (F(i), Worded(a.By, i), (string?)null, a.By is "city" or "came" or "app" or "place" ? (Markup?)Glyphs.Of(d.Book, a.By, i.Key) : null)));
    }

    // ---- as a picture ----
    static string N(double x) => Math.Round(x, 2).ToString(CultureInfo.InvariantCulture);
    static Markup Box(double x, double y, double w, double h, string fill, double o = 1, double r = 1) => Markup.Of($"<rect x=\"{N(x)}\" y=\"{N(y)}\" width=\"{N(Math.Max(.6, w))}\" height=\"{N(Math.Max(.6, h))}\" rx=\"{N(r)}\" fill=\"{fill}\" opacity=\"{N(o)}\"/>");
    static Markup Svg(IEnumerable<Markup> inner) => Markup.Of($"<svg class=\"th\" viewBox=\"0 0 {W} {H}\" aria-hidden=\"true\">{inner}</svg>");

    /// <summary>The real one, shrunk: columns in their colors, bars, a grid, faces, or tracks.</summary>
    static Markup Drawn(Screen d, Shown a, Counted c)
    {
        var m = c.M; var has = c.Items.Where(i => i.F.V > 0).ToList(); if (has.Count == 0) return Svg([Markup.Raw($"<path d=\"M0 {H - 1}H{W}\" stroke=\"var(--base)\"/>")]); var main = m.Bad ? "var(--bad)" : "var(--accent)"; var how = ExploreSheet.How(a, c, 652);
        var most = has.OrderByDescending(i => i.F.V).ToList();
        if (how != "grid" && a.By == "who") return Markup.Of($"<span class=\"th faces\">{most.Select(i => d.Book.Find(i.Key)).OfType<Person>().Take(4).Select(p => Draw.Face(p, 26, flag: false, dot: false))}</span>");
        if (a.And == null && a.By is "racer" or "track" && m.Counts) return Markup.Of($"<span class=\"th faces pics\">{most.Select(i => Glyphs.Of(d.Book, a.By, i.Key)).Where(g => !g.IsEmpty).Take(a.By == "racer" ? 4 : 3)}</span>");
        if (how == "grid")
        {
            var rows = a.By == "weekday" ? c.Items : [.. c.Items.Where(i => i.F.N > 0).Take(6)]; var cols = c.Parts.Take(24).ToList(); double At(Slot p) => (p.F.V ?? 0) * (m.Unit == Unit.Share ? Math.Min(1, p.F.N / 5.0) : 1); double high = Math.Max(1e-9, rows.SelectMany(i => i.Parts).Select(At).DefaultIfEmpty(0).Max()), w1 = (double)W / Math.Max(1, cols.Count), h1 = (double)H / rows.Count;
            return Svg(rows.SelectMany((i, y) => cols.Select((q, x) => { double v = At(i.Part(q.Key)) / high; return Box(x * w1, y * h1, w1 - (w1 > 6 ? 1.2 : .7), h1 - 1, v > 0 ? main : "var(--base)", v > 0 ? .2 + v * .8 : .35, .8); })));
        }
        bool split = a.And != null && m.Counts; if (split) c = c.Once(); double Sum(Slot i) => Math.Max(i.F.V ?? 0, split ? i.Parts.Sum(p => p.F.V ?? 0) : 0); string Color(Slot p, int n) => Colors.Of(a.And!, p.Key, n);
        if (how != "columns" && a.By != "release" || a.By == "days")
        {
            var its = (m.Key == "fps" ? c.Items.Where(i => i.F.V > 0).OrderBy(i => i.F.V) : c.Items.Where(i => i.F.V > 0).OrderByDescending(i => m.Counts || m.Unit != Unit.Share ? i.F.V : i.F.N)).Take(4).ToList(); double wide = its.Max(Sum); const double H1 = H / 4.0;
            return Svg(its.SelectMany((i, y) => { double x = 0; return split ? i.Parts.Select((p, n) => { double w = (p.F.V ?? 0) / wide * W, at = x; x += w; return w > 0 ? Box(at, y * H1 + 1, w - .6, H1 - 3, Color(p, n)) : Markup.Empty; }).ToList() : [Box(0, y * H1 + 1, (i.F.V ?? 0) / wide * W, H1 - 3, main, .75)]; }));
        }
        {
            var its = a.By == "release" ? [.. c.Items.Take(10).Reverse()] : c.Items.TakeLast(44).ToList(); double high = Math.Max(1e-9, its.Max(Sum)), w = (double)W / Math.Max(8, its.Count), gap = w > 4 ? 1.4 : .5;
            return Svg(its.SelectMany((i, x) => { double y = H - .5; return split ? i.Parts.Select((p, n) => { double h = (p.F.V ?? 0) / high * (H - 1); y -= h; return h > 0 ? Box(x * w, y, w - gap, h, Color(p, n), 1, .4) : Markup.Empty; }).ToList() : i.F.V > 0 ? [Box(x * w, H - .5 - i.F.V.Value / high * (H - 1), w - gap, i.F.V.Value / high * (H - 1), main, .8)] : []; }).Append(Markup.Raw($"<path d=\"M0 {H - .25}H{W}\" stroke=\"var(--base)\" stroke-width=\".5\"/>")));
        }
    }
}
