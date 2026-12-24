using static BillionaireKart.Server.Desk.Pictures;

namespace BillionaireKart.Server.Desk;

/// <summary>
/// The road: everybody who was here is a line, and it turns off where they stopped. Above it leave those who came back on another day, below it
/// those who have not. Few of them are drawn one by one, with a face at the end. Many become bands, as thick as they are many.
/// How far somebody got, and whether they came back, is meant until now and not only for the period, so every number here is the length of the list that it opens.
/// </summary>
public static class Road
{
    static readonly string[] Names = ["Found it", "Opened the game", "Started a race", "Finished one", "Raced again"], Said = ["Only saw the website", "Opened the game", "Started a race", "Finished one race", "Raced again"];
    static readonly int[] Up = [0, 1, 2, 3, 4];
    /// <summary>More than these are bands.</summary>
    const int MostLines = 130;

    /// <summary>Who stopped at each step: those who have not come back, and those who have.</summary>
    sealed class Way
    {
        public readonly List<Person>[][] Cell = [[[], [], [], [], []], [[], [], [], [], []]];
        /// <summary>How many went at least so far, by side.</summary>
        public readonly int[][] On = [new int[6], new int[6]];
        public int At(int step) => On[0][step] + On[1][step];
        public int Total => At(0);
        /// <summary>Came back, or played on one day only. Somebody who only saw the website did neither.</summary>
        public int Side(int back) => back == 1 ? On[1][0] : On[0][1];
    }
    static Way Of(View v) => v.Book.Keep("road:" + KeyOf(v), () =>
    {
        // who only looked at the website this time did not play, as the list of people says too
        var w = new Way(); var all = v.Scope.Rows(From.Everything).Cast<Visit>().GroupBy(r => r.P!).Select(g => (P: g.Key, Far: g.Any(x => x.Opened) ? Dims.Far(g.Key.Visits) : 0)).OrderByDescending(x => x.P.Races.Count).ThenByDescending(x => x.P.Last);
        foreach (var (p, far) in all) w.Cell[far > 0 && p.Days.Count > 1 ? 1 : 0][far].Add(p);
        foreach (int b in (int[])[0, 1]) for (int k = 4; k >= 0; k--) w.On[b][k] = w.On[b][k + 1] + w.Cell[b][k].Count;
        return w;
    });

    public static Markup Says(View v) { var w = Of(v); return w.Total == 0 ? Markup.Of($"{Nothing}") : Some(v, (w.At(0), "found it"), (w.At(1), "opened"), (w.At(2), "raced"), (w.At(4), "again")); }
    public static Markup Small(View v) { var w = Of(v); return Narrowing([.. Up.Select(w.At)]); }
    public static Markup Large(View v)
    {
        var w = Of(v); int width = v.Room.Sheet; if (w.Total == 0) return None(v, "Nobody like that.", "Nobody has found the game yet.");
        var (height, inner) = (w.Total <= MostLines ? Lines(v, w, width) : null) ?? Bands(v, w, width);
        return Markup.Of($"<div class=\"rd {(width < 600 ? "slim" : "")} {(width < 340 ? "tiny" : "")}\" role=\"group\" aria-label=\"How far everybody got\" style=\"height:{height}px\" data-module=\"/admin/road.js\">{inner}</div>");
    }

    // ---- small tools ----
    internal static Markup Rule(double x, double y1, double y2) => Markup.Of($"<path class=\"rule\" d=\"M{N(Crisp(x))} {N(y1)}V{N(y2)}\"/>");
    /// <summary>The middle of a line, so that both its edges fall on whole pixels of the screen.</summary>
    internal static double Crisp(double v, double width = 1) => width == 2 ? Math.Round(v) : width == 1 ? Math.Floor(v) + .5 : (Math.Floor(v * 2) + .5) / 2;
    internal static Markup At(double x, double y, double? w = null) => Markup.Of($"left:{N(x)}px;top:{N(y)}px{(w is double z ? Markup.Of($";width:{N(z)}px") : null)}");
    static string Reach(int k) => string.Join(' ', Up.Take(k + 1).Select(s => "r" + s));
    static int Starts(int width) => width < 900 ? 0 : 132;
    static readonly string[] Sides = ["Not back yet", "Came back"];
    static string State(int k, int back) => back == 1 ? "came back" : k == 0 ? "did not open the game" : "not back yet";

    /// <summary>Everybody who went at least so far.</summary>
    static Ask Least(View v, int k) => People(v, ("far", k < 2 ? null : string.Join('|', Dims.Steps[k..])));
    /// <summary>On which days: more than one, or only one.</summary>
    static string Days(int back) => back == 1 ? Dims.CameBack : "1";

    /// <summary>What both drawings share: the five steps, and who came back at the start of the road.</summary>
    static (int, Markup) Frame(View v, Way w, int width, int[] at, int x0, int y0, double mid, double low, double up, double bottom, Markup lines, Markup more)
    {
        int height = (int)Math.Ceiling(bottom), total = w.Total; Markup? Share(int n, int of, double room) => of > MostLines && room > 90 && Say.Share(n, of) is { Length: > 0 } s ? Markup.Of($"<small>{s}</small>") : null;
        var heads = Up.Select(k => Markup.Of($"<a class=\"rd-h\" href=\"{Least(v, k)}\" data-k=\"rd-{Dims.Steps[k]}\" data-l=\"r{k}\" style=\"{At(at[k] + 1, y0, at[k + 1] - at[k] - 1)}\" aria-label=\"{Names[k]}: {Say.People(w.At(k))}{(k < 4 ? $". {Say.Num(w.At(k) - w.At(k + 1))} went no further." : "")}\"><span>{Names[k]}</span><b class=\"n\">{Say.Num(w.At(k))}{(k > 0 ? Share(w.At(k), total, at[k + 1] - at[k]) : null)}</b></a>"));
        double yUp = mid - up / 2, yLow = mid + low / 2, near = (x0 > 0 ? 66 : 0) - (yLow - yUp); if (near > 0) { yUp -= near / 2; yLow += near / 2; }
        var sides = new[] { 1, 0 }.Select(b => Markup.Of($"<a class=\"rd-s {(b == 1 ? "back" : "")}\" href=\"{People(v, ("days", Days(b)))}\" data-k=\"rd-side{b}\" data-l=\"b{b}\"{(x0 > 0 ? Markup.Of($" style=\"{At(0, b == 1 ? yUp : yLow, x0 - 10)}\"") : null)} aria-label=\"{Sides[b]}: {Say.People(w.Side(b))}\"><span>{Sides[b]}</span><b class=\"n\">{Say.Num(w.Side(b))}{Share(w.Side(b), w.At(1), x0 > 0 || width > 440 ? 200 : 0)}</b></a>"));
        return (height, Markup.Of($"<svg width=\"{width}\" height=\"{height}\" aria-hidden=\"true\"><g>{lines}</g>{Up.Select(k => Rule(at[k], y0, height))}</svg>{(x0 > 0 ? Markup.Join(sides) : Markup.Of($"<div class=\"rd-key\">{sides}</div>"))}{heads}{more}"));
    }
    /// <summary>How wide each step must be for its own heading, in one line or in two.</summary>
    static int[] HeadWide(Way w, int lines, int width) => [.. Up.Select(k => Math.Max(Wide.Fit(Names[k], lines, width < 340 ? 12 : 14, true), Wide.Of(Say.Num(w.At(k)), width < 340 ? 14 : width < 600 ? 16 : 20, true)) + (width < 340 ? 6 : width < 600 ? 13 : 19))];

    // ---- one line for each person ----
    sealed record Column(List<Person> Part, int NameWidth, double Width);
    /// <summary>Those who stopped at one step on one side, as columns of faces. Lines: 0 is a face alone, 1 has the name in one line, 2 in two.</summary>
    sealed record Group(int Lines, List<Column> Columns, double Width) { public int Deep => Columns.Count > 0 ? Columns[0].Part.Count : 0; }
    sealed record Plan(Group[][] Has, double[] Wide, int[] RowHeight, double[] Tall, double Spare, int HeadLines, double Score);

    /// <summary>The faces stand in columns, and every line finds its own without crossing another. Null when they do not fit.</summary>
    static (int, Markup)? Lines(View v, Way w, int width)
    {
        int x0 = Starts(width), room = width - x0, total = w.Total, face = width < 900 ? 24 : 26, inset = width < 600 ? 7 : 11; double thick = total <= 14 ? 2 : total <= 44 ? 1.5 : 1, pitch = total <= 14 ? 6 : total <= 44 ? 3 : 2;
        // names are worth most where people got farthest, and more when they are a name and not a place and a device; the order is also who gets one first
        var order = new (int K, int B, double V)[] { (4, 1, 5), (4, 0, 4), (3, 1, 4), (3, 0, 3), (2, 1, 2), (2, 0, 2), (1, 1, 1.2), (1, 0, .6), (0, 0, .3) }.Where(o => w.Cell[o.B][o.K].Count > 0).Select(o => (o.K, o.B, V: o.V * w.Cell[o.B][o.K].Sum(p => p.NameIs == NameKind.Label ? 1 : 1.6))).ToList();
        var known = new Dictionary<(int, int, int, int), Group>();
        Group Make(int k, int b, int deep, int lines)
        {
            var set = w.Cell[b][k]; int m = set.Count, c = (int)Math.Ceiling(m / (double)deep); if (known.TryGetValue((k, b, c, lines), out var g)) return g;
            var cols = new List<Column>(); int i = 0;
            for (int n = 0; n < c; n++) { var part = set.GetRange(i, m / c + (n < m % c ? 1 : 0)); i += part.Count; int name = lines > 0 ? part.Max(p => Wide.Fit(Draw.Name(p), lines, 14)) : 0; cols.Add(new(part, name, part.Count * pitch + face + (lines > 0 ? 22 + name : 9))); }
            return known[(k, b, c, lines)] = new(lines, cols, m == 0 ? 0 : inset + cols.Sum(x => x.Width));
        }
        int Top(int b) => Math.Max(1, w.Cell[b].Max(c => c.Count)); Plan? best = null;
        // every height of the two sides is tried: as many names as fit, on as little height as it takes
        foreach (int lines in (int[])[1, 2])
        {
            var least = HeadWide(w, lines, width); if (least.Sum() > room) continue;
            for (int up = Math.Min(3, Top(1)); up <= Math.Min(20, Top(1)); up++) for (int low = Math.Min(3, Top(0)); low <= Math.Min(20, Top(0)); low++)
            {
                int[] deep = [low, up]; Group[][] has = [[.. Up.Select(k => Make(k, 0, low, 0))], [.. Up.Select(k => Make(k, 1, up, 0))]];
                double[] wide = [.. Up.Select(k => Math.Max(least[k], Math.Max(has[0][k].Width, has[1][k].Width)))]; double spare = room - wide.Sum(), worth = lines == 1 ? 8 : 0; if (spare < 0) continue;
                foreach (var (k, b, value) in order) foreach (int n in (int[])[1, 2]) { var g = Make(k, b, deep[b], n); double more = Math.Max(0, g.Width - wide[k]); if (more <= spare) { has[b][k] = g; wide[k] += more; spare -= more; worth += value; break; } }
                int[] row = [.. has.Select(side => side.Any(g => g.Lines == 2) ? 34 : face + 4)]; double[] tall = [.. has.Select((side, b) => side.Max(g => g.Deep) * (double)row[b])];
                double h = tall.Sum(), score = worth - h * .1 - Math.Max(0, h - 720) * .08; if (best == null || score > best.Score) best = new(has, wide, row, tall, spare, lines, score);
            }
        }
        if (best == null) return null;
        int y0 = x0 > 0 ? 0 : 36; const int gap = 18; var at = new int[6]; double sum = at[0] = x0; for (int k = 0; k < 5; k++) { sum += best.Wide[k] + best.Spare / 5; at[k + 1] = (int)Math.Round(sum); }
        double mid = y0 + (best.HeadLines == 2 ? 74 : 58) + (best.Tall[1] > 0 ? best.Tall[1] + gap : 8) + w.On[1][0] * pitch, bottom = mid + w.On[0][0] * pitch + (best.Tall[0] > 0 ? gap + best.Tall[0] : 0) + 8;
        var paths = new List<Markup>(); var faces = new List<Markup>(); int id = 0;
        foreach (int b in (int[])[1, 0]) foreach (int k in Up)
        {
            var g = best.Has[b][k]; if (g.Columns.Count == 0) continue;
            int h = best.RowHeight[b], d = b == 1 ? -1 : 1; double from = w.On[b][0] * pitch + gap, more = Math.Min(g.Lines > 0 ? 40 : 7, (at[k + 1] - at[k] - g.Width) / g.Columns.Count), left = at[k] + inset + 1; double Y(double x) => mid + d * x;
            var put = new List<(Person P, double Left, int Of, int Row, int Name, int Id)>();
            foreach (var c in g.Columns) { for (int i = 0; i < c.Part.Count; i++) put.Add((c.Part[i], left, c.Part.Count, b == 1 ? c.Part.Count - 1 - i : i, (int)Math.Ceiling(c.NameWidth + more), id++)); left += c.Width + more; }
            var spot = new Dictionary<int, (double X, double Y)>(); int nth = 0;
            // the innermost line goes to the last column, and in a column to the row nearest the road, so the corners lie inside each other
            foreach (var q in put.OrderByDescending(q => q.Left).ThenBy(q => q.Row))
            {
                int turn = q.Of - 1 - q.Row; double y = Crisp(Y((w.On[b][k + 1] + nth++ + .5) * pitch), thick), x = Crisp(q.Left + turn * pitch + thick / 2, thick), cy = Crisp(Y(from + (q.Row + .5) * h), thick), r = 6 + turn * pitch, fx = Math.Round(q.Left + (q.Of - 1) * pitch + 7); spot[q.Id] = (fx, Math.Round(cy));
                paths.Add(Markup.Of($"<path class=\"{(b == 1 ? "back" : "new")}\" stroke-width=\"{N(thick)}\" data-g=\"p{q.Id} b{b} {Reach(k)}\" d=\"M{x0} {N(y)}H{N(x - r)}A{N(r)} {N(r)} 0 0 {1 - b} {N(x)} {N(y + d * r)}V{N(cy - d * 5)}A5 5 0 0 {b} {N(x + 5)} {N(cy)}H{N(fx + 2)}\"/>"));
            }
            var state = $"{Said[k]}{(k == 0 && b == 0 ? "" : ", " + State(k, b))}";
            faces.Add(Markup.Of($"<ul aria-label=\"{state}\">{put.Select((q, j) =>
            {
                var name = Draw.Name(q.P); var (fx, cy) = spot[q.Id];
                return Markup.Of($"<li><a href=\"{v.Screen.To(q.P)}\" class=\"rd-p\" data-k=\"rd-{q.P.Key}\" data-l=\"p{q.Id}\" data-in=\"{k}{b}\" tabindex=\"{(j > 0 ? -1 : 0)}\" style=\"{At(fx, cy - face / 2.0)}\" aria-label=\"{name}. {state}.\"{(g.Lines > 0 ? null : Markup.Of($" {Draw.Tip(name, state)}"))}>{Draw.Face(q.P, face, flag: false)}{(g.Lines > 0 ? Markup.Of($"<span class=\"nm\" style=\"width:{q.Name}px\">{Broken(q.P, name, q.Name)}</span>") : null)}</a></li>");
            })}</ul>"));
        }
        return Frame(v, w, width, at, x0, y0, mid, w.On[0][0] * pitch, w.On[1][0] * pitch, bottom, Markup.Join(paths), Markup.Join(faces));
    }
    /// <summary>A place and a device in two lines break after the comma when both parts fit: "Melbourne," and "Pixel 10".</summary>
    static Markup Broken(Person p, string name, int width)
    {
        int i = p.NameIs == NameKind.Label ? name.IndexOf(", ", StringComparison.Ordinal) + 1 : 0;
        return i > 0 && Wide.Of(name, 14) > width && Math.Max(Wide.Of(name[..i], 14), Wide.Of(name[(i + 1)..], 14)) <= width ? Markup.Of($"{name[..i]}<br>{name[(i + 1)..]}") : Markup.Of($"{name}");
    }

    // ---- many: a band for each place where people stop, and every person a fine dot at its end ----
    static (int, Markup) Bands(View v, Way w, int width)
    {
        int x0 = Starts(width), room = width - x0, total = w.Total, y0 = x0 > 0 ? 0 : 36; bool tight = width < 600; int inset = tight ? 7 : 11, deep = tight ? 74 : 56; const int gap = 30;
        static string Short(int k, int b) => b == 1 ? "came back" : k == 0 ? "only looked" : "not back yet"; string Words(int k, int b) => $"{Say.Num(w.Cell[b][k].Count)} {Short(k, b)}"; int Text(int k, int b) => Wide.Of(Words(k, b), 13);
        int[] least = HeadWide(w, tight ? 2 : 1, width), wordy = [.. least.Select((x, k) => Math.Max(x, new[] { 0, 1 }.Max(b => w.Cell[b][k].Count > 0 ? Text(k, b) + inset + 12 : 0)))]; bool brief = wordy.Sum() > room; var low = brief ? least : wordy;
        int most = w.Cell.SelectMany(c => c).Max(c => c.Count), dot = tight ? most > 260 ? 3 : 6 : most > 900 ? 4 : most > 260 ? 5 : 7;
        double[] want = [.. Up.Select(k => Math.Sqrt(Math.Max(w.Cell[0][k].Count, w.Cell[1][k].Count)))]; double spare = Math.Max(0, room - low.Sum()), all = want.Sum(), x = x0; var at = new int[6]; at[0] = x0; for (int k = 0; k < 5; k++) { x += low[k] + spare * want[k] / all; at[k + 1] = (int)Math.Round(x); }
        double pitch = 118.0 / total; double Thick(int m) => Math.Max(1, m * pitch);
        (int M, int Across, int Tall)? Pile(int b, int k) { int m = w.Cell[b][k].Count, across = Math.Max(1, Math.Min((at[k + 1] - at[k] - inset - 9) / dot, Math.Max(8, (int)Math.Ceiling(m / 5.0)))); return m == 0 ? null : (m, across, (int)Math.Ceiling(m / (double)across) * dot); }
        var piles = new[] { 0, 1 }.Select(b => Up.Select(k => Pile(b, k)).ToArray()).ToArray();
        // from the middle outward: who gets farthest is innermost; a hair of paper keeps the bands apart
        var off = new[] { new double[5], new double[5] }; double[] side = new double[2];
        foreach (int b in (int[])[0, 1]) { double y = .5; for (int k = 4; k >= 0; k--) if (w.Cell[b][k].Count is > 0 and var m) { off[b][k] = y + Thick(m) / 2; y += Thick(m) + 1; } side[b] = Math.Max(0, y - 1); }
        double Tallest(int b) => piles[b].Max(p => p is { } q ? q.Tall + 24.0 : 0);
        double top = y0 + deep + (Tallest(1) > 0 ? Tallest(1) + gap : 8), mid = Math.Round(top + side[1]), bottom = mid + side[0] + (Tallest(0) > 0 ? gap + Tallest(0) : 0) + 8;
        var lines = new List<Markup>(); var links = new List<Markup>();
        foreach (int b in (int[])[1, 0]) foreach (int k in Up)
        {
            if (piles[b][k] is not { } p) continue;
            double t = Thick(p.M), r = 8 + t / 2, xc = at[k] + inset + 1 + t / 2 + (t < 3 ? 1 : 0), from = side[b] + gap, left = at[k] + inset + 1; int d = b == 1 ? -1 : 1; double Y(double z) => mid + d * z; double y = Y(off[b][k]); var cls = b == 1 ? "back" : "new"; var g = $"{Reach(k)} b{b} c{k}{b}";
            lines.Add(Markup.Of($"<path class=\"band {cls}\" stroke-width=\"{N(t)}\" data-g=\"{g}\" d=\"M{x0} {N(y)}H{N(xc - r)}A{N(r)} {N(r)} 0 0 {1 - b} {N(xc)} {N(y + d * r)}V{N(Y(from - 7))}\"/>"));
            // a row of dots is one dashed line with round ends
            lines.Add(Markup.Of($"<path class=\"spots {cls}\" stroke-width=\"{N(dot * .68)}\" stroke-dasharray=\"0 {dot}\" data-g=\"{g}\" d=\"{Enumerable.Range(0, (p.M + p.Across - 1) / p.Across).Select(i => Markup.Of($"M{N(left + dot / 2.0)} {N(Y(from + (i + .5) * dot))}h{N((Math.Min(p.Across, p.M - i * p.Across) - 1) * dot + .1)}"))}\"/>"));
            links.Add(Markup.Of($"<a class=\"rd-c {(b == 1 ? "back" : "")}\" href=\"{(k == 0 && b == 0 ? People(v, ("far", Dims.FoundIt)) : People(v, ("far", Dims.Steps[k]), ("days", Days(b))))}\" data-k=\"rd-c{k}{b}\" data-l=\"c{k}{b}\" style=\"{At(left - 4, b == 1 ? Y(from + p.Tall) - 22 : Y(from) - 2, Math.Max(p.Across * dot, brief ? 0 : Text(k, b)) + 8)};height:{p.Tall + 24}px\" aria-label=\"{Said[k]}, {State(k, b)}: {Say.People(p.M)}\"><span><b class=\"n\">{Say.Num(p.M)}</b>{(brief ? "" : " " + Short(k, b))}</span></a>"));
        }
        return Frame(v, w, width, at, x0, y0, mid, side[0], side[1], bottom, Markup.Join(lines), Markup.Join(links));
    }
}
