using BillionaireKart.Server.Analytics;
using static BillionaireKart.Server.Desk.Pictures;

namespace BillionaireKart.Server.Desk;

/// <summary>
/// Who knows whom from the game: a face for each person and a line for each pair, thicker the closer they are. People who are joined in any way are one circle, and each
/// circle is a drawing of its own, the largest first, so a few and thousands read the same. Where everybody knows somebody who knows somebody, the groups of friends in it
/// (Network.Groups) are the circles, and what goes from one to another is only told in words. Two people alone are a line in a list. Somebody who does not fit the
/// filters is there, pale, when a friend of theirs does. In the address stands the circle whose lines are told in words, by one of its people, and "+40" for more of them.
/// </summary>
public static class PeopleMap
{
    /// <param name="From">Who brought the other one, if one of them did.</param>
    sealed record Line(Person A, Person B, Tie Tie, Person? From) { public double Close { get; } = Tie.Closeness; }
    /// <param name="Out">To people in other circles.</param>
    sealed record Circle(List<Person> People, List<Line> Lines, List<Line> Out) { public Person First => People[0]; public DateTimeOffset? Last { get; } = Lines.Where(l => l.Tie.Together).Max(l => (DateTimeOffset?)l.Tie.Last); public int Others { get; } = Out.SelectMany(l => new[] { l.A, l.B }).Distinct().Count(p => !People.Contains(p)); }
    sealed record Known(HashSet<Person> Fits, List<Circle> Circles, List<Circle> Pairs, List<Line> Maybe) { public int People { get; } = Circles.Concat(Pairs).Sum(c => c.People.Count(Fits.Contains)); }

    /// <summary>More than these in one circle are drawn as the groups of friends they are.</summary>
    const int MostTogether = 16;
    static IEnumerable<List<Person>> Groups(DeskBook book, List<Person> people, Dictionary<Person, List<Line>> near)
    {
        var of = people.ToDictionary(p => p, p => book.Network.ById.GetValueOrDefault(p.Id)?.Group ?? -1); int next = of.Values.Max() + 1;
        // who is in none goes with whoever is closest to them, and two who have only each other are a pair
        foreach (var p in people) if (of[p] < 0) { var to = near[p].OrderByDescending(l => l.Close).Select(l => l.A == p ? l.B : l.A).ToList(); var with = to.FirstOrDefault(o => of[o] >= 0) ?? to[0]; if (of[with] < 0) of[with] = next++; of[p] = of[with]; }
        // the filters can leave one of a group without the others
        foreach (var p in people) if (!near[p].Any(l => of[l.A] == of[l.B])) { var l = near[p].MaxBy(l => l.Close)!; of[p] = of[l.A == p ? l.B : l.A]; }
        return people.GroupBy(p => of[p]).Select(g => g.ToList());
    }

    static Known Of(View v) => v.Book.Keep("map:" + KeyOf(v), () =>
    {
        var fits = v.Scope.Rows(From.Everything).Select(r => r.P!).ToHashSet(); var lines = new List<Line>(); var maybe = new List<Line>();
        bool Then(Tie t) => v.Span.IsAll || t.First <= t.Last && (v.Span.From is not { } f || DeskClock.Day(t.Last) >= f) && (v.Span.To is not { } to || DeskClock.Day(t.First) <= to);
        foreach (var p in fits) foreach (var b in p.Bonds)
        {
            if (!v.You && b.Who.You || fits.Contains(b.Who) && p.Id.CompareTo(b.Who.Id) > 0 || !Then(b.Tie)) continue; var line = new Line(p, b.Who, b.Tie, b.Who.By == p ? p : p.By == b.Who ? b.Who : null);
            if (b.Tie.Real) lines.Add(line); else if (b.Tie.Maybe) maybe.Add(line);
        }
        var near = new Dictionary<Person, List<Line>>(); foreach (var l in lines) foreach (var p in (Person[])[l.A, l.B]) { if (!near.TryGetValue(p, out var list)) near[p] = list = []; list.Add(l); }
        var seen = new HashSet<Person>(); var all = new List<Circle>();
        foreach (var start in near.Keys.OrderByDescending(p => near[p].Sum(l => l.Close + 10)).ThenBy(p => p.Id))
        {
            if (!seen.Add(start)) continue; var people = new List<Person> { start }; for (int i = 0; i < people.Count; i++) foreach (var l in near[people[i]].OrderByDescending(l => l.Close)) { var o = l.A == people[i] ? l.B : l.A; if (seen.Add(o)) people.Add(o); }
            foreach (var part in people.Count > MostTogether ? Groups(v.Book, people, near) : [people]) { var set = part.ToHashSet(); var its = part.SelectMany(p => near[p]).Distinct().ToLookup(l => set.Contains(l.A) && set.Contains(l.B)); all.Add(new(part, [.. its[true]], [.. its[false]])); }
        }
        all = [.. all.OrderByDescending(c => c.People.Count).ThenByDescending(c => c.Lines.Sum(l => l.Close)).ThenByDescending(c => c.Last)];
        return new Known(fits, [.. all.Where(c => c.People.Count > 2)], [.. all.Where(c => c.People.Count == 2)], [.. maybe.OrderByDescending(l => l.Tie.Last)]);
    });

    public static Markup Says(View v)
    {
        var k = Of(v); if (k.People == 0) return Markup.Of($"{Nothing}"); int most = k.Circles.Count > 0 ? k.Circles[0].People.Count : 2;
        return Some(v, (k.People, k.People == 1 ? "knows somebody" : "know somebody"), (most, "in the largest circle"));
    }
    public static Markup Small(View v)
    {
        var some = Of(v) is var k && k.Circles.Count > 0 ? k.Circles.Take(3).ToList() : [.. k.Pairs.Take(3)]; if (some.Count == 0) return Thumb([]); double w = 88.0 / some.Count;
        return Thumb(some.SelectMany((c, i) =>
        {
            var s = Settle(c with { People = [.. c.People.Take(40)] }, 400); double by = Math.Min((w - 8) / Math.Max(1, s.At.Values.Max(p => p.X) - s.At.Values.Min(p => p.X)), 26 / Math.Max(1, s.At.Values.Max(p => p.Y) - s.At.Values.Min(p => p.Y))), mx = (s.At.Values.Max(p => p.X) + s.At.Values.Min(p => p.X)) / 2, my = (s.At.Values.Max(p => p.Y) + s.At.Values.Min(p => p.Y)) / 2;
            (double X, double Y) P(Person p) => ((i + .5) * w + (s.At[p].X - mx) * by, 17 + (s.At[p].Y - my) * by); double r = c.People.Count > 12 ? 1.6 : 2.6;
            return c.Lines.Where(l => s.At.ContainsKey(l.A) && s.At.ContainsKey(l.B)).Select(l => Markup.Of($"<path d=\"M{N(P(l.A).X)} {N(P(l.A).Y)}L{N(P(l.B).X)} {N(P(l.B).Y)}\" stroke=\"var(--soft)\" stroke-width=\"1.3\"/>")).Concat(s.At.Keys.Select(p => Markup.Of($"<circle cx=\"{N(P(p).X)}\" cy=\"{N(P(p).Y)}\" r=\"{N(r)}\" fill=\"var(--accent)\"/>")));
        }));
    }

    // ---- where everybody stands ----
    /// <param name="At">The middle of each face.</param>
    /// <param name="Name">How wide a name is under its face. 0: there is no room for it, and the note beside the pointer says it.</param>
    sealed record Place(Dictionary<Person, (double X, double Y)> At, Dictionary<Person, (int Width, int Height)> Name, int Face, int Width, int Height);

    /// <summary>Lines pull, the closer the harder, and people push each other away, until everybody has a place with their name under them. The same every time.</summary>
    static Place Settle(Circle c, int room)
    {
        var all = c.People; int n = all.Count, face = n <= 12 ? 36 : n <= 40 ? 30 : 24; var index = all.Select((p, i) => (p, i)).ToDictionary(x => x.p, x => x.i); var lines = c.Lines.Where(l => index.ContainsKey(l.A) && index.ContainsKey(l.B)).Select(l => (A: index[l.A], B: index[l.B], Want: face + 34 + (100 - l.Close) * .3)).ToList();
        var named = n <= 40 ? all.ToHashSet() : [.. all.OrderByDescending(p => c.Lines.Count(l => l.A == p || l.B == p)).Take(24)];
        var name = all.ToDictionary(p => p, p => { if (!named.Contains(p)) return (0, 0); var text = Draw.Name(p); int w = Math.Min(120, Wide.Fit(text, 2, 13) + 4), rows = Wide.Lines(text, w, 13); return (w, rows * 16); });
        double[] x = new double[n], y = new double[n], hw = [.. all.Select(p => Math.Max(face, name[p].Item1) / 2.0 + 5)], down = [.. all.Select(p => face / 2.0 + name[p].Item2 + (name[p].Item2 > 0 ? 4 : 0) + 5)]; double up = face / 2.0 + 5, gold = Math.PI * (3 - Math.Sqrt(5));
        for (int i = 0; i < n; i++) { x[i] = 44 * Math.Sqrt(i) * Math.Cos(i * gold + .4); y[i] = 36 * Math.Sqrt(i) * Math.Sin(i * gold + .4); }
        int rounds = n > 300 ? 60 : n > 80 ? 140 : 320; double[] dx = new double[n], dy = new double[n];
        for (int k = 0; k < rounds; k++)
        {
            double heat = 26.0 * (1 - k / (double)rounds) + 1; Array.Clear(dx); Array.Clear(dy);
            for (int i = 0; i < n; i++) for (int j = i + 1; j < n; j++) { double ax = x[i] - x[j], ay = (y[i] - y[j]) * 1.15, d = ax * ax + ay * ay + .01; if (d > 250000) continue; double f = 1900 / d; dx[i] += ax * f; dx[j] -= ax * f; dy[i] += ay * f; dy[j] -= ay * f; }
            foreach (var (a, b, want) in lines) { double ax = x[b] - x[a], ay = y[b] - y[a], d = Math.Sqrt(ax * ax + ay * ay) + .01, f = (d - want) / d * .22; dx[a] += ax * f; dx[b] -= ax * f; dy[a] += ay * f; dy[b] -= ay * f; }
            for (int i = 0; i < n; i++) { double fx = dx[i] - x[i] * .012, fy = dy[i] - y[i] * .02, d = Math.Sqrt(fx * fx + fy * fy) + .01, s = Math.Min(1, heat / d); x[i] += fx * s; y[i] += fy * s; }
        }
        // into the width there is, and nobody on anybody's name
        double min = x.Min(), max = x.Max(), needs = Enumerable.Range(0, n).Sum(i => 2 * hw[i] * (up + down[i])) / room * 1.25, wide = Math.Min(1, (room - 2 * hw.Max()) / Math.Max(1, max - min)), high = Math.Clamp(needs / Math.Max(1, y.Max() - y.Min()), wide, 1); for (int i = 0; i < n; i++) { x[i] = (x[i] - (min + max) / 2) * wide; if (n > MostTogether) y[i] *= high; }
        for (int k = 0; k < (n > 300 ? 100 : 700); k++)
        {
            bool moved = false;
            for (int i = 0; i < n; i++) for (int j = i + 1; j < n; j++)
            {
                double ox = hw[i] + hw[j] - Math.Abs(x[i] - x[j]); if (ox <= 0) continue; double oy = y[i] <= y[j] ? y[i] + down[i] - (y[j] - up) : y[j] + down[j] - (y[i] - up); if (oy <= 0) continue; moved = true;
                if (ox < oy && (Math.Abs(x[i]) + ox < room / 2.0 - hw[i] || Math.Abs(x[j]) + ox < room / 2.0 - hw[j])) { double s = (x[i] <= x[j] ? -1 : 1) * (ox / 2 + .5); x[i] += s; x[j] -= s; } else { double s = (y[i] <= y[j] ? -1 : 1) * (oy / 2 + .5); y[i] += s; y[j] -= s; }
            }
            for (int i = 0; i < n; i++) x[i] = Math.Clamp(x[i], hw[i] - room / 2.0, Math.Max(hw[i] - room / 2.0, room / 2.0 - hw[i])); if (!moved) break;
        }
        double left = Enumerable.Range(0, n).Min(i => x[i] - hw[i]), top = y.Min() - up; int width = (int)Math.Ceiling(Enumerable.Range(0, n).Max(i => x[i] + hw[i]) - left), height = (int)Math.Ceiling(Enumerable.Range(0, n).Max(i => y[i] + down[i]) - top);
        return new(all.Select((p, i) => (p, (Math.Round(x[i] - left), Math.Round(y[i] - top)))).ToDictionary(q => q.p, q => q.Item2), name.ToDictionary(q => q.Key, q => q.Value), face, width, height);
    }

    // ---- the drawing of one circle ----
    static string Both(Person a, Person b) => $"{Draw.Name(a)} and {Draw.Name(b, false)}";
    static Markup Drawing(View v, Circle c, HashSet<Person> fits, int room)
    {
        var s = v.Book.Keep($"circle:{room}:{KeyOf(v)}:{c.First.Key}", () => Settle(c, room)); var number = c.People.Select((p, i) => (p, i)).ToDictionary(x => x.p, x => x.i);
        var lines = c.Lines.OrderBy(l => l.Close).Select(l =>
        {
            var (x1, y1) = s.At[l.A]; var (x2, y2) = s.At[l.B]; double w = (1.2 + l.Close / 100 * 6.5) * (c.People.Count > 24 ? .5 : 1); var g = $"q{number[l.A]} q{number[l.B]}"; var cls = l.Tie.Together ? "near" : "far"; var line = Markup.Of($"<path class=\"{cls}\" data-g=\"{g}\" stroke-width=\"{N(w)}\" d=\"M{N(x1)} {N(y1)}L{N(x2)} {N(y2)}\"/>");
            if (l.From == null) return line; var (fx, fy, tx, ty) = l.From == l.A ? (x1, y1, x2, y2) : (x2, y2, x1, y1); double turn = Math.Atan2(ty - fy, tx - fx) * 180 / Math.PI, mx = fx + (tx - fx) * .5, my = fy + (ty - fy) * .5;
            return line + Markup.Of($"<path class=\"to {cls}\" data-g=\"{g}\" transform=\"translate({N(mx)} {N(my)})rotate({N(turn)})\" d=\"M-4-5.5L6 0L-4 5.5z\"/>");
        });
        var notes = c.Lines.Where(l => l.A != l.B).Select(l => { var (x1, y1) = s.At[l.A]; var (x2, y2) = s.At[l.B]; double len = Math.Sqrt((x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1)), turn = Math.Atan2(y2 - y1, x2 - x1); return Markup.Of($"<i class=\"mp-l\" data-l=\"q{number[l.A]}-{number[l.B]}\" style=\"left:{N(x1)}px;top:{N(y1 - 6)}px;width:{N(len)}px;transform:rotate({N(turn)}rad)\" {Draw.Tip(Both(l.A, l.B), l.Tie.Why)}></i>"); });
        var faces = c.People.Select(p =>
        {
            var (x, y) = s.At[p]; var (w, _) = s.Name[p]; int wide = Math.Max(w, s.Face); var name = Draw.Name(p);
            return Markup.Of($"<li><a class=\"mp-p {(fits.Contains(p) ? "" : "pale")}\" href=\"{v.Screen.To(p)}\" data-k=\"mp-{p.Key}\" data-l=\"q{number[p]}\" style=\"left:{N(x - wide / 2.0)}px;top:{N(y - s.Face / 2.0)}px;width:{wide}px\"{(w == 0 ? Markup.Of($" {Draw.Tip(name)} aria-label=\"{name}\"") : null)}>{Draw.Face(p, s.Face, flag: false)}{(w == 0 ? null : Markup.Of($"<span class=\"nm\">{name}</span>"))}</a></li>");
        });
        return Markup.Of($"<div class=\"mp {(c.People.Count > 24 ? "many" : "")}\" style=\"width:{s.Width}px;height:{s.Height}px\" data-module=\"/admin/road.js\"><svg width=\"{s.Width}\" height=\"{s.Height}\" aria-hidden=\"true\"><g>{lines}</g></svg>{notes}<ul>{faces}</ul></div>");
    }

    static Markup Pair(View v, Line l, HashSet<Person> fits)
    {
        Markup One(Person p) => Markup.Of($"<a class=\"fk {(fits.Contains(p) ? "" : "pale")}\" href=\"{v.Screen.To(p)}\">{Draw.Face(p, 26, flag: false)}<span class=\"nm\">{Draw.Name(p)}</span></a>");
        return Markup.Of($"<li class=\"mp-two\">{One(l.From ?? l.A)}<i class=\"{(l.Tie.Real ? l.Tie.Together ? "near" : "far" : "maybe")} {(l.From != null ? "to" : "")}\" style=\"--w:{N(1.2 + l.Close / 100 * 6.5)}px\"></i>{One(l.From == null || l.From == l.A ? l.B : l.A)}{(l.Tie.Real ? Markup.Of($"<span class=\"m s\">{l.Tie.Why}</span>") : null)}</li>");
    }

    public static Markup Large(View v)
    {
        var k = Of(v); int room = v.Room.Sheet; if (k.People == 0 && k.Maybe.Count == 0) return None(v, "Nobody like that knows anybody.", "Nobody knows anybody from the game yet.");
        var parts = (v.Ask.And ?? "").Split('+'); var open = v.Book.Find(parts[0]); int most = parts.Length > 1 && int.TryParse(parts[1], out int m) ? Math.Clamp(m, 0, 5000) : 0; Ask With(Person? p, int more) => v.Ask with { And = (p?.Key + (more > 0 ? "+" + more : "")) is { Length: > 0 } a ? a : null };
        const int First = 24; var circles = k.Circles.Take(First + most).ToList(); var pairs = k.Pairs.Take(Math.Max(0, First + most - k.Circles.Count + (k.Circles.Count < First ? 0 : 12))).ToList(); int hidden = k.Circles.Count - circles.Count + k.Pairs.Count - pairs.Count, count = k.Circles.Count + k.Pairs.Count;
        Markup Block(Circle c)
        {
            bool on = open != null && c.People.Contains(open); var said = Say.People(c.People.Count) + (c.Last is { } last ? $", last together {Say.OnDay(DeskClock.Day(last))}" : "") + (c.Others > 0 ? $", and {Say.Many(c.Others, "friend")} in other circles" : "");
            var words = on ? Markup.Of($"<section class=\"bh mp-w\"><header><h2>How they know each other</h2><a class=\"ib\" href=\"{With(null, most)}\" data-stay data-close data-k=\"mp-shut\" aria-label=\"Close\">{Draw.Icon("close")}</a></header><ul>{c.Lines.OrderByDescending(l => l.Close).Select(l => Pair(v, l, k.Fits))}</ul>{(c.Out.Count > 0 ? Markup.Of($"<h2 class=\"nx-h\">With people in other circles</h2><ul>{c.Out.OrderByDescending(l => l.Close).Select(l => Pair(v, l, k.Fits))}</ul>") : null)}</section>") : null;
            return Markup.Of($"<li class=\"mp-c {(on ? "open" : "")}\">{Drawing(v, c, k.Fits, room)}<a class=\"mp-h\" href=\"{(on ? With(null, most) : With(c.First, most))}\" data-stay data-k=\"mp-c-{c.First.Key}\" aria-expanded=\"{(on ? "true" : "false")}\" aria-label=\"{said}. How they know each other\">{said}</a>{words}</li>");
        }
        bool pale = circles.Concat(pairs).Any(c => c.People.Any(p => !k.Fits.Contains(p))), brought = k.Circles.Concat(k.Pairs).Any(c => c.Lines.Any(l => l.From != null)), far = k.Circles.Concat(k.Pairs).Any(c => c.Lines.Any(l => !l.Tie.Together));
        var say = k.People == 0 ? null : Markup.Of($"<p class=\"mp-say\"><b>{Say.People(k.People)} {(k.People == 1 ? "knows" : "know")} somebody here</b>, in {Say.Many(count, "circle")}.</p><div class=\"key mp-key\"><span><i class=\"near\"></i>Played together, thicker when closer</span>{(far ? Markup.Raw("<span><i class=\"far\"></i>Opened a link of theirs</span>") : null)}{(brought ? Markup.Raw("<span><i class=\"far to\"></i>Brought them to the game</span>") : null)}{(pale ? Markup.Raw("<span><i class=\"face-pale\"></i>Friends outside the filter</span>") : null)}</div>");
        return Markup.Of($"""
            <div class="mp-all">{say}{(circles.Count > 0 ? Markup.Of($"<ul class=\"mp-cs\">{circles.Select(Block)}</ul>") : null)}
            {(pairs.Count > 0 ? Markup.Of($"<h2 class=\"nx-h who\">Pairs <span class=\"m\">{Say.Num(k.Pairs.Count)}</span></h2><ul class=\"mp-ps\">{pairs.Select(c => Pair(v, c.Lines[0], k.Fits))}</ul>") : null)}
            {(hidden > 0 ? Markup.Of($"<a class=\"br-more\" href=\"{With(open, most + 60)}\" data-stay data-k=\"mp-more\">Show {Say.Num(Math.Min(60, hidden))} more circles</a>") : null)}
            {(hidden == 0 && k.Maybe.Count > 0 ? Markup.Of($"<h2 class=\"nx-h who\">May know each other <span class=\"m\">same city and internet provider</span></h2><ul class=\"mp-ps bare\">{k.Maybe.Take(First + most).Select(l => Pair(v, l, k.Fits))}</ul>{(k.Maybe.Count > First + most ? Markup.Of($"<a class=\"br-more\" href=\"{With(open, most + 60)}\" data-stay data-k=\"mp-more2\">Show {Say.Num(Math.Min(60, k.Maybe.Count - First - most))} more</a>") : null)}") : null)}</div>
            """);
    }
}
