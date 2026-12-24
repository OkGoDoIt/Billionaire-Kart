using System.Globalization;

namespace BillionaireKart.Server.Desk;

/// <summary>What a press in a picture does: narrow to the value, or let go of it when it was the one.</summary>
public sealed record Press(Func<string, Ask?> To, string? Chosen = null)
{
    /// <summary>There is something to see also where this figure is nothing.</summary>
    public bool Always { get; init; }
    /// <summary>Nothing leads to an empty list. What is chosen can be let go of.</summary>
    public Ask? At(string key, bool any) => any || Always || Chosen == key ? To(key) : null;
    /// <summary>Narrows the open list by this, and shows its figures again.</summary>
    public static Press Filter(Screen d, string dim) => new(v => d.Ask.Toggle(dim, v), d.Ask[dim]);
}

/// <summary>The pictures every page shares. Things in time stand in columns, things with a name lie in rows, and two things crossed make a grid. Everything in
/// them can be pressed, and everything they show in a note beside the pointer is in their label too. They fit the part of the page they are in.</summary>
public static class Charts
{
    static string N(double x) => Math.Round(x, 2).ToString(CultureInfo.InvariantCulture);
    static (double Top, double Step) Axis(Measure m, double max)
    {
        if (m.Unit == Unit.Share) return (Math.Max(.1, Math.Min(1, Math.Ceiling(max * 10 - .001) / 10)), max > .5 ? .5 : max > .2 ? .2 : .1);
        if (max <= 4) return (m.Counts ? 4 : Math.Max(max, .5), m.Counts ? 2 : Math.Max(max, .5) / 2);
        double raw = max / 3, p = Math.Pow(10, Math.Floor(Math.Log10(raw))), step = new[] { 1, 2, 2.5, 5, 10 }.Select(x => x * p).First(x => x >= raw - 1e-9 && (x < 1 || x == Math.Floor(x)));
        return (Math.Ceiling(max / step - 1e-9) * step, step);
    }
    static string Tick(Measure m, double v) => m.Unit switch { Unit.Share => $"{Math.Round(v * 100)}%", Unit.Minutes => v >= 120 ? $"{Say.Num(Math.Round(v / 60))} h" : $"{Math.Round(v)} min", Unit.Seconds => N(v) + " s", Unit.Clock => Say.Lap(v), _ => v == Math.Floor(v) ? Say.Num(v) : N(v) };

    /// <summary>Things in time, or with an order of their own, as columns. Few enough people or races are drawn one by one, as dots.</summary>
    /// <param name="width">How wide the part is that they stand in, in pixels.</param>
    public static Markup Columns(Counted counted, double width, Press press, int height = 168, bool dots = true, bool key = true, Func<Slot, string>? label = null)
    {
        var m = counted.M; bool split = counted.And != null && counted.Parts.Count > 0 && m.Counts; var c = split ? counted.Once() : counted; var items = c.Items; var parts = split ? c.Parts : []; string by = c.By?.Key ?? "", and = c.And?.Key ?? "";
        int n = items.Count; if (n == 0) return Markup.Raw("<p class=\"br-none\">Nothing here</p>");
        // the figures stand on their columns where the longest has room, and else there is a scale at the side
        double wide = width / n, max = items.Max(i => Math.Max(i.F.V ?? 0, split ? i.Parts.Sum(p => p.F.V ?? 0) : 0)); int across = Math.Clamp((int)((wide - 10) / 10), 1, 6), most = height / 10;
        bool asDots = dots && m.Counts && wide >= 20 && n <= 24 && max <= across * most && max <= 60, written = asDots || height > 100 && n <= 16 && items.Max(i => i.F.V > 0 ? Wide.Of(Measures.Write(m, i.F), 13, true) : 0) + 4 <= wide, scale = !written && height >= 100;
        var bad = m.Bad ? "var(--bad)" : "var(--accent)"; var (top, step) = Axis(m, max); if (written && max > 0) top = max; if (scale) wide = (width - 44) / n;
        double H(double v) => v > 0 ? Math.Max(2, v / top * height) : 0;
        string Name(Slot i) => label?.Invoke(i) ?? (by is "week" or "first" ? Dims.DayOf(i.Key) is { } w ? Say.Date(w) : i.Label : by == "day" && i.Label == "Yesterday" && wide < 68 && Dims.DayOf(i.Key) is { } d ? Say.Date(d) : i.Label);
        var names = Labels([.. items.Select(Name)], wide, width, asDots || height < 100, by == "hour" ? [1, 3, 6, 12] : [1, 2, 3, 4, 7, 14, 28], items.ToList().FindIndex(i => i.Key == press.Chosen));
        var color = parts.Select((p, i) => (p.Key, C: Colors.Of(and, p.Key, i))).ToDictionary(x => x.Key, x => x.C); var hollow = and == "back";

        Markup Col(Slot it, int i)
        {
            Markup stack; double v = it.F.V ?? 0; var said = Measures.Write(m, it.F); var figure = written && v > 0 && !asDots ? Markup.Of($"<b class=\"ch-q n\">{said}</b>") : null;
            if (asDots) stack = Markup.Of($"<span class=\"cdots\" style=\"--across:{across}\">{(split ? parts.SelectMany(p => Enumerable.Repeat(Markup.Of($"<i style=\"--c:{color[p.Key]}\"{(hollow && p.Key == "new" ? Markup.Raw(" class=\"o\"") : null)}></i>"), (int)(it.Part(p.Key).F.V ?? 0))) : Enumerable.Repeat(Markup.Of($"<i style=\"--c:{bad}\"></i>"), (int)v))}</span>");
            else if (split) stack = Markup.Of($"<span class=\"cbar\">{figure}{parts.Reverse().Select(p => it.Part(p.Key).F.V is > 0 and var x ? Markup.Of($"<i style=\"height:{N(H(x))}px;background:{color[p.Key]}\"></i>") : Markup.Empty)}</span>");
            else stack = Markup.Of($"<span class=\"cbar\">{figure}{(v > 0 ? Markup.Of($"<i class=\"{(!m.Counts && m.Unit != Unit.Minutes && it.F.N < 5 ? "few" : "")}\" style=\"height:{N(H(v))}px;background:{bad}\"></i>") : null)}</span>");
            var to = press.At(it.Key, it.F.N > 0); bool cases = !m.Counts && m.Unit != Unit.Minutes && it.F.N > 0;
            string[] of = cases ? [$"{Say.Num(it.F.N)} {m.Cases(it.F.N)}"] : split ? [.. it.Parts.Where(p => p.F.V > 0).Select(p => $"{parts.FirstOrDefault(q => q.Key == p.Key)?.Label}: {Say.Num(p.F.V!.Value)}")] : [];
            var attrs = Markup.Of($"class=\"ch-c\" data-k=\"ch-{by}-{it.Key}\" data-c=\"{it.Key}\" data-on=\"{(press.Chosen == it.Key ? "true" : "false")}\" data-dim=\"{(press.Chosen != null && press.Chosen != it.Key ? "true" : "false")}\" {Draw.Tip([it.Label, $"{m.Name}: {said}", .. of])} aria-label=\"{Labeled(it.Label, of, said)}\"");
            var (name, move) = names[i]; var inner = Markup.Of($"<span class=\"ch-q n\">{(asDots && v > 0 ? Markup.Of($"{said}") : Markup.Raw("&nbsp;"))}</span>{stack}<span class=\"ch-l\"{(move != 0 ? Markup.Of($" style=\"transform:translateX({N(move)}px)\"") : null)}>{name}</span>");
            return Link(to, attrs, inner);
        }
        var rules = !scale ? [] : Enumerable.Range(1, Math.Max(0, (int)Math.Round(top / step))).Select(i => i * step).Where(v => v <= top + 1e-9).Select(v => Markup.Of($"<i style=\"bottom:{N(v / top * height)}px\"><b>{Tick(m, v)}</b></i>"));
        return Markup.Of($"<div class=\"ch {(asDots ? "dotty" : "")} {(n > 40 ? "thin" : "")} {(height < 100 ? "mini" : "")}\" style=\"--h:{(asDots ? N(Math.Ceiling(max / across) * 10 + 6) : height.ToString(CultureInfo.InvariantCulture))}px\"><div class=\"ch-g\" aria-hidden=\"true\">{rules}</div><div class=\"ch-r\" role=\"group\" aria-label=\"{m.Name} by {c.By?.Name.ToLowerInvariant()}\">{items.Select(Col)}</div></div>{(split && key ? Legend(parts, and, asDots) : null)}");
    }

    /// <summary>The names below columns that do not touch each other: all of them, or every so many. The chosen one always has its own, and those it would touch give way.
    /// One that would stick out at a side moves in by as much.</summary>
    static (string Name, double Move)[] Labels(string[] names, double wide, double width, bool left, int[] steps, int chosen)
    {
        double gap = names.Length > 16 ? 28 : 8; double[] w = [.. names.Select(s => s.Length == 0 ? 0 : (double)Wide.Of(s, 13, false))];
        double From(int i) => Math.Max(0, Math.Min(width - w[i], left ? i * wide + 4 : (i + .5) * wide - w[i] / 2)); bool Apart(int a, int b, double by) => From(a) + w[a] + by <= From(b);
        List<int> At(int e) => [.. Enumerable.Range(0, names.Length).Where(i => i % e == 0 && w[i] > 0)]; var on = steps.Select(At).FirstOrDefault(l => l.Zip(l.Skip(1)).All(x => Apart(x.First, x.Second, gap))) ?? At(steps[^1]);
        if (chosen >= 0 && w[chosen] > 0) on = [.. on.Where(i => i < chosen ? Apart(i, chosen, 8) : i > chosen && Apart(chosen, i, 8)), chosen];
        return [.. names.Select((s, i) => on.Contains(i) ? (s, Math.Round(From(i) - (left ? i * wide + 4 : (i + .5) * wide - w[i] / 2))) : ("", 0))];
    }

    /// <summary>What a screen reader says of a value: "Dec 19, Finished 80, Gave up 15: 103". The figure is always the last.</summary>
    internal static string Labeled(string name, IEnumerable<string> of, string said) => $"{string.Join(", ", of.Select(x => x.Replace(": ", " ")).Prepend(name))}: {said}";

    /// <summary>A part of a picture: a link where it leads to something.</summary>
    internal static Markup Link(Ask? to, Markup attrs, Markup inner) => to != null ? Markup.Of($"<a {attrs} href=\"{to}\">{inner}</a>") : Markup.Of($"<span role=\"img\" {attrs}>{inner}</span>");

    public static Markup Legend(IReadOnlyList<Slot> parts, string dim, bool hollow = false) => Markup.Of($"<div class=\"key\">{parts.Select((p, i) => Markup.Of($"<span><i class=\"d {(hollow && dim == "back" && p.Key == "new" ? "o" : "")}\" style=\"--c:{Colors.Of(dim, p.Key, i)}\"></i>{p.Label}</span>"))}</div>");

    /// <summary>Named things. The bar lies under the words, so a long name always has room.</summary>
    /// <param name="more">Stands below when there are more than <paramref name="most"/>.</param>
    public static Markup Rows(DeskBook book, Counted c, Press press, int most = 6, Markup? more = null, Func<Slot, Markup>? lead = null)
    {
        var m = c.M; var by = c.By?.Key ?? ""; var on = c.By != null && press.Chosen is { } ch ? Dims.Want(c.By, ch).Any.ToHashSet() : []; var items = c.Items; double max = items.Count > 0 ? items.Max(i => i.F.V ?? 0) : 0; if (max <= 0) max = 1;
        // how a race ended is of each start in it, and its share stands among the figures; a second one, of the races, would say something else by the same word
        int all = m.Counts && !(m.From == From.Races && by is ("end" or "place")) ? c.Total.N : 0;
        return Markup.Of($"<div class=\"br {(m.Bad ? "badly" : "")}\">{items.Take(most).Select(it =>
        {
            var said = Measures.Write(m, it.F); // what the figure is taken from, unless it says so itself, as "3 of 7" does
            var pc = m.Counts ? Say.Share(it.F.N, all) : m.Unit == Unit.Minutes || it.F.N == 0 || m.Unit == Unit.Share && it.F.N < Say.EnoughForShare ? "" : $"{Say.Num(it.F.N)} {m.Cases(it.F.N)}"; bool few = !m.Counts && m.Unit != Unit.Minutes && it.F.N < 5; var to = press.At(it.Key, it.F.N > 0);
            var inner = Markup.Of($"{(it.F.V > 0 ? Markup.Of($"<i class=\"bar{(few ? " few" : "")}\" style=\"width:{N(it.F.V.Value / max * 100)}%\"></i>") : null)}{(lead != null ? lead(it) : Glyphs.Of(book, by, it.Key))}<span class=\"nm\">{it.Label}</span><span class=\"pc n\">{pc}</span><span class=\"q n\">{said}</span>");
            return to != null ? Markup.Of($"<a class=\"br-r\" href=\"{to}\" data-k=\"br-{by}-{it.Key}\" data-on=\"{(on.Contains(it.Key) ? "true" : "false")}\" aria-label=\"{Labeled(it.Label, !m.Counts && pc.Length > 0 ? [pc] : [], said)}\">{inner}</a>") : Markup.Of($"<div class=\"br-r\">{inner}</div>");
        })}{(items.Count == 0 ? Markup.Raw("<p class=\"br-none\">Nothing here</p>") : null)}{(items.Count > most ? more : null)}</div>");
    }

    /// <summary>Two things crossed. The shade is the figure, and the figure is written in it.</summary>
    /// <param name="brief">The headings are cut to three letters, as Mon for Monday.</param>
    /// <param name="all">What each row comes to stands at its end.</param>
    /// <param name="wide">How wide the names, each field, and what a row comes to are. Without it the browser finds out.</param>
    /// <param name="bare">No figures are written in it, as there is no room for them.</param>
    public static Markup Grid(DeskBook book, Counted c, Func<string, string, Ask?> to, int most = 24, int across = 12, string? chosen = null, Func<Slot, Markup>? lead = null, int every = 3, bool brief = false, bool bare = false, bool all = true, IReadOnlyList<int>? wide = null)
    {
        var m = c.M; var by = c.By!.Key; var and = c.And!.Key; var cols = c.Parts.Take(across).ToList(); bool share = m.Unit == Unit.Share, tight = cols.Count > 12;
        // a share of one or two cases is no strong color
        double Weight(Slot p) => (p.F.V ?? 0) * (share ? Math.Min(1, p.F.N / 5.0) : 1); double top = c.Items.SelectMany(i => i.Parts).Select(Weight).DefaultIfEmpty(0).Max(); if (top <= 0) top = 1;
        string Head(Slot p) => brief ? p.Label[..3] : tight && int.TryParse(p.Key, out int h) ? h % every != 0 ? "" : p.Label : p.Label;
        return Markup.Of($"<div class=\"gr-w\"><table class=\"gr{(brief ? " brief" : "")}{(tight ? " tight" : wide != null ? " set" : "")}\">{(wide == null ? null : Markup.Of($"<colgroup>{wide.Select(w => Markup.Of($"<col style=\"width:{w}px\">"))}</colgroup>"))}<thead><tr><th></th>{cols.Select(p => Markup.Of($"<th scope=\"col\"{(brief ? Markup.Of($" aria-label=\"{p.Label}\"") : null)}>{Head(p)}</th>"))}{(all ? Markup.Raw("<th scope=\"col\" class=\"all\">All</th>") : null)}</tr></thead><tbody>{c.Items.Take(most).Select(it => Markup.Of($"<tr><th scope=\"row\"><span class=\"gn\">{(lead != null ? lead(it) : Glyphs.Of(book, by, it.Key))}<span>{it.Label}</span></span></th>{cols.Select(col =>
        {
            var p = it.Part(col.Key); if (p.F.N == 0) return Markup.Raw("<td><span></span></td>"); double a = Weight(p) / top; var said = Measures.Write(m, p.F);
            return Markup.Of($"<td><a href=\"{to(it.Key, col.Key)}\" data-k=\"gr-{it.Key}~{col.Key}\" style=\"--a:{N(.1 + a * .9)}\"{(chosen == $"{it.Key}~{col.Key}" ? Markup.Raw(" data-on=\"true\"") : null)} class=\"{(m.Bad ? "badly" : "")}\" {Draw.Tip($"{it.Label}, {col.Label}", $"{m.Name}: {said}")} aria-label=\"{it.Label}, {col.Label}: {said}\">{(tight || bare ? "" : said.Replace(" min", "\u00a0min").Replace(" h", "\u00a0h"))}</a></td>");
        })}{(all ? Markup.Of($"<td class=\"all n\">{Measures.Write(m, it.F)}</td>") : null)}</tr>"))}</tbody></table></div>");
    }

    /// <summary>Three laps of four quarters each: where races ended early.</summary>
    public static Markup Laps(Counted spots, Press press)
    {
        double max = Math.Max(1, spots.Items.Max(i => i.F.V ?? 0)); bool asDots = max <= 18;
        return Markup.Of($"<div class=\"where\">{spots.Items.Select(t =>
        {
            int n = (int)(t.F.V ?? 0); var stack = asDots ? Markup.Of($"<span class=\"stack\">{Enumerable.Repeat(Draw.Ending("lost"), n)}</span>") : Markup.Of($"<span class=\"stack tall\">{(n > 0 ? Markup.Of($"<i style=\"height:{N(Math.Max(2, n / max * 56))}px;--c:var(--bad)\" class=\"hatch\"></i>") : null)}</span>");
            var attrs = Markup.Of($"class=\"col\" data-k=\"s-{t.Key}\" data-on=\"{(press.Chosen == t.Key ? "true" : "false")}\" data-dim=\"{(press.Chosen != null && press.Chosen != t.Key ? "true" : "false")}\" {Draw.Tip(t.Label, Say.Races(n))} aria-label=\"{t.Label}: {Say.Races(n)}\"");
            return Link(press.At(t.Key, n > 0), attrs, Markup.Of($"<span class=\"q n {(n == 0 ? "zero" : "")}\">{(n > 0 ? Markup.Of($"{Say.Num(n)}") : Markup.Raw("&nbsp;"))}</span>{stack}"));
        })}</div><div class=\"where-laps\"><span>Lap 1</span><span>Lap 2</span><span>Lap 3</span></div>");
    }

    /// <param name="Solid">How many of them came back. Null where they are of one kind.</param>
    public sealed record Pair(string Key, string Label, string Title, int All, int? Solid);
    /// <summary>Small columns in the middle: some solid (they came back), the others open (they are new). As dots while there is room for them.</summary>
    public static Markup SmallColumns(IReadOnlyList<Pair> parts, double width, Press press, string dataKey = "c")
    {
        int max = Math.Max(1, parts.Max(p => p.All)), across = Math.Max(1, (int)((width / parts.Count - 10) / 9)); bool asDots = AsDots(parts, width); const int H = 60;
        return Markup.Of($"<div class=\"cols one\" role=\"group\">{parts.Select((t, i) =>
        {
            bool on = press.Chosen == t.Key; int solid = t.Solid ?? t.All; var stack = asDots ? Markup.Of($"<span class=\"stack\">{Enumerable.Repeat(Draw.Mark(), solid)}{Enumerable.Repeat(Draw.Mark("o"), t.All - solid)}</span>")
                : Markup.Of($"<span class=\"stack tall\">{(t.All > 0 ? Markup.Of($"<i style=\"height:{N((t.All - solid) / (double)max * H)}px;background:var(--soft)\"></i><i style=\"height:{N(solid / (double)max * H)}px;background:var(--accent)\"></i>") : null)}</span>");
            bool quiet = parts.Count > 9 && max > 99 && i > 0 && i < parts.Count - 1 && t.All != max;
            return Link(press.At(t.Key, t.All > 0), Markup.Of($"class=\"col\" data-k=\"{dataKey}-{t.Key}\" data-on=\"{(on ? "true" : "false")}\" data-dim=\"{(press.Chosen != null && !on ? "true" : "false")}\" {Draw.Tip(t.Title, Say.People(t.All), t.All > 0 && t.Solid != null ? $"{Say.Num(solid)} came back, {Say.Num(t.All - solid)} new" : null)} aria-label=\"{t.Title}: {Say.People(t.All)}{(t.Solid == null ? "" : $", {Say.Num(solid)} came back")}\""), Markup.Of($"<span class=\"up\"><span class=\"q n {(t.All > 0 ? "" : "zero")}\">{(quiet ? Markup.Raw("&nbsp;") : Markup.Of($"{Say.Num(t.All)}"))}</span>{stack}</span><span class=\"lb\">{t.Label}</span>"));
        })}</div>");
    }
    static bool AsDots(IReadOnlyList<Pair> parts, double width) => width / parts.Count >= 19 && parts.Max(p => p.All) <= Math.Max(1, (int)((width / parts.Count - 10) / 9)) * 9;
    public static Markup SmallKey(IReadOnlyList<Pair> parts, double width, string solid, string open) => AsDots(parts, width) ? Draw.Key(solid, open) : Markup.Of($"<div class=\"key\"><span><i class=\"d\"></i>{solid}</span><span><i class=\"d\" style=\"--c:var(--soft)\"></i>{open}</span></div>");
}
