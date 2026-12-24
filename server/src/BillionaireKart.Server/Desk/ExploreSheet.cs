using BillionaireKart.Server.Data;

namespace BillionaireKart.Server.Desk;

/// <summary>The right side of Explore: what is shown, said in one sentence that can be changed, what it is narrowed to, the picture, what is behind a pressed value,
/// and the figures in a table.</summary>
public static class ExploreSheet
{
    static readonly (string Name, string[] Keys)[] Figures =
    [
        ("People", ["people", "fresh", "back", "visits", "minutes", "stay", "found"]), ("Races", ["races", "meets", "racers", "finished", "early", "won", "again", "place", "time"]), ("How it runs", ["fps", "slow", "load", "crashed", "problems", "reports", "hurt"]),
    ];
    static readonly string[] Groups = ["When", "Who", "Device", "Race", "Problem"];

    public static Markup Of(Screen d)
    {
        var a = ExplorePlace.Asked(d.Ask); var v = d.View; if (a.Own is { } own) return Around(d, a, null, own.Large(v));
        if (Sense.Wrong(a) is { } wrong) return Around(d, a, null, Nothing(wrong, []));
        // a filter that a figure knows nothing of leaves nothing, and says so
        if (d.Ask.F.Where(f => !Sense.Known(a.M, f.Key)).Select(f => f.Key).FirstOrDefault() is { } deaf && !Dims.Want(d.Ask[deaf]!).Not) return Around(d, a, null, Nothing($"{a.Measure.Name} cannot be narrowed by {ExplorePlace.Low(Dims.All[deaf])}.", [("Drop the filter", d.Ask.With(deaf, null))]));
        var c = v.Scope.Count(a.M, a.By, a.And); if (c.Rows.Count == 0) return Around(d, a, null, Nothing(d.Ask.F.Count > 0 ? "Nothing like that." : "Nothing here.", WaysOut(d)));
        if (c.Total.N == 0) return Around(d, a, null, Nothing($"{a.Measure.Name}: not on record for any of these.", WaysOut(d))); if (!c.Items.Any(i => i.F.N > 0)) return Around(d, a, null, Nothing($"{a.D.Name}: not on record for any of these.", WaysOut(d)));

        var table = new ExploreTable(d, a, c); var how = How(a, c, d.Room.Sheet); var id = d.Ask.Id is { } i ? i.Replace("%2F", "/", StringComparison.OrdinalIgnoreCase) : null; var (mine, part) = Pressed(c, id);
        // a split that nobody has a value for is no split
        var missing = a.And != null && c.Parts.Count == 0 ? Markup.Of($"<p class=\"m s x-cut\">{a.E!.Name}: not on record for any of these.</p>") : null; if (missing != null) c = c with { And = null };
        var chosen = mine != null ? Behind.Chosen(d, a, mine, part, part == null && c.And != null && how != "grid" ? c.Once() : null) : id != null ? Markup.Of($"<section class=\"bh\" data-view><header><h2>This is not here any more.</h2><a class=\"ib\" href=\"{d.Ask with { Id = null }}\" data-close aria-label=\"Close\">{Draw.Icon("close")}</a></header></section>") : null;
        return Around(d, a, Switch(d, a, c, how), Markup.Of($"<div class=\"x-pic\">{Picture(d, a, c, how, table, mine, id)}{missing}</div>{chosen}{table.Drawn()}{(chosen == null ? Behind.All(d, a, c) : null)}"));
    }
    /// <summary>The pressed value: "US", or "US~phone" for one field of a grid.</summary>
    static (Slot?, Slot?) Pressed(Counted c, string? id)
    {
        if (id == null) return (null, null); if (c.Items.FirstOrDefault(i => i.Key == id) is { } whole) return (whole, null);
        foreach (var i in c.Items) if (id.StartsWith(i.Key + "~", StringComparison.Ordinal) && i.Parts.FirstOrDefault(p => p.Key == id[(i.Key.Length + 1)..]) is { } p) return (i, p with { Label = c.Parts.First(x => x.Key == p.Key).Label });
        return (null, null);
    }

    // ---- around the picture ----
    static Markup Around(Screen d, Shown a, Markup? how, Markup inner)
    {
        var kept = ExplorePlace.KeptAs(d); var title = kept?.Name ?? a.Title + (d.Ask.F.Count == 0 ? "" : ", " + string.Join(", ", d.Ask.F.Select(f => Dims.WantWord(d.Book, Dims.All[f.Key], f.Value))));
        return Markup.Of($"""
            <div class="board x">{Head(d, a, kept, title)}{(a.Own != null ? null : Pickers(d, a))}
            <div class="chips x">{Shell.FilterButton(d)}{Shell.Chips(d)}{how}{Shell.SpanButton(d, counts: false)}</div>{inner}</div>
            """);
    }
    static Markup Head(Screen d, Shown a, KeptPicture? kept, string title)
    {
        Markup Name(string act, Dictionary<string, string> with, string button) => Markup.Of($"<div id=\"keep-as\" class=\"keep-as\" hidden>{Acts.Form(d, act, with, Markup.Of($"<input class=\"field\" name=\"name\" value=\"{title}\" maxlength=\"160\" aria-label=\"Name\" autocomplete=\"off\" required><button class=\"btn go\">{button}</button><button type=\"button\" class=\"btn\" data-hide=\"keep-as\">Cancel</button>"))}</div>");
        if (kept == null) return Markup.Of($"<header class=\"x-h\"><h1>{a.Title}</h1><span class=\"x-do\"><button type=\"button\" class=\"quiet\" data-show=\"keep-as\" data-gone data-k=\"keep\">{Draw.Icon("plus")}Keep</button></span></header>{Name("keep-picture", new() { ["address"] = ExplorePlace.Address(d.Ask) }, "Keep")}");
        var id = new Dictionary<string, string> { ["id"] = kept.Id.ToString(System.Globalization.CultureInfo.InvariantCulture) };
        return Markup.Of($"<header class=\"x-h\"><h1>{kept.Name}</h1><span class=\"x-do\"><button type=\"button\" class=\"quiet\" data-show=\"keep-as\" data-gone data-k=\"keep\">{Draw.Icon("pencil")}Rename</button>{Acts.Button(d, "drop-picture", "Remove", id, "quiet")}</span></header>{Name("rename-picture", id, "Rename")}");
    }

    static Markup Pickers(Screen d, Shown a)
    {
        Markup Pick(string what, string name, Markup options) => Markup.Of($"<label class=\"pk\"><span class=\"vh\">{name}</span><select data-go data-k=\"x-{what}\">{options}</select></label>");
        static Markup Opt(Ask to, string text, bool on) => Markup.Of($"<option value=\"{to}\"{(on ? Markup.Raw(" selected") : null)}>{text}</option>");
        // what does not go together is not offered, and what was chosen and does not fit the new choice gives way to what does
        string? Keep(string m, string by, string? and) => and != null && Sense.Goes(m, and) && Sense.Splits(by, and) ? and : null;
        Ask With(string m, string by, string? and) => ExplorePlace.To(d.Ask, m, by, Keep(m, by, and), Keep(m, by, and) == null && a.And != null ? null : d.Ask.As);
        Markup Things(Func<Dim, bool> ok, Func<string, Ask> to, string? on) => Markup.Join(Groups.Select(g => { var own = Dims.List.Where(x => x.Group == g && (x.Key == on || ok(x))).ToList(); return own.Count == 0 ? Markup.Empty : Markup.Of($"<optgroup label=\"{g}\">{own.Select(x => Opt(to(x.Key), x.Name, x.Key == on))}</optgroup>"); }));
        var figures = Markup.Join(Figures.Select(g => Markup.Of($"<optgroup label=\"{g.Name}\">{g.Keys.Select(k => { var by = Sense.Goes(k, a.By) ? a.By : Sense.First(k); return Opt(With(k, by, a.And), Measures.All[k].Name, k == a.M); })}</optgroup>")));
        return Markup.Of($"<div class=\"ask\"><span class=\"by2\"><span>Show</span>{Pick("m", "Figure", figures)}</span><span class=\"by2\"><span>by</span>{Pick("by", "Arranged by", Things(x => Sense.Goes(a.M, x.Key), k => With(a.M, k, a.And), a.By))}</span><span class=\"by2\"><span>split by</span>{Pick("and", "Split by", Opt(With(a.M, a.By, null), "nothing", a.And == null) + Things(x => Sense.Goes(a.M, x.Key) && Sense.Splits(a.By, x.Key), k => With(a.M, a.By, k), a.And))}</span></div>");
    }

    // ---- which kind of picture ----
    static bool InOrder(Dim d) => d.Time || d.Upright || d.Key is "days" or "many";
    static bool Upright(Counted c, double width) => InOrder(c.By!) || c.Items.Count(i => i.F.N > 0) is > 0 and var n && c.Items.Where(i => i.F.N > 0).Max(i => i.Label.Length) * 6.6 + 10 < width / n;
    static bool Stacks(Counted c) => c.M.Counts;
    /// <summary>Columns, rows, or a grid: the one that was asked for where it can be drawn, and else the one that fits.</summary>
    public static string How(Shown a, Counted c, double width)
    {
        // of 24 hours no bar can show the parts
        if (c.And != null && c.Parts.Count > 0 && (a.As == "grid" || !Stacks(c) || a.And == "hour")) return "grid";
        return a.As == "rows" ? "rows" : (a.As == "columns" || InOrder(c.By!)) && Upright(c, width) ? "columns" : "rows";
    }
    static Markup? Switch(Screen d, Shown a, Counted c, string how)
    {
        bool split = c.And != null && c.Parts.Count > 0; var can = new List<(string, string)>(); if (!split || Stacks(c) && a.And != "hour") { if (Upright(c, d.Room.Sheet)) can.Add(("columns", "Columns")); can.Add(("rows", "Rows")); } if (split) can.Add(("grid", "Grid")); if (can.Count < 2) return null;
        // without a choice the picture is what fits best, so the address says only what is different
        var free = How(a with { As = a.Ready?.As }, c, d.Room.Sheet);
        return Markup.Of($"<span class=\"seg2\" role=\"group\" aria-label=\"Kind of picture\">{can.Select(x => Markup.Of($"<a href=\"{d.Ask with { As = x.Item1 == free ? null : x.Item1 }}\" data-k=\"as-{x.Item1}\" data-stay aria-current=\"{(x.Item1 == how ? "true" : "false")}\">{x.Item2}</a>"))}</span>");
    }

    static Markup Picture(Screen d, Shown a, Counted c, string how, ExploreTable table, Slot? mine, string? id)
    {
        var press = new Press(k => d.Ask with { Id = mine?.Key == k ? null : k }, mine?.Key); double width = d.Room.Sheet; Func<Slot, Markup>? lead = a.By is "who" or "by" ? i => Draw.Face(d.Book.Find(i.Key), 22, flag: false, dot: false) : null;
        if (how == "columns")
        {
            var note = Markup.Empty; int fit = Math.Max(30, (int)(width / 3));
            if (c.Items.Count > fit) { note = Markup.Of($"<p class=\"m s x-cut\">The last {Say.Num(fit)} of {Say.Num(c.Items.Count)} days. <a class=\"lk\" href=\"{ExplorePlace.To(d.Ask, a.M, "week", a.And is { } e && Sense.Splits("week", e) ? e : null, d.Ask.As)}\">All of them by week</a></p>"); c = c with { Items = [.. c.Items.TakeLast(fit)] }; }
            double each = width / c.Items.Count;
            Func<Slot, string>? label = a.By switch { "spot" => i => i.Key is "0" or "4" or "8" ? $"Lap {int.Parse(i.Key, System.Globalization.CultureInfo.InvariantCulture) / 4 + 1}" : "", "weekday" when each < 76 => i => i.Label[..3], "days" or "many" => i => i.Key.EndsWith('-') ? i.Key[..^1] + " or more" : i.Key == "0" ? "None" : i.Key.Replace("-", " to "), "load" when each < 76 => i => i.Label.Replace("Under", "<").Replace("Over", ">").Replace(" to ", "–"), "day" or "week" or "hour" or "first" or "began" => null, _ => i => i.Label };
            return Charts.Columns(c, width, press, height: 220, label: label) + note;
        }
        // rows stand in the order of the table, and those without anything are left out
        var rows = table.Ordered.Where(i => i.F.N > 0 || a.D.Whole || a.D.Time).ToList(); int most = Math.Max(a.D.Order != null || a.D.Time ? 24 : 12, d.Tabs.GetValueOrDefault("x-more") == table.Name ? 100 : 0); if (rows.Count <= most + 3) most = rows.Count; var all = c with { Items = rows };
        var more = rows.Count <= most ? null : most < 100 ? Markup.Of($"<button type=\"button\" class=\"br-more\" data-tab=\"x-more:{table.Name}\" data-k=\"x-more\">{(rows.Count <= 100 ? "All" : "Show 100 of")} {Say.Num(rows.Count)}</button>") : Markup.Of($"<p class=\"m s x-cut\">The first 100 of {Say.Num(rows.Count)}. The table has the others.</p>");
        if (how == "grid")
        {
            // hours fit side by side, as they have short names; the others as far as there is room for their words and figures, beside the names and, where the part is not narrow, what each row comes to
            var shown = rows.Take(most).ToList(); bool sums = width > 480; int Most(IEnumerable<Slot> of, int least) => of.Where(p => p.F.N > 0).Select(p => Wide.Of(Measures.Write(c.M, p.F), 13)).Append(least).Max(); static int Word(string s, double size) => s.Split(' ').Max(w => Wide.Of(w, size));
            int least = sums ? 122 : 98; double names = Math.Max(least, shown.Select(i => Word(i.Label, 14)).DefaultIfEmpty().Max() + 40), all1 = sums ? Math.Max(34, shown.Select(i => Wide.Of(Measures.Write(c.M, i.F), 14, true)).DefaultIfEmpty().Max()) + 14 : 0;
            var ranked = c.And!.Time ? c.Parts.Reverse() : a.And == "release" ? c.Parts : c.Parts.OrderByDescending(p => p.Rows.Count); double room = width - Math.Min(names, width * .45) - all1 - 4; int n = 0;
            double Need(Slot p) => 2 + Math.Max(Most(shown.Select(i => i.Part(p.Key)), 28) + 8, Wide.Fit(p.Label, 2, 13) + 14);
            var fits = a.And is "hour" or "weekday" ? c.Parts.Select(p => p.Key).ToHashSet() : ranked.TakeWhile(p => (room -= Need(p)) >= 0 & n < 12 || n < 2).TakeWhile(_ => ++n > 0).Select(p => p.Key).ToHashSet(); var cols = c.Parts.Where(p => fits.Contains(p.Key)).ToList();
            // what is left over goes to the names until each has a line of its own, and then to the fields, which are alike where that is enough for the widest
            int gaps = sums ? 6 : 4; bool week = a.And == "weekday", brief = false, bare = false; int[]? wide = null;
            if (week)
            {
                // the seven days always stand side by side: with short names where the whole ones do not fit, and without figures where those do not
                double first = Math.Min(Math.Max(names, sums ? 136 : 98), width - all1 - gaps - 7 * 33), each = (width - all1 - gaps - first) / 7 - 2; brief = each < 78; bare = !shown.SelectMany(i => i.Parts).All(p => p.F.N == 0 || Fits(Measures.Write(c.M, p.F), each));
                wide = [(int)first, .. cols.Select(_ => (int)each), .. sums ? new[] { (int)all1 } : []];
            }
            else if (a.And != "hour")
            {
                double most1 = width * .45, whole = Math.Clamp(shown.Select(i => Wide.Of(i.Label, 14) + 42).DefaultIfEmpty().Max(), Math.Min(names, most1), Math.Max(names, width * .4)), needs = cols.Select(Need).DefaultIfEmpty().Max(), left = width - all1 - gaps - cols.Sum(Need), first = Math.Clamp(left, Math.Min(names, most1), whole), more1 = (left - first) / Math.Max(1, cols.Count), same = (width - all1 - gaps - first) / Math.Max(1, cols.Count);
                wide = [(int)first, .. cols.Select(p => (int)(same >= needs ? same : Need(p) + more1) - 2), .. sums ? new[] { (int)all1 } : []];
            }
            var cut = cols.Count < c.Parts.Count ? Markup.Of($"<p class=\"m s x-cut\">{a.E!.Name}: the {(c.And!.Time || a.And == "release" ? "last" : "top")} {Say.Num(cols.Count)} of {Say.Num(c.Parts.Count)} are shown.</p>") : null;
            return Markup.Of($"{Charts.Grid(d.Book, all with { Parts = cols, Items = shown }, (x, y) => d.Ask with { Id = id == $"{x}~{y}" ? null : $"{x}~{y}" }, most, 24, id, lead, width < 520 ? 6 : 3, brief, bare, sums, wide)}{more}{cut}");
        }
        return c.And != null ? Markup.Of($"{Stacked(d, a, (all with { Items = [.. rows.Take(most)] }).Once(), press, lead)}{more}") : Charts.Rows(d.Book, all, press, most, more, lead);
    }

    /// <summary>Whether a figure has room in a field of a grid: in one line, or in two as hours and minutes.</summary>
    static bool Fits(string s, double width) => s.Replace(" h ", " h|").Split('|') is var parts && (Wide.Of(s, 13) + 5 <= width || parts.Length > 1 && parts.Max(p => Wide.Of(p, 13)) + 5 <= width);

    /// <summary>Named things split by another: one bar for each, in parts, on one scale.</summary>
    static Markup Stacked(Screen d, Shown a, Counted c, Press press, Func<Slot, Markup>? lead)
    {
        double max = Math.Max(1, c.Items.Max(i => i.Parts.Sum(p => p.F.V ?? 0))); var parts = c.Parts;
        // the names have a line of their own where that leaves enough for the bars, and no word is ever broken
        int lead1 = a.By == "track" ? 40 : 30; double names = Math.Clamp(c.Items.Max(i => Wide.Of(i.Label, 14)) + lead1, 0, Math.Max(d.Room.Sheet * .32, Math.Min(d.Room.Sheet * .5, c.Items.Max(i => i.Label.Split(' ').Max(w => Wide.Of(w, 14))) + lead1)));
        return Markup.Of($"<div class=\"stk\" style=\"--n:{(int)Math.Max(names, 72)}px\">{c.Items.Select(it => Markup.Of($"<a class=\"stk-r\" href=\"{press.To(it.Key)}\" data-k=\"sb-{it.Key}\" data-on=\"{(press.Chosen == it.Key ? "true" : "false")}\" {Draw.Tip([it.Label, .. parts.Where(p => it.Part(p.Key).F.V > 0).Select(p => $"{p.Label}: {Say.Num(it.Part(p.Key).F.V ?? 0)}")])} aria-label=\"{Charts.Labeled(it.Label, parts.Where(p => it.Part(p.Key).F.V > 0).Select(p => $"{p.Label}: {Say.Num(it.Part(p.Key).F.V ?? 0)}"), Measures.Write(c.M, it.F))}\"><span class=\"nm\">{lead?.Invoke(it) ?? Glyphs.Of(d.Book, a.By, it.Key)}<span>{it.Label}</span></span><span class=\"bar2\">{parts.Select((p, i) => it.Part(p.Key).F.V is > 0 and var x ? Markup.Of($"<i style=\"width:{x / max * 100}%;background:{Colors.Of(a.And!, p.Key, i)}\"></i>") : Markup.Empty)}</span><span class=\"q n\">{Measures.Write(c.M, it.F)}</span></a>"))}</div>{Charts.Legend(parts, a.And!)}");
    }

    // ---- when there is nothing ----
    static Markup Nothing(string head, IEnumerable<(string Text, Ask To)> ways) => Markup.Of($"<div class=\"none-here x-none\"><h2>{head}</h2>{(ways.ToList() is { Count: > 0 } w ? Markup.Of($"<p>{Markup.Join(w.Select((x, i) => Markup.Of($"{(i > 0 ? " · " : "")}<a class=\"lk\" href=\"{x.To}\">{x.Text}</a>")))}</p>") : null)}</div>");
    static IEnumerable<(string, Ask)> WaysOut(Screen d)
    {
        if (d.Ask.F.Count > 0) yield return (d.Ask.F.Count == 1 ? "Drop the filter" : "Drop the filters", d.Ask with { F = [], Id = null });
        if (!d.View.Span.IsAll) yield return ("Everything since " + Say.Date(d.Book.Begins), d.Ask with { In = null, Id = null });
    }
}
