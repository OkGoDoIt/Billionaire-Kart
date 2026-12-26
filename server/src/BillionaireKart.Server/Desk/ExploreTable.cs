using System.Globalization;
using System.Text;

namespace BillionaireKart.Server.Desk;

/// <summary>The figures of a picture as a table: each value with more than the one figure, in any order, and the same as a file.</summary>
public sealed class ExploreTable
{
    const int First = 20, Days = 14, Step = 500;
    static readonly string[] People = ["people", "fresh", "back", "racers", "races", "minutes"], Races = ["races", "racers", "finished", "early", "won", "again"], Broken = ["problems", "reports", "hurt", "crashed", "visits"], Runs = ["races", "fps", "slow", "load", "crashed", "people"], OfPerson = ["minutes", "visits", "races", "finished", "won"], Handled = ["races", "racers", "finished", "place", "walls", "falls"],
        Given = ["racers", "debut", "stayed", "each", "place", "walls", "falls", "finished", "again", "races", "stay"];   // as many as there is room for, and all of them in the file
    readonly Screen _d; readonly Shown _a; readonly Counted _c; readonly string[] _figures; readonly Dictionary<string, Dictionary<string, Slot>> _at = []; readonly Dictionary<string, Figure> _total = [], _unknown = [];
    readonly List<(string Key, string Label)> _rows; readonly string? _sort; readonly bool _up; readonly int _unknowns;
    /// <summary>What the browser remembers that all of it is open by.</summary>
    public string Name => $"{_a.M}-{_a.By}";
    /// <summary>The picture's own values in the order of the table, so that both show the same thing first.</summary>
    public IReadOnlyList<Slot> Ordered { get; }

    static string[] FiguresOf(Shown a)
    {
        if (a.By == "given" && a.Measure.From == From.Races) return [.. Given.Prepend(a.M).Distinct()];
        if (a.By is "who" or "steering" || a.M is "walls" or "falls") return [.. (a.By == "who" ? OfPerson : Handled).Prepend(a.M).Distinct().Where(m => m == a.M || Sense.Goes(m, a.By)).Take(6)]; var all = a.M is "fps" or "slow" or "load" or "crashed" ? Runs : a.Measure.From switch { From.Races => Races, From.Reports => Broken, _ => People };
        return [.. (all.Contains(a.M) ? all : all.Take(5).Prepend(a.M)).Where(m => m == a.M || Sense.Goes(m, a.By))];
    }

    public ExploreTable(Screen d, Shown a, Counted c)
    {
        (_d, _a, _c, _figures) = (d, a, c, FiguresOf(a)); var scope = d.View.Scope; var groups = new Dictionary<From, Counted> { [c.M.From] = c };
        foreach (var k in _figures)
        {
            var m = Measures.All[k]; if (!groups.TryGetValue(m.From, out var g)) groups[m.From] = g = scope.Count(k, a.By); _at[k] = g.Items.Where(i => i.Rows.Count > 0 || i.F.N > 0).ToDictionary(i => i.Key, i => i with { F = m == g.M ? i.F : m.In(i.Rows, i.There) }); _total[k] = m == g.M ? g.Total : m.In(g.Rows, g.There);
            // what has no value of this has a row of its own, below the others
            var none = g.Rows.Where(r => !scope.Has(a.D, r)).ToList(); _unknown[k] = m.In(none, g.There); if (m.Thing != null ? _unknown[k].N > 0 : none.Count > 0) _unknowns++;
        }
        // a value that the picture's own figure does not have, but another one does
        var labels = new Dictionary<string, string>(); foreach (var i in c.Items.Concat(groups.Values.SelectMany(g => g.Items))) labels.TryAdd(i.Key, i.Label);
        IEnumerable<string> keys = labels.Keys.Where(k => _figures.Any(m => _at[m].TryGetValue(k, out var s) && s.F.N > 0)); var by = d.Ask.Sort?.TrimStart('-'); _up = d.Ask.Sort?[0] == '-'; _sort = by == "name" || by != null && _figures.Contains(by) ? by : null;
        double V(string k) => _at[_sort!].TryGetValue(k, out var s) ? s.F.V ?? -1 : -1; int Place(string k) => _at[_sort!].TryGetValue(k, out var s) ? s.F.N : 0;
        if (a.D.Order != null) { var place = a.D.Order(d.Book).Select((k, i) => (k, i)).ToDictionary(x => x.k, x => x.i); keys = keys.OrderBy(k => place.GetValueOrDefault(k, int.MaxValue)); } else if (a.D.Time) keys = keys.OrderDescending(StringComparer.Ordinal);
        if (_sort == "name") { if (a.D.Order == null && !a.D.Time) keys = keys.OrderBy(k => labels[k], StringComparer.OrdinalIgnoreCase); if (_up) keys = keys.Reverse(); }
        else if (_sort != null) keys = _up ? keys.OrderBy(k => V(k) < 0).ThenBy(V) : keys.OrderByDescending(V).ThenByDescending(Place);
        _rows = [.. keys.Select(k => (k, labels[k]))];
        var own = c.Items.ToDictionary(i => i.Key); var has = _rows.Select(r => r.Key).ToHashSet(); var rest = c.Items.Where(i => !has.Contains(i.Key));
        // a day without anything has no line in the table and still its place in the picture
        Ordered = _sort == null && (a.D.Order != null || a.D.Time) ? a.D.Time && a.D.Upright ? [.. c.Items.Reverse()] : a.D.Time ? [.. c.Items.OrderByDescending(i => i.Key, StringComparer.Ordinal)] : c.Items : [.. _rows.Where(r => own.ContainsKey(r.Key)).Select(r => own[r.Key]), .. rest];
    }

    Figure? At(string m, string key) => _at[m].TryGetValue(key, out var s) ? s.F : null;
    /// <summary>Nothing of what is counted is 0, and nothing of what is measured is left empty.</summary>
    static string Cell(Measure m, Figure? f) => f is { V: not null } x && (x.N > 0 || m.Counts) ? Measures.Write(m, x) : m.Counts ? "0" : "";

    public Markup Drawn()
    {
        int first = _a.D.Time ? Days : First, open = _d.Tabs.GetValueOrDefault("x-all")?.Split('.') is [var name, var n] && name == Name && int.TryParse(n, NumberStyles.None, CultureInfo.InvariantCulture, out int many) ? Math.Clamp(many, first, 5000) : first, next = open == first ? Step : open + Step, all = _rows.Count;
        // as many figures as there is room for beside the names; the one that was asked for is always there
        var seen = _rows.Take(open).ToList(); int lead = _a.By == "track" ? 40 : 30; var words = seen.Select(r => r.Label).ToList(); int none = _unknowns > 0 && all <= open ? Wide.Of(Dims.Missing(_a.By, _c.M), 14) : 0; double names = Math.Clamp(words.Select(r => Wide.Word(r, 14) + lead).DefaultIfEmpty().Max(), _d.Room.Sheet > 480 ? 152 : 122, _d.Room.Sheet * .45);
        double Needs(string m) { var x = Measures.All[m]; bool own = m == _a.M; return 14 + Math.Max(Wide.Fit(x.Name, 2, 13, own) + (_sort == m ? 15 : 0), seen.Select(r => Cell(x, At(m, r.Key))).Append(Measures.Write(x, _total[m])).Max(s => Wide.Figure(s, 14, own))); }
        double room = _d.Room.Sheet - names - Needs(_a.M); var fits = new HashSet<string> { _a.M }; foreach (var m in _figures.Where(m => m != _a.M).Take(5)) { if ((room -= Needs(m)) < 0) break; fits.Add(m); } double whole = Math.Min(words.Select(r => Wide.Of(r, 14) + lead).Append(Wide.Of(_a.D.Name, 13) + 15).Append(none).Max(), names + Math.Max(0, _d.Room.Sheet - names - fits.Sum(Needs)));
        // each column gets what it needs, and what is left over is shared out among the figures
        var figures = _figures.Where(fits.Contains).ToArray(); double over = Math.Max(0, _d.Room.Sheet - whole - figures.Sum(Needs)) / figures.Length; var cols = Markup.Of($"<colgroup><col style=\"width:{(int)whole}px\">{figures.Select(m => Markup.Of($"<col style=\"width:{(int)(Needs(m) + over)}px\">"))}</colgroup>");
        Markup Head(string key, string text, bool own)
        {
            // numbers start with the most, and names with the first
            bool on = _sort == key; var to = !on ? key : _up ? null : "-" + key; bool up = key == "name" ? !_up : _up;
            return Markup.Of($"<th scope=\"col\"{(own ? Markup.Raw(" class=\"mine\"") : null)} aria-sort=\"{(!on ? "none" : up ? "ascending" : "descending")}\"><a href=\"{_d.Ask with { Sort = to }}\" data-k=\"so-{key}\" data-stay>{text}{(on ? Draw.Icon("down", up ? "up" : "") : null)}</a></th>");
        }
        Markup Lead(string k) => _a.By is "who" or "by" ? Draw.Face(_d.Book.Find(k), 22, flag: false, dot: false) : Glyphs.Of(_d.Book, _a.By, k); var id = _d.Ask.Id?.Replace("%2F", "/", StringComparison.OrdinalIgnoreCase);
        Markup Cells(Func<string, Figure?> of) => Markup.Join(figures.Select(m => { var f = of(m); return Markup.Of($"<td class=\"{(m == _a.M ? "mine" : "")}{(f is not { V: > 0 } ? " m" : "")}\">{Cell(Measures.All[m], f)}</td>"); }));
        // what only another figure has is not in the picture, and nothing is behind it
        var shown = _c.Items.Where(i => i.Rows.Count > 0).Select(i => i.Key).ToHashSet(); var file = _d.Ask with { Id = null }; var href = file + (file.ToString().Contains('?') ? "&" : "?") + "part=csv";
        return Markup.Of($"""
            <section class="x-t" aria-label="Figures"><table class="tb big">{cols}<thead><tr>{Head("name", _a.D.Name, false)}{figures.Select(m => Head(m, Measures.All[m].Name, m == _a.M))}</tr></thead>
            <tbody>{seen.Select(r => Markup.Of($"<tr data-on=\"{(id == r.Key ? "true" : "false")}\"><td>{(shown.Contains(r.Key) ? Markup.Of($"<a href=\"{_d.Ask with { Id = id == r.Key ? null : r.Key }}\" data-k=\"tr-{r.Key}\">{Lead(r.Key)}<span>{Draw.Broken(r.Label)}</span></a>") : Markup.Of($"<span class=\"gn\">{Lead(r.Key)}<span>{Draw.Broken(r.Label)}</span></span>"))}</td>{Cells(m => At(m, r.Key))}</tr>"))}{(_unknowns > 0 && all <= open ? Markup.Of($"<tr class=\"m\"><td>{Dims.Missing(_a.By, _c.M)}</td>{Cells(m => _unknown[m])}</tr>") : null)}</tbody>
            {(all + _unknowns == 1 ? null : Markup.Of($"<tfoot><tr><td>All</td>{figures.Select(m => Markup.Of($"<td>{Measures.Write(Measures.All[m], _total[m]) switch { "–" => "", var x => x }}</td>"))}</tr></tfoot>"))}</table>
            <div class="x-foot">{(all > open ? Markup.Of($"<button type=\"button\" class=\"br-more\" data-tab=\"x-all:{Name}.{next}\" data-k=\"x-all\">{(all <= next ? $"All {Say.Num(all)}" : $"Show {Say.Num(next)} of {Say.Num(all)}")}</button>") : null)}<a class="quiet" href="{href}" download data-k="csv">Download as CSV</a></div></section>
            """);
    }

    // ---- as a file ----
    /// <summary>All of the table, in its order, with plain numbers, and the parts of a split beside them. Null where there is no table.</summary>
    public static (string Name, byte[] Bytes)? File(Screen d)
    {
        if (d.Ask.Place != Place.Explore) return null; var a = ExplorePlace.Asked(d.Ask); if (a.Own != null || Sense.Wrong(a) != null) return null;
        // the parts are those of the picture: one for each in a bar, and every field by itself in a grid
        var c = d.View.Scope.Count(a.M, a.By, a.And); var t = new ExploreTable(d, a, c); var name = new string([.. a.Title.ToLowerInvariant().Select(ch => char.IsAsciiLetterOrDigit(ch) ? ch : '-')]); while (name.Contains("--")) name = name.Replace("--", "-");
        // the mark at the beginning tells Excel that names have letters of all kinds
        return ($"{name.Trim('-')}.csv", [.. Encoding.UTF8.Preamble, .. Encoding.UTF8.GetBytes(t.Csv(ExploreSheet.How(a, c, d.Room.Sheet) != "grid"))]);
    }
    string Csv(bool once)
    {
        const int all = 6000; var c = once ? _c.Once(all) : _c; var none = _c.And == null || _unknowns == 0 ? null : _c with { Items = [], Rows = [.. _c.Rows.Where(r => !_d.View.Scope.Has(_a.D, r))] }; var rest = once ? none?.Once(all).Parts : none?.Parts.Select(p => new Slot(p.Key, p.Label, _c.M.Of([.. p.Rows.Where(r => !_d.View.Scope.Has(_a.D, r))]), [])).ToList();
        var s = new StringBuilder(); void Line(IEnumerable<string> cells) => s.AppendJoin(',', cells.Select(Quote)).Append("\r\n"); var own = c.Items.ToDictionary(i => i.Key); var parts = c.And == null ? [] : c.Parts;
        Line([_a.D.Name, .. _figures.SelectMany(m => Heads(Measures.All[m])), .. parts.SelectMany(p => Heads(_c.M).Select(h => $"{h}: {PartName(p)}"))]);
        foreach (var r in _rows) Line([_a.D.Time ? r.Key : r.Label, .. _figures.SelectMany(m => Plain(Measures.All[m], At(m, r.Key))), .. parts.SelectMany(p => Plain(_c.M, own.TryGetValue(r.Key, out var i) ? i.Part(p.Key).F : null))]);
        if (_unknowns > 0) Line([Dims.Missing(_a.By, _c.M), .. _figures.SelectMany(m => Plain(Measures.All[m], _unknown[m])), .. parts.SelectMany(p => Plain(_c.M, rest?.FirstOrDefault(x => x.Key == p.Key)?.F))]);
        Line(["All", .. _figures.SelectMany(m => Plain(Measures.All[m], _total[m])), .. parts.SelectMany(p => Plain(_c.M, p.F))]); return s.ToString();
    }
    string PartName(Slot p) => _a.E is { Time: true } ? p.Key : p.Label;
    static string[] Heads(Measure m) => m.Unit switch { Unit.Share => [m.Name, $"{m.Name}, of"], Unit.Minutes => [m.Name + " (minutes)"], Unit.Seconds or Unit.Clock => [m.Name + " (seconds)"], _ => [m.Name] };
    static string[] Plain(Measure m, Figure? f)
    {
        static string N(double v) => Math.Round(v, 2).ToString(CultureInfo.InvariantCulture); if (m.Unit == Unit.Share) return f is { N: > 0 } x ? [N(x.Hit ?? 0), N(x.N)] : ["0", "0"];
        return [f is { V: double v } y && (y.N > 0 || m.Counts) ? N(v) : m.Counts ? "0" : ""];
    }
    /// <summary>What begins like a formula gets an apostrophe before it, so that a spreadsheet shows a name and never works one out.</summary>
    static string Quote(string v)
    {
        if (v.Length > 0 && v.TrimStart() is var t && (v[0] is '\t' or '\r' or '\n' || t.Length > 0 && t[0] is '=' or '+' or '-' or '@' or '＝' or '＋' or '－' or '＠')) v = "'" + v;
        return v.AsSpan().IndexOfAny(",\"\r\n;") >= 0 ? $"\"{v.Replace("\"", "\"\"")}\"" : v;
    }
}
