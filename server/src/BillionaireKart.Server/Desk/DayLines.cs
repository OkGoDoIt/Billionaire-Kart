namespace BillionaireKart.Server.Desk;

/// <summary>The right side of Today: one day by the hour, a line for each person with a bar for every visit, a mark for every race, and a cross for a crash. More people than fit
/// become columns. Below it stands where they were, how they came, on what they played, and what they raced on.</summary>
public static class DayLines
{
    const int Most = 26;
    static readonly Card[] Cards = [new("Where they are", "where", "city"), new("Where they came from", "came"), new("What they play on", "on", "model", "system", "app"), new("Which race", "track", "racer", "skill", "end")];

    public static Markup Board(View v)
    {
        var day = TodayPlace.TheDay(v); var one = TodayPlace.Of(v, day); bool any = one.Scope.Rows(PeoplePlace.Lookers(v) ? From.Everything : From.Visits).Count > 0;
        return Desk.Board.Of(one, BoardKind.People, Hours(one, day), any ? Cards : []);
    }

    static double At(DateTimeOffset t, DateOnly day) { var x = OwnerClock(t); return (DateOnly.FromDateTime(x).DayNumber - day.DayNumber) * 24 + x.TimeOfDay.TotalHours; }
    static DateTime OwnerClock(DateTimeOffset t) => Settings.OwnerTime.Of(t);
    static string Hour(int h) => h switch { 24 or 0 => "12 AM", 12 => "Noon", < 12 => $"{h} AM", _ => $"{h - 12} PM" };

    static Markup Hours(View v, DateOnly day)
    {
        var d = v.Screen; var head = Say.DayHead(day); bool looking = PeoplePlace.Lookers(v); var here = v.Scope.Rows(looking ? From.Everything : From.Visits).Cast<Visit>().GroupBy(x => x.P!).ToList(); bool today = day == DeskClock.Today;
        if (here.Count == 0 && v["hour"] == null) return Markup.Of($"<section class=\"bd-ch\"><header><h2>{head}</h2></header><p class=\"m\">{(day < v.Book.Begins ? "Nothing is on record." : v.F.Count > 0 ? "Nobody like that." : TodayPlace.OnlyYou(v, day) ? $"Only you {(today ? "have played" : "played")}." : today ? "Nobody has played yet." : "Nobody played.")}</p></section>");
        // narrowed to an hour, the others stay to be pressed
        if (here.Count > Most || v["hour"] != null) return Markup.Of($"<section class=\"bd-ch\"><header><h2>{head}, by the hour</h2></header>{Charts.Columns(v.Scope.Count(looking ? "found" : "people", "hour", looking ? null : "back", alone: true), d.Room.Sheet, Press.Filter(d, "hour"))}</section>");

        // the hours that are shown: from the first one with somebody in it, to now or the end of the day
        double now = At(DeskClock.Now, day); int from = Math.Clamp((int)here.Min(g => g.Min(x => At(x.At, day))), 0, 18), to = today ? Math.Clamp((int)Math.Ceiling(now), from + 6, 24) : 24, names = d.Room.Sheet >= 560 ? 196 : d.Room.Sheet >= 400 ? 140 : 108;
        double wide = Math.Max(120, d.Room.Sheet - names - 14), hour = wide / (to - from); int step = new[] { 1, 2, 3, 6 }.First(s => s * hour >= 44 || s == 6);
        var marks = Enumerable.Range(from, to - from + 1).Where(h => h % step == 0).Select(h => (h, x: (h - from) * hour))
            // the first and the last stand inside the edge, and leave when that brings them too near to the next one
            .Where(m => step * hour >= 62 || m.x >= 20 && m.x <= wide - 20).Select(m => { var (h, x) = m; return Markup.Of($"<i style=\"left:{x / wide * 100}%\" class=\"{(x < 20 ? "edge" : x > wide - 20 ? "edge last" : "")}\"><b>{Hour(h)}</b></i>"); });
        var rows = here.Select(g => Line(d, g.Key, [.. g.OrderBy(x => x.At)], day, from, hour, wide)).OrderByDescending(r => r.Here).ThenByDescending(r => r.Last).ToList(); var all = here.SelectMany(g => g).ToList();
        return Markup.Of($"""
            <section class="bd-ch"><header><h2>{head}, by the hour</h2><div class="key t-key">{Key(all.Exists(x => x.Back), "<i class=\"seg\"></i>", "came back")}{Key(all.Exists(x => !x.Back), "<i class=\"seg new\"></i>", "new")}{Key(all.Exists(x => x.Races.Exists(r => r.Day == day)), "<i class=\"rc\"></i>", "a race")}{Key(all.Exists(x => x.Reports.Exists(r => r.Crash && r.Day == day)), "<i class=\"boom\"></i>", "a crash")}</div></header>
            <div class="tl" style="--who:{names}px"><div class="tl-h" aria-hidden="true"><span></span><span class="tl-x">{marks}</span></div>{rows.Select(r => r.Drawn)}</div></section>
            """);
        static Markup? Key(bool there, string mark, string text) => there ? Markup.Of($"<span>{Markup.Raw(mark)}{text}</span>") : null;
    }

    sealed record Drawing(bool Here, DateTimeOffset Last, Markup Drawn);
    static Drawing Line(Screen d, Person p, IReadOnlyList<Visit> visits, DateOnly day, int from, double hour, double wide)
    {
        // Each visit is as long as it lasted, and its races and crashes stand behind it, as they would hide each other at their own minutes. What would lie on the one before moves on,
        // and what would then stick out at the end moves everything back.
        const double Least = 8, Race = 6, Crash = 14, Gap = 4; var x = new List<(double Left, double Bar, double All, int Races, int Crashes, bool Back)>(); double free = 0;
        // of a visit that goes on after midnight, each day has its own part
        static double From(Visit v, DateOnly day) => Math.Max(0, At(v.At, day)); IEnumerable<RaceRun> Races(Visit v) => v.Races.Where(r => r.Day == day); IEnumerable<Report> Crashes(Visit v) => v.Reports.Where(r => r.Crash && r.Day == day);
        foreach (var v in visits)
        {
            double left = Math.Max(free, Math.Clamp((From(v, day) - from) * hour, 0, wide)), bar = Math.Max(Least, (Math.Min(At(v.Last, day), from + wide / hour) - From(v, day)) * hour); int races = Math.Min(12, Races(v).Count()), crashes = Math.Min(3, Crashes(v).Count());
            x.Add((left, bar, bar + races * Race + crashes * Crash, races, crashes, v.Back)); free = left + x[^1].All + Gap;
        }
        // too much for one line: everything at its own minute after all, and where it is dense there was a lot
        var loose = new List<(double At, string Mark)>();
        if (x.Sum(v => v.All + Gap) > wide)
        {
            double Of(DateTimeOffset t) => Math.Clamp((At(t, day) - from) * hour, 0, wide - 3);
            for (int i = 0; i < x.Count; i++) x[i] = (Of(visits[i].At), x[i].Bar, x[i].Bar, 0, 0, x[i].Back);
            foreach (var v in visits) { loose.AddRange(Races(v).Select(r => (Of(r.At), "rc"))); loose.AddRange(Crashes(v).Select(r => (Math.Min(Of(r.At), wide - 11), "boom"))); }
        }
        else
        {
            double end = wide; for (int i = x.Count - 1; i >= 0; i--) { if (x[i].Left + x[i].All > end) x[i] = x[i] with { Left = Math.Max(0, end - x[i].All) }; end = x[i].Left - Gap; }
        }

        bool here = visits.Any(v => v.Here); int n = RaceRun.Races(visits.SelectMany(Races)), broke = visits.Sum(v => Crashes(v).Count()); var name = Draw.Name(p);
        string[] said = [.. visits.Take(visits.Count > 5 ? 4 : 5).Select(v => $"{Say.Time(v.At)}, {Say.Minutes(v.Minutes)} on {v.Model}"), .. visits.Count > 5 ? new[] { $"{Say.Word(visits.Count - 4)} more visits" } : [], n > 0 ? Say.Races(n) : "No race", .. broke > 0 ? new[] { "The game crashed" + (broke > 1 ? " " + Say.Times(broke) : "") } : []];
        return new(here, visits.Max(v => v.Last), Markup.Of($"<a class=\"tl-r\" href=\"{d.Ask with { Id = $"{p.Key}@{Span.Key1(day)}" }}\" data-k=\"tl-{p.Key}\" {Draw.Tip([name, .. said])} aria-label=\"{name}: {string.Join("; ", said)}\"><span class=\"who\">{Draw.Face(p, 22, flag: false, dot: here)}<span class=\"nm\">{name}</span></span><span class=\"tl-x\">{x.Select(v => Markup.Of($"<span class=\"vis\" style=\"left:{v.Left / wide * 100}%\"><i class=\"seg{(v.Back ? "" : " new")}\" style=\"width:{v.Bar / wide * 100}cqi\"></i>{Enumerable.Repeat(Markup.Raw("<i class=\"rc\"></i>"), v.Races)}{Enumerable.Repeat(Markup.Raw("<i class=\"boom\"></i>"), v.Crashes)}</span>"))}{loose.Select(m => Markup.Of($"<span class=\"vis\" style=\"left:{m.At / wide * 100}%\"><i class=\"{m.Mark}\"></i></span>"))}</span></a>"));
    }
}
