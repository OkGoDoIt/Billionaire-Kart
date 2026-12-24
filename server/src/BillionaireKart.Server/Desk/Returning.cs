using static BillionaireKart.Server.Desk.Pictures;

namespace BillionaireKart.Server.Desk;

/// <summary>Of the people who first played on a day, or in a week when the period is long, how many played again so many days or weeks later. What has not
/// happened yet is left blank, and what is still going on is only an outline and not in the sum.</summary>
public static class Returning
{
    /// <summary>Those who began together, and the days on which each of them has come back, as far as the filters let it be seen.</summary>
    sealed record Cohort(DateOnly From, IReadOnlyList<(Person P, IReadOnlySet<DateOnly> Days)> People);
    readonly record struct Cell(int Hit, int Of, bool Over);
    /// <param name="Step">1 for days, 7 for weeks.</param>
    sealed record Table(int Step, List<Cohort> Rows)
    {
        public int All { get; } = Rows.Sum(r => r.People.Count);
        public int Back { get; } = Rows.Sum(BackOf);
    }
    static int BackOf(Cohort c) => c.People.Count(x => x.Days.Count > 0);

    static Table Of(View v) => v.Book.Keep("return:" + KeyOf(v), () =>
    {
        // the period says who began in it; what they did later counts whenever it was
        var ever = v.Scope with { Span = Span.All }; var rows = ever.Rows(From.Visits).Where(r => r.P!.FirstPlayed is { } f && v.Span.Has(f)).GroupBy(r => r.P!).Select(g => (P: g.Key, Days: (IReadOnlySet<DateOnly>)g.Cast<Visit>().Where(x => x.Back).SelectMany(ever.DaysOf).ToHashSet())).ToList();
        if (rows.Count == 0) return new Table(1, []);
        DateOnly from = v.Span.From is { } f && f > v.Book.Begins ? f : v.Book.Begins, to = v.Span.To is { } t && t < DeskClock.Today ? t : DeskClock.Today; int step = to.DayNumber - from.DayNumber > 21 ? 7 : 1;
        DateOnly Key(DateOnly d) => step == 7 ? Dims.Monday(d) : d; var by = rows.GroupBy(r => Key(r.P.FirstPlayed!.Value)).ToDictionary(g => g.Key, g => g.ToList()); var all = new List<Cohort>();
        for (var d = by.Keys.Max(); d >= by.Keys.Min(); d = d.AddDays(-step)) all.Add(new(d, by.GetValueOrDefault(d) ?? []));
        return new(step, all);
    });

    /// <summary>How many of them played on the day, or in the week, so many after their first. Week 0 is another day of the first week. Null when it has not begun.</summary>
    static Cell? At(Table t, Cohort c, int n)
    {
        var from = c.From.AddDays(n * t.Step); var to = from.AddDays(t.Step - 1); if (from > DeskClock.Today || c.People.Count == 0) return null;
        return new(c.People.Count(x => x.Days.Any(d => d >= from && d <= to)), c.People.Count, to < DeskClock.Today);
    }

    public static Markup Says(View v) { var t = Of(v); return t.All == 0 ? Markup.Of($"{Nothing}") : Markup.Of($"<b>{Say.Num(t.Back)}</b> of {Say.Num(t.All)} came back"); }

    public static Markup Small(View v)
    {
        var t = Of(v); var rows = t.Rows.Take(8).Reverse().ToList(); if (rows.Count == 0) return Thumb([]); int n = Math.Max(6, rows.Count); double w = 88.0 / 8, h = 34.0 / n; int first = t.Step == 7 ? 0 : 1;
        return Thumb(rows.SelectMany((c, y) => Enumerable.Range(0, 8).Select(x => At(t, c, x + first) is { } a ? Box(x * w, y * h, w - 1.2, h - 1.2, a.Hit > 0 ? "var(--accent)" : "var(--base)", a.Hit > 0 ? .2 + .8 * Math.Min(1, 2.0 * a.Hit / a.Of) : .35) : Markup.Empty)));
    }

    static string Later(Table t, Cohort c, int n)
    {
        var from = c.From.AddDays(n * t.Step); bool now = from.AddDays(t.Step - 1) >= DeskClock.Today;
        return t.Step == 1 ? $"{(n == 1 ? "the next day" : $"{Say.Num(n)} days later")}, {Say.OnDay(from)}{(now ? " so far" : "")}" : $"{(n == 0 ? "on another day of that week" : n == 1 ? "the week after" : $"{Say.Num(n)} weeks later")}{(n == 0 ? "" : $", in the week of {Say.Date(from)}")}{(now ? " so far" : "")}";
    }

    public static Markup Large(View v)
    {
        var t = Of(v); if (t.All == 0) return None(v, "Nobody began then.", "Nobody has played yet.");
        int most = (DeskClock.Today.DayNumber - t.Rows[^1].From.DayNumber) / t.Step - (t.Step == 7 ? 0 : 1) + 1; if (most < 1) return Markup.Of($"<div class=\"none-here x-none\"><h2>Nobody can have come back yet.</h2><p>{Say.People(t.All)} first played today.</p></div>");
        bool weeks = t.Step == 7, slim = v.Room.Sheet < 500; int first = weeks ? 0 : 1, label = slim ? weeks ? 60 : 74 : weeks ? 118 : 104, count = slim ? 46 : 64;
        // as many as have room for what is written in them, the headings above them, and the gaps
        int Room(int n) => t.Rows.SelectMany(c => Enumerable.Range(first, n).Select(x => At(t, c, x))).OfType<Cell>().Append(new(0, 0, true)).Max(c => Wide.Figure(Shown(c.Hit, c.Of), 13)) + 6; int n = Math.Min(most, 14); while (n > 1 && n * Math.Max(slim ? 42 : 44, Room(n)) > v.Room.Sheet - label - 2 * count - 2) n--; var cols = Enumerable.Range(first, n).ToList();
        var known = t.Rows.SelectMany(c => cols.Select(x => At(t, c, x))).OfType<Cell>().ToList(); double top = Math.Max(.01, known.Where(c => c.Of > 4).Select(c => (double)c.Hit / c.Of).DefaultIfEmpty(1).Max());
        string Shown(int hit, int of) => hit == 0 ? "0" : Say.Share(hit, of) is { Length: > 0 } s ? s : $"{Say.Num(hit)} of {Say.Num(of)}";
        Markup Draw1(Cell? cell, string tip, string who, Ask? to)
        {
            if (cell is not { Of: > 0 } c) return Markup.Raw("<td><span class=\"yet\"></span></td>"); var said = $"{Say.Num(c.Hit)} of {Say.Num(c.Of)} came back {tip}"; if (c.Hit == 0) return Markup.Of($"<td><span class=\"nil {(c.Over ? "" : "part")}\" {Draw.Tip(who, said)}>0</span></td>");
            double a = Math.Min(1, (double)c.Hit / c.Of / top); var inner = Shown(c.Hit, c.Of); var attrs = Markup.Of($"style=\"--a:{N(.1 + a * .9)}\" {Draw.Tip(who, said)}");
            return to == null ? Markup.Of($"<td><span class=\"rt\" tabindex=\"0\" {attrs}>{inner}</span></td>") : Markup.Of($"<td><a class=\"{(c.Over ? "" : "part")}\" href=\"{to}\" {attrs} aria-label=\"{who}: {said}\">{inner}</a></td>");
        }
        // how far somebody got would be asked again of that day alone
        bool leads = v["far"] == null && v["ever"] == null;
        string Head(int x) => weeks ? x == 0 ? "Same week" : $"Week {x}" : x == 1 ? "Next day" : $"Day {x}";
        // in the sum are only those whose day is over
        Cell? Sum(int x) { var all = t.Rows.Select(c => At(t, c, x)).OfType<Cell>().Where(c => c.Over).ToList(); return all.Count == 0 ? null : new(all.Sum(c => c.Hit), all.Sum(c => c.Of), true); }
        // a week that the period cuts is only of those who began in the part of it that is in the period
        Ask New(Cohort c) { var part = Board.Days(v.Span, weeks ? "week" : "day", Dims.Day(c.From)); return People(v, weeks && part == Span.Key2(c.From, c.From.AddDays(6)) ? ("first", Dims.Day(c.From)) : ("began", part)) with { In = null }; }
        Ask Then(Cohort c, int x) { var from = c.From.AddDays(x * t.Step); return New(c).With("back", "back") with { In = Span.Key2(from, from.AddDays(t.Step - 1)) }; }
        Markup Row(Cohort c)
        {
            var name = weeks ? slim ? Say.Date(c.From) : "Week of " + Say.Date(c.From) : Say.DayName(c.From); int back = BackOf(c);
            if (c.People.Count == 0) return Markup.Of($"<tr><th scope=\"row\" class=\"m\">{name}</th><td class=\"n m\">0</td><td></td>{cols.Select(_ => Markup.Raw("<td></td>"))}</tr>");
            return Markup.Of($"<tr><th scope=\"row\"><a class=\"lk\" href=\"{New(c)}\">{name}</a></th><td class=\"n\">{Say.Num(c.People.Count)}</td><td class=\"n\">{(back > 0 && leads ? Markup.Of($"<a class=\"plain\" href=\"{New(c).With("back", "back")}\" aria-label=\"{name}: {Say.Num(back)} came back\">{Say.Num(back)}</a>") : back > 0 ? Markup.Of($"{Say.Num(back)}") : Markup.Raw("<i>0</i>"))}</td>{cols.Select(x => Draw1(At(t, c, x), Later(t, c, x), $"First here {(weeks ? "in the week of " + Say.Date(c.From) : Say.OnDay(c.From))}", leads ? Then(c, x) : null))}</tr>");
        }
        var everybody = Markup.Of($"<a class=\"lk\" href=\"{(v.Span.IsAll ? People(v) : People(v, ("began", v.Span.Key)) with { In = null })}\">{(slim ? "All" : "Everybody")}</a>");
        return Markup.Of($"""
            <div class="gr-w ret"><table class="gr"><colgroup><col style="width:{label}px"><col style="width:{count}px"><col style="width:{count}px">{cols.Select(_ => Markup.Raw("<col>"))}</colgroup>
            <thead><tr><th scope="col">First played</th><th scope="col">People</th><th scope="col">Came back</th>{cols.Select(x => Markup.Of($"<th scope=\"col\">{Head(x)}</th>"))}</tr></thead>
            <tbody><tr class="sum"><th scope="row">{everybody}</th><td class="n">{Say.Num(t.All)}</td><td class="n">{Say.Num(t.Back)}</td>{cols.Select(x => Draw1(Sum(x), weeks ? x == 0 ? "on another day of their first week" : x == 1 ? "the week after" : $"{x} weeks later" : x == 1 ? "the next day" : $"{x} days later", "Everybody", null))}</tr>{t.Rows.Select(Row)}</tbody></table></div>{(known.Exists(c => !c.Over) ? Markup.Raw("<div class=\"key\"><span><i class=\"sq part\"></i>Not over yet</span></div>") : null)}
            """);
    }
}
