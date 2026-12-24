using static BillionaireKart.Server.Desk.Pictures;

namespace BillionaireKart.Server.Desk;

/// <summary>Where races end. Every track is three laps from left to right, and every race is a line on it, which turns off where it ended early. A track with many
/// races is one band that gets thinner, and below it hangs how many ended in each part.</summary>
public static class RaceEnds
{
    /// <summary>The ways in which a race stops before its finish, in the order in which they lie below each other, each in one color.</summary>
    static readonly (string End, string Color)[] Ways = [("quit", "var(--ink)"), ("crashed", "var(--bad)"), ("closed", "var(--edge)"), ("restarted", "var(--again)")];
    static readonly string[] Heads = ["Start", "Lap 2", "Lap 3", "Finish"];
    static readonly Dictionary<string, string> Shape = new() { ["quit"] = "M-3.6-3.6l7.2 7.2M3.6-3.6l-7.2 7.2", ["crashed"] = "M-3.6-3.6l7.2 7.2M3.6-3.6l-7.2 7.2", ["closed"] = "M-3.6-3.6l7.2 7.2M3.6-3.6l-7.2 7.2", ["restarted"] = "M3.95.75A4 4 0 1 1 1.95-3.5", ["going"] = "M-3.5 0a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0" };

    sealed record Track(string Id, string Name, List<RaceRun> All)
    {
        /// <summary>A line is a start. An online race has one for each person in it.</summary>
        public int N => All.Count;
        public int Going { get; } = All.Count(r => r.End == "going");
        public int Done { get; } = All.Count(r => r.Finished);
        public int Won { get; } = All.Count(r => r.Place == 1);
        public int Early { get; } = All.Count(r => r.Early);
        public int Over { get; } = All.Count(r => r.End == "restarted");
        public List<RaceRun> Stops { get; } = [.. All.Where(r => !r.Finished).OrderBy(r => r.Progress)];
    }
    static IReadOnlyList<RaceRun> Of(View v) => [.. v.Scope.Rows(From.Races).Cast<RaceRun>()];
    /// <summary>How many were still driving at the start, after one lap, after two, and at the finish.</summary>
    static int[] Still(IReadOnlyList<RaceRun> all) => [all.Count, all.Count(r => r.Finished || r.Progress >= 1 / 3.0), all.Count(r => r.Finished || r.Progress >= 2 / 3.0), all.Count(r => r.Finished)];

    public static Markup Says(View v)
    {
        var all = Of(v); if (all.Count == 0) return Markup.Of($"{Nothing}"); int over = all.Count(r => r.End == "restarted");
        return Some(v, [(all.Count(r => r.Finished), "finished"), (all.Count(r => r.Early), "ended early"), .. over > 0 ? new[] { (over, "started over") } : []]);
    }
    public static Markup Small(View v) => Narrowing(Still(Of(v)));

    public static Markup Large(View v)
    {
        var all = Of(v); if (all.Count == 0) return None(v, "No races like that.", "Nobody has raced yet.");
        var tracks = all.GroupBy(r => r.Track ?? "").Select(g => new Track(g.Key, g.Key == "" ? "Unknown track" : Draw.Track(g.Key), [.. g])).OrderByDescending(t => t.N).ThenBy(t => t.Name, StringComparer.Ordinal).ToList();
        int width = v.Room.Sheet; var (height, inner) = Laps(v, tracks, Still(all), all.Count - all.Count(r => r.End == "going"), width);
        // crosses and rings where races are drawn one by one, and only their colors where all of them are bands
        bool marks = tracks.Any(t => !Banded(tracks, t) && t.Stops.Count > 0);
        var key = Markup.Of($"<div class=\"key rd-k\">{Ways.Where(w => all.Any(r => r.End == w.End)).Select(w => Markup.Of($"<span>{(marks ? Draw.Ending(w.End) : Draw.Mark("", w.Color))}{Dims.EndWord(w.End)}</span>"))}</div>");
        return Markup.Of($"{key}<div class=\"rd {(width < 600 ? "slim" : "")}\" role=\"group\" aria-label=\"Where races end on every track, lap by lap\" style=\"height:{height}px\" data-module=\"/admin/road.js\">{inner}</div>");
    }

    /// <summary>Marks that would touch move apart, each group around the place where it is.</summary>
    static double[] Apart(IReadOnlyList<double> xs, double from, double to)
    {
        int n = xs.Count; double gap = Math.Min(14, (to - from) / Math.Max(1, n)); var right = new double[n]; var left = new double[n]; var put = new double[n];
        for (int i = 0; i < n; i++) right[i] = Math.Max(Math.Max(xs[i], from + i * gap), i > 0 ? right[i - 1] + gap : 0);
        for (int i = n - 1; i >= 0; i--) left[i] = Math.Min(Math.Min(xs[i], to - (n - 1 - i) * gap), i < n - 1 ? left[i + 1] - gap : double.MaxValue);
        double last = double.MinValue; for (int i = 0; i < n; i++) last = put[i] = Math.Min(to - (n - 1 - i) * gap, Math.Max(Math.Max(from + i * gap, last + gap), (left[i] + right[i]) / 2));
        return put;
    }

    static bool Banded(List<Track> tracks, Track t) => tracks[0].N > 60 && t.N >= 20;

    static (int, Markup) Laps(View v, List<Track> tracks, int[] still, int over, int width)
    {
        // how far somebody got would be asked again of those races alone, so no list has the same ones
        const int Bins = 36; bool leads = v["far"] == null && v["ever"] == null; bool slim = width < 600; int x0 = slim ? 0 : width < 900 ? 164 : 206, right = slim ? 0 : width < 900 ? 142 : 160, xf = width - right - (slim ? 1 : 0); double X(double p) => x0 + (xf - x0) * p;
        // of all races on a track, how many ended in each twelfth of a lap; the worst one on any track is the scale of what hangs below a band
        var bins = tracks.Where(t => Banded(tracks, t)).ToDictionary(t => t.Id, t => { var b = new int[Bins, Ways.Length]; foreach (var r in t.Stops) if (Array.FindIndex(Ways, w => w.End == r.End) is >= 0 and var k) b[Math.Min(Bins - 1, (int)(r.Progress * Bins)), k]++; return b; });
        double worst = Math.Max(.001, tracks.Where(t => Banded(tracks, t)).SelectMany(t => Enumerable.Range(0, Bins).Select(i => (double)Enumerable.Range(0, Ways.Length).Sum(k => bins[t.Id][i, k]) / t.N)).DefaultIfEmpty(0).Max());
        double y = slim ? 48 : 62; var lines = new List<Markup>(); var items = new List<Markup>();

        var heads = Heads.Select((name, k) =>
        {
            var share = k > 0 && !slim && (k == 3 || xf - x0 > 325) ? k == 3 ? Share(still[3], over) : Share(still[k], still[0]) : "";
            var style = slim && k == 3 ? Markup.Raw("right:0;top:0;text-align:right") : Road.At(X(k / 3.0) + 1, 0); var inner = Markup.Of($"<span>{name}</span><b class=\"n\">{Say.Num(still[k])}{(share.Length > 0 ? Markup.Of($"<small>{share}</small>") : null)}</b>");
            return k is 1 or 2 ? Markup.Of($"<div class=\"rd-h\" style=\"{style}\">{inner}</div>")
                : Charts.Link(!leads && k > 0 || still[k] == 0 ? null : k == 0 ? Races(v) : Races(v, ("end", "finished")), Markup.Of($"class=\"rd-h\" data-k=\"rd-lap{k}\"{(k == 3 ? Markup.Raw(" data-l=\"finished\"") : null)} style=\"{style}\" aria-label=\"{Say.Many(still[k], "start")}{(k == 0 ? "" : ", finished")}\""), inner);
        }).ToList();

        for (int at = 0; at < tracks.Count; at++)
        {
            var t = tracks[at]; var tag = "t" + at; double top = y, road = top + (slim ? 32 + 18 * Wide.Lines(t.Name, width - 58 - 120, 14, true) : 14), low = road; var marks = new List<Markup>(); var here = t.Id == "" ? null : t.Id;
            if (Banded(tracks, t))
            {
                const int H = 34; double foot = road + H; int left = t.N; var b = bins[t.Id]; double w = (xf - x0) / (double)Bins; var edge = new List<(double X, double Y)>();
                var drop = t.Stops.GroupBy(r => Math.Min(Bins - 1, (int)(r.Progress * Bins))).ToDictionary(g => g.Key, g => g.Count());
                for (int i = 0; i < Bins; i++) { left -= drop.GetValueOrDefault(i); edge.Add((X((i + 1.0) / Bins), road + (double)left / t.N * H)); }
                lines.Add(Markup.Of($"<path class=\"lost\" d=\"M{x0} {N(road)}H{xf}V{N(foot)}H{x0}Z\"/><path class=\"still\" data-g=\"finished {tag} {tag}-finished\" d=\"M{x0} {N(road)}H{xf}V{N(edge[^1].Y)}{edge.SkipLast(1).Reverse().Select(p => Markup.Of($"L{N(p.X)} {N(p.Y)}"))}L{x0} {N(foot)}Z\"/>"));
                for (int i = 0; i < Bins; i++)
                {
                    double by = foot + 3, bx = X(i / (double)Bins) + 1;
                    for (int k = 0; k < Ways.Length; k++) if (b[i, k] > 0) { double tall = (double)b[i, k] / t.N / worst * 26; lines.Add(Markup.Of($"<path class=\"fall\" style=\"fill:{Ways[k].Color}\" data-g=\"{tag} {tag}-{(Ways[k].End == "restarted" ? "over" : "early")}\" d=\"M{N(bx)} {N(by)}h{N(w - 2)}v{N(tall)}h{N(2 - w)}z\"/>")); by += tall; }
                }
                for (int q = 0; q < 12; q++)
                {
                    var ended = t.Stops.Where(r => r.End != "going" && Math.Min(11, (int)(r.Progress * 12)) == q).ToList(); if (ended.Count == 0) continue; int n = ended.Count(r => r.Early);
                    // how many a press opens, of which kinds they are, and who only began again
                    string[] how = [.. n > 0 ? new[] { $"{Say.Num(n)} ended early" } : [], .. Ways.Select(w => (w.End, N: ended.Count(r => r.End == w.End))).Where(x => x.N > 0).Select(x => $"{Dims.EndWord(x.End)}: {Say.Num(x.N)}")]; var spot = Dims.All["spot"].Label(v.Book, q.ToString());
                    marks.Add(Markup.Of($"<a class=\"rd-q\" {(here == null || !leads || n == 0 ? Markup.Raw("role=\"img\"") : Markup.Of($"href=\"{Races(v, ("track", here), ("spot", q.ToString()))}\""))} data-k=\"rd-{tag}-{q}\" data-in=\"{tag}\" tabindex=\"{(marks.Count > 0 ? -1 : 0)}\" style=\"{Road.At(X(q / 12.0), foot, (xf - x0) / 12.0)};height:31px\" {Draw.Tip([t.Name, spot, .. how])} aria-label=\"{t.Name}, {Say.Low(spot)}: {string.Join(", ", how)}\"></a>"));
                }
                low = foot + 32;
            }
            else
            {
                double pitch = t.N > 40 ? 1.5 : 2; road += Math.Max(0, Math.Round(14 - t.N * pitch / 2)); double foot = road + t.N * pitch, my = Math.Round(foot + 12); var xs = Apart([.. t.Stops.Select(r => X(r.Progress))], x0 + 12, xf - 8);
                for (int i = 0; i < t.Done; i++) lines.Add(Markup.Of($"<path class=\"back\" stroke-width=\"1\" data-g=\"finished {tag} {tag}-finished\" d=\"M{x0} {N(Road.Crisp(road + (i + .5) * pitch))}H{xf}\"/>"));
                // who stops first is on the outside
                for (int i = 0; i < t.Stops.Count; i++)
                {
                    var r = t.Stops[i]; double x = Road.Crisp(xs[i]), ly = Road.Crisp(road + (t.N - 1 - i + .5) * pitch), c = Math.Max(0, Math.Min(6, my - 7 - ly)); var name = Draw.Name(r.P); var said = r.End == "going" ? $"Racing now, on lap {r.Lap}" : $"{Dims.EndWord(r.End)} on lap {r.Lap}";
                    lines.Add(Markup.Of($"<path class=\"{(r.End == "going" ? "back" : "new")}\" stroke-width=\"1\" data-g=\"x{r.Id} {tag} {tag}-{(r.Early ? "early" : r.End == "going" ? "going" : "over")}\" d=\"M{x0} {N(ly)}H{N(x - c)}A{N(c)} {N(c)} 0 0 1 {N(x)} {N(ly + c)}V{N(my - 6)}\"/><path class=\"mark {r.End}\" transform=\"translate({N(x)} {N(my)})\" d=\"{Shape.GetValueOrDefault(r.End, Shape["closed"])}\"/>"));
                    marks.Add(Markup.Of($"<a class=\"rd-x\" href=\"{v.Screen.To(r)}\" data-k=\"rd-x{r.Id}\" data-l=\"x{r.Id}\" data-in=\"{tag}\" tabindex=\"{(i > 0 ? -1 : 0)}\" style=\"{Road.At(x - 7, my - 9)}\" {Draw.Tip(name, said)} aria-label=\"{name}, {t.Name}: {said}\"></a>"));
                }
                if (t.Stops.Count > 0) low = my + 6; low = Math.Max(low, foot);
            }
            Markup? Line(int n, string text, string cls, string dim, string value, string? share = null) => n == 0 ? null : here == null || !leads ? Markup.Of($"<span class=\"{cls}\"><b class=\"n\">{Say.Num(n)}</b> {text}</span>") : Markup.Of($"<a class=\"{cls}\" href=\"{Races(v, ("track", here), (dim, value))}\" data-k=\"rd-{tag}-{cls}\" data-l=\"{tag}-{(cls == "won" ? "finished" : cls)}\"><b class=\"n\">{Say.Num(n)}</b> {text}{(share is { Length: > 0 } ? Markup.Of($"<small>{share}</small>") : null)}</a>");
            var tally = new[] { Line(t.Done, "finished", "finished", "end", "finished", Share(t.Done, t.N - t.Going)), Line(t.Won, "won", "won", "place", "1"), Line(t.Early, "ended early", "early", "end", Dims.EndedEarly), Line(t.Over, "started over", "over", "end", "restarted"), Line(t.Going, "racing now", "going", "end", "going") }.OfType<Markup>().ToList();
            // a phone has room for two of them
            if (slim && tally.Count > 2) tally = [.. new[] { t.Done > 0 ? tally[0] : null, Line(t.Early, "ended early", "early", "end", Dims.EndedEarly) }.OfType<Markup>()];
            double words = Math.Max(Math.Max(tally.Count, 1 + Wide.Lines(t.Name, x0 - 70, 14, true)), 2) * 18; y = Math.Ceiling(slim ? low + 16 : Math.Max(low + 12, top + 10 + words + 10));
            lines.Add(Markup.Of($"<path class=\"row\" d=\"M0 {N(Road.Crisp(y - 1))}H{width}\"/>")); if (slim) lines.AddRange(Enumerable.Range(0, 4).Select(q => Road.Rule(Math.Min(X(q / 3.0), width - 1), road - 2, low + 5)));
            var inner = Markup.Of($"{Draw.TrackPicture(here, "rd-pic")}<span><b>{t.Name}</b><i>{Say.Many(t.N, "start")}</i></span>"); var style = Road.At(0, top + 10, slim ? width - 120 : x0 - 12);
            items.Add(Markup.Of($"<li>{(here == null || !leads ? Markup.Of($"<div class=\"rd-t\" style=\"{style}\">{inner}</div>") : Markup.Of($"<a class=\"rd-t\" href=\"{Races(v, ("track", here))}\" data-k=\"rd-{tag}\" data-l=\"{tag}\" style=\"{style}\">{inner}</a>"))}<div class=\"rd-e\" style=\"{(slim ? Markup.Of($"right:0;top:{N(top + 10)}px") : Road.At(xf + 12, top + 10))}\">{tally}</div>{marks}</li>"));
        }
        int height = (int)Math.Ceiling(y);
        return (height, Markup.Of($"<svg width=\"{width}\" height=\"{height}\" aria-hidden=\"true\"><g>{lines}</g>{(slim ? null : Markup.Join(Enumerable.Range(0, 4).Select(k => Road.Rule(X(k / 3.0), 0, height - 1))))}</svg>{heads}<ol>{items}</ol>"));
    }
}
