using System.Globalization;

namespace BillionaireKart.Server.Desk;

/// <summary>Every device on one line, from 0 to 60 frames a second. Dots move aside for each other, and a name stands beside its dot where nothing is in its way.</summary>
public static class Speed
{
    sealed class Dot
    {
        public required Slot S; public double R, X, Y; public bool Slow => ProblemsPlace.IsSlow(S.F.V); public Box? At; public (double X, double Y, double U, double V)? Lead;
    }
    readonly record struct Box(double X, double Y, double W)
    {
        public const double H = 16;
        public bool Meets(Box o, double gap) => o.X + o.W + gap > X && o.X < X + W + gap && o.Y + H > Y && o.Y < Y + H;
        public bool Crossed(double x, double y, double u, double v) { for (int i = 0; i <= 24; i++) { double t = i / 24.0, a = x + (u - x) * t, b = y + (v - y) * t; if (a > X - 2 && a < X + W + 2 && b > Y && b < Y + H) return true; } return false; }
    }
    static string N(double x) => Math.Round(x, 2).ToString(CultureInfo.InvariantCulture);
    /// <summary>About how wide this is at 13 pixels. The browser knows it exactly, and only after the page is drawn; a little too much does no harm.</summary>
    static double Wide(string s) => s.Sum(c => c switch { 'i' or 'l' or 'I' or 'j' or '.' or ',' or '\'' or '’' or '(' or ')' or ' ' or '-' => 4.2, 'm' or 'w' or 'M' or 'W' => 11.5, >= '0' and <= '9' => 8.2, >= 'A' and <= 'Z' => 9, _ when c > 0x2E80 => 13.5, _ => 7.4 });

    /// <summary>Finds a place for every dot and for as many names as have room: the picked one first, then the slow ones, then those with the most races.</summary>
    static (List<Dot> Dots, double Up, double Down, int Most) Place(IReadOnlyList<Slot> items, double width, string? cur)
    {
        int most = items.Max(i => i.F.N); double unit = width / 60 * .45; var dots = items.OrderByDescending(i => i.F.N).ThenBy(i => i.Key, StringComparer.Ordinal).Select(i => new Dot { S = i, R = Math.Max(3.2, 13 * Math.Sqrt((double)i.F.N / most)), X = Math.Min(60, i.F.V ?? 0) / 60 * width }).ToList();
        for (int i = 0; i < dots.Count; i++)
        {
            var d = dots[i]; bool Free(double x, double y) { for (int k = 0; k < i; k++) if (Math.Pow(dots[k].X - d.X - x, 2) + Math.Pow(dots[k].Y - y, 2) < Math.Pow(dots[k].R + d.R + 1, 2)) return false; return true; }
            for (int s = 0, found = 0; s < 400 && found == 0; s++)
                foreach (var (x, y) in new[] { (0, -s), (0, s), (-unit, -s), (-unit, s), (unit, -s), (unit, s) }) if (Free(x, y)) { d.X += x; d.Y = y; found = 1; break; }
        }
        var names = new List<Box>(); var leads = new List<(double X, double Y, double U, double V)>();
        double Room(Dot o) => o.S.Key == cur ? o.R + 4 : o.R;   // the picked one has a ring
        bool Name(Dot d, double x, double y, double w, bool far)
        {
            var b = new Box(d.X + x, d.Y + y, w); double gap = far ? 14 : 2; if (b.X < -18 || b.X + w > width + 18) return false;
            if (dots.Any(o => o != d && o.X + Room(o) > b.X - gap && o.X - Room(o) < b.X + w + 2 && o.Y + Room(o) > b.Y + 1 && o.Y - Room(o) < b.Y + Box.H - 1) || names.Any(o => b.Meets(o, 6)) || leads.Any(l => b.Crossed(l.X, l.Y, l.U, l.V))) return false;
            if (far) { var lead = (b.X + w + 2, b.Y + 8, d.X, d.Y); if (names.Any(o => o.Crossed(lead.Item1, lead.Item2, lead.X, lead.Y))) return false; leads.Add(lead); d.Lead = lead; }
            names.Add(b); d.At = b; return true;
        }
        int nth = 0;
        foreach (var d in dots.OrderByDescending(d => d.S.Key == cur).ThenByDescending(d => d.Slow).ThenByDescending(d => d.S.F.N))
        {
            double w = Wide(d.S.Label) + (d.S.Key == cur ? 10 : 2), r = d.R; bool first = nth++ < 6 || d.S.Key == cur;
            if (new[] { (r + 5, -8), (-r - 5 - w, -8), (-w / 2, -r - 17), (-w / 2, r + 1), (-w + r, -r - 17), (-w + r, r + 1), (-r, -r - 17), (-r, r + 1) }.Any(p => Name(d, p.Item1, p.Item2, w, false)) || !first) continue;
            _ = new[] { -1, 1, -2, 2, -3, 3, -4, 4 }.Any(up => new[] { 16, 28, 40, 52, 64, 76, 88 }.Any(off => Name(d, -r - off - w, up * 15 - 8, w, true)));
        }
        return (dots, Math.Ceiling(-Math.Min(dots.Min(d => d.Y - d.R), names.Select(b => b.Y).DefaultIfEmpty(0).Min())), Math.Ceiling(Math.Max(dots.Max(d => d.Y + d.R), names.Select(b => b.Y + Box.H).DefaultIfEmpty(0).Max())), most);
    }

    /// <param name="scope">Which races. What it is narrowed to by device is left out, so that the others stand beside the one.</param>
    /// <param name="width">How wide the part is that it stands in.</param>
    /// <param name="cur">The device it is about, or the ones the list is narrowed to.</param>
    public static Markup Line(Scope scope, double width, Func<string, Ask> to, string? cur = null, Markup? under = null, string name = "Speed")
    {
        var items = scope.Count("fps", "model", alone: true).Items.Where(i => i.F.N > 0).ToList(); if (items.Count == 0) return Markup.Empty; double w = Math.Max(200, width - 40);
        var on = cur == null ? [] : Dims.Want(cur).Any.ToHashSet(); bool only = on.Count > 0 && !cur!.StartsWith('!'); var (dots, up, down, most) = Place(items, w, on.Count == 1 ? on.First() : null);
        Markup One(Dot d)
        {
            var races = d.S.Rows.Cast<RaceRun>().Where(r => r.Fps != null).ToList(); int slow = races.Count(r => r.Fps < Measures.SlowFps), people = races.Select(r => r.P).Distinct().Count(); var said = Say.Num(Math.Round(d.S.F.V!.Value, MidpointRounding.AwayFromZero)); bool here = on.Contains(d.S.Key);
            var dot = Markup.Of($"<a class=\"sp-d {(d.Slow ? "bad" : "")}\" href=\"{to(d.S.Key)}\" data-k=\"sp-{d.S.Key}\" data-on=\"{(here ? "true" : "false")}\" data-dim=\"{(only && !here ? "true" : "false")}\" style=\"left:{N(d.X / w * 100)}%;top:{N(d.Y + up)}px;--d:{N(d.R * 2)}px\" {Draw.Tip(d.S.Label, $"{said} frames a second", $"{Say.Many(d.S.F.N, "start")} by {Say.People(people)}", slow > 0 ? $"{Say.Num(slow)} under {Measures.SlowFps}" : null)} aria-label=\"{d.S.Label}: {said} frames a second, {Say.Many(d.S.F.N, "start")}\"></a>");
            var lead = d.Lead is { } l ? Markup.Of($"<i class=\"sp-w\" style=\"left:{N(l.X / w * 100)}%;top:{N(l.Y + up)}px;width:{N(Math.Sqrt(Math.Pow(l.U - l.X, 2) + Math.Pow(l.V - l.Y, 2)))}px;rotate:{N(Math.Atan2(l.V - l.Y, l.U - l.X))}rad\"></i>") : null;
            // from its right end where it stands left of its dot, so that a guess at its width does not part the two
            var text = d.At is { } b ? b.X + b.W < d.X ? Markup.Of($"<span class=\"sp-n {(here ? "now" : "")}\" aria-hidden=\"true\" style=\"right:{N((w - b.X - b.W) / w * 100)}%;top:{N(b.Y + up)}px\">{d.S.Label}</span>") : Markup.Of($"<span class=\"sp-n {(here ? "now" : "")}\" aria-hidden=\"true\" style=\"left:{N(b.X / w * 100)}%;top:{N(b.Y + up)}px\">{d.S.Label}</span>") : null;
            return Markup.Of($"{dot}{lead}{text}");
        }
        int[] sizes = most < 10 ? [] : [.. new[] { most > 99 ? 100 : Math.Max(1, (int)Math.Round(most / 6.0)), most }.Distinct()];
        var key = Markup.Of($"<div class=\"key\">{sizes.Select(n => Markup.Of($"<span><i class=\"sp-k\" style=\"--d:{N(Math.Max(6.4, 26 * Math.Sqrt((double)n / most)))}px\"></i>{Say.Many(n, "start")}</span>"))}<span><i class=\"sp-k bad\" style=\"--d:9px\"></i>under {Measures.SlowFps}</span></div>");
        var scale = Markup.Of($"<div class=\"sp-x\" aria-hidden=\"true\">{Enumerable.Range(0, 7).Select(i => Markup.Of($"<i style=\"left:{N(i / 6.0 * 100)}%\"><b>{i * 10}</b></i>"))}</div>");
        return Markup.Of($"<section class=\"dg sp-s\"><header><h2>{name}</h2>{key}</header><p class=\"m s sp-u\">Frames a second, in the middle of each device’s races</p><div class=\"sp\"><div class=\"sp-b\" style=\"height:{N(up + down)}px\" role=\"group\" aria-label=\"Devices by frames a second\"><i class=\"sp-l\" style=\"top:{N(up)}px\"></i>{dots.OrderBy(d => d.S.F.V).Select(One)}</div>{under}{scale}</div></section>");
    }

    /// <summary>The races of one device or release on the same scale: how many starts ran at each speed.</summary>
    public static Markup Races(IEnumerable<Fact> rows)
    {
        var bins = new int[12]; foreach (var r in rows) if (r is RaceRun { Fps: double f }) bins[Math.Clamp((int)(f / 5), 0, 11)]++; int max = bins.Max(); if (max == 0) return Markup.Empty;
        string At(int i) => i == 11 ? "55 or more" : $"{i * 5} to {i * 5 + 4}";
        return Markup.Of($"<div class=\"sp-h\" role=\"img\" aria-label=\"{Say.List(bins.Select((n, i) => (n, i)).Where(b => b.n > 0).Select(b => $"{Say.Many(b.n, "start")} at {At(b.i)}"))}\">{bins.Select((n, i) => n == 0 ? Markup.Empty : Markup.Of($"<span style=\"left:{N(i / 12.0 * 100)}%\" {Draw.Tip(At(i) + " frames a second", Say.Many(n, "start"))}><b class=\"n\">{Say.Num(n)}</b><i class=\"{(i < Measures.SlowFps / 5 ? "bad" : "")}\" style=\"height:{N(Math.Max(3, (double)n / max * 44))}px\"></i></span>"))}</div>");
    }
}
