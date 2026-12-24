using System.Globalization;
using BillionaireKart.Server.Analytics;

namespace BillionaireKart.Server.Desk;

/// <summary>Two people: how they know each other, and every race and room they were in together.</summary>
public static class PairPage
{
    public static Ask To(Screen d, Person a, Person b) => d.Ask.Go(Place.People, "all", id: $"{a.Key}+{b.Key}") with { In = null, You = d.Ask.You || a.You || b.You };

    /// <summary>The races both were in, and on how many days.</summary>
    public static (int Races, int Days) Raced(Person a, Person b) { var all = Meets(a, b); return (all.Count, all.Select(m => m.Day).Distinct().Count()); }
    /// <summary>"8 races on 4 days", or "together on 2 days" where they were only in the same rooms. The same words wherever two people are said.</summary>
    /// <param name="with">What makes clear that the races are of both, where only one of them is named.</param>
    public static string? Shared(Person a, Person b, string with = "")
    {
        var (races, days) = Raced(a, b); return races > 0 ? $"{Say.Races(races)}{with} on {Say.Many(days, "day")}" : a.Bonds.Find(x => x.Who == b) is { Together: true } t ? $"together on {Say.Many(Math.Max(1, t.Tie.Days), "day")}" : null;
    }
    static List<Meet> Meets(Person a, Person b) => [.. a.Races.Select(r => r.Meet).OfType<Meet>().Where(m => m.Runs.Any(r => r.P == b)).Distinct().OrderByDescending(m => m.At)];

    /// <summary>A time in one room with each other.</summary>
    sealed record Time(DateTimeOffset From, DateTimeOffset To, bool Public, int Others) { public double Minutes => Math.Max(0, (To - From).TotalMinutes); }

    public static Page Of(View v, string idA, string idB)
    {
        var d = v.Screen; if (v.Book.Find(idA) is not { } a || v.Book.Find(idB) is not { } b) return Page.Gone("One of them is not here any more.");
        if (a == b) return new(Draw.Name(a), Markup.Of($"<div class=\"gone\"><h1>These two are one person now.</h1><p class=\"acts\"><a class=\"btn\" href=\"{d.To(a)}\">Open {(a.You ? "your page" : a.Name)}</a></p></div>"));
        if (a.You) (a, b) = (b, a);   // "Priya and you"
        string A = Draw.Name(a), B = Draw.Name(b, false); var tie = a.Bonds.FirstOrDefault(x => x.Who == b)?.Tie; var times = Times(a, b);
        var meets = Meets(a, b);
        return new($"{A} and {B}", Markup.Of($"""
            <div class="hd two-up"><div class="duo">{Draw.Face(a, 60, flag: false, dot: false)}{Draw.Face(b, 60, flag: false, dot: false)}</div><div><h1><a href="{d.To(a)}">{A}</a> and <a href="{d.To(b)}">{B}</a></h1>{(b.By == a || a.By == b || meets.Count > 0 || tie is { Real: true } ? Markup.Of($"<p class=\"un\">{Since(a, b, tie)}</p>") : null)}</div></div>
            <p class="lead">{Lead(a, b, tie, meets, times)}</p>
            <div class="secs">{PersonPage.Sec("Who was ahead", Ahead(a, b, meets))}{PersonPage.Sec("Races", Races(d, a, b, meets))}{PersonPage.Sec("Rooms", Rooms(times))}{PersonPage.Sec("Both know", Both(d, a, b))}{PersonPage.Sec("Between them", Between(d, a, b, tie))}</div>
            """));
    }

    static string Since(Person a, Person b, Tie? t)
    {
        var (by, who) = b.By == a ? (a, b) : a.By == b ? (b, a) : (null, null);
        if (by != null) return $"{Draw.Name(by)} brought {Draw.Name(who, false)} {who!.ByHow switch { Told.Link => "with a link", Told.Shared => "with a shared result", Told.Room => "into a room", Told.Couch => "in front of one screen", _ => "here" }} {Say.OnDay(DeskClock.Day(who.First))}";
        return t is { Real: true } && t.First < DateTimeOffset.MaxValue ? $"Met {Say.OnDay(DeskClock.Day(t.First))}" : "";
    }
    static Markup Lead(Person a, Person b, Tie? t, List<Meet> meets, List<Time> times)
    {
        double minutes = times.Sum(x => x.Minutes); var inRooms = minutes >= 1 ? $"{Say.Minutes(minutes)} in the same {(times.Count == 1 ? "room" : "rooms")}" : "";
        if (meets.Count > 0) { int days = meets.Select(m => m.Day).Distinct().Count(); bool pub = meets.All(m => m.Public); return Markup.Of($"<b>{Say.Races(meets.Count)} together{(meets.Count > 1 ? $" on {Say.Many(days, "day")}" : "")}</b>{(pub ? meets.Count == 1 ? ", in a public room" : ", all in public rooms" : "")}{(meets.Count == 1 ? $", {Say.OnDay(meets[0].Day)}" : days == 1 ? "" : $", the last {Say.OnDay(meets[0].Day)}")}{(inRooms.Length > 0 ? ", and " + inRooms : "")}."); }
        if (inRooms.Length > 0) return Markup.Of($"<b>{Say.Cap(inRooms)}</b>, and no race together.");
        if (t is { Couch: > 0 }) return Markup.Of($"<b>On one screen {Say.Times(t.Couch)}</b>, one with a phone as the controller.");
        if (t is { Real: true }) return Markup.Of($"<b>Never raced together.</b>{(t.Links > 0 ? $" One opened {Say.Many(t.Links, "link")} of the other." : "")}{(t.Challenges > 0 ? $" One took on {Say.Many(t.Challenges, "result")} of the other." : "")}");
        return t is { Maybe: true } ? Markup.Raw("<b>Never raced together.</b> They play from the same city and provider, and one came within two days of the other.") : Markup.Raw("<b>Never met in the game.</b>");
    }

    /// <summary>The times both were in a room, from what each of them has on record.</summary>
    static List<Time> Times(Person a, Person b)
    {
        var there = b.Visits.SelectMany(v => v.Stays).ToLookup(s => s.Code); var all = new List<Time>();
        foreach (var s in a.Visits.SelectMany(v => v.Stays)) foreach (var o in there[s.Code])
        {
            var from = s.From > o.From ? s.From : o.From; DateTimeOffset to = new[] { s.To ?? DeskClock.Now, o.To ?? DeskClock.Now, DeskClock.Now }.Min();
            if (to > from) all.Add(new(from, to, s.Public, s.With.Count(p => p != b)));
        }
        return [.. all.DistinctBy(t => t.From).OrderByDescending(t => t.From)];
    }

    static (RaceRun A, RaceRun B)? Runs(Meet m, Person a, Person b) => m.Runs.FirstOrDefault(r => r.P == a) is { } x && m.Runs.FirstOrDefault(r => r.P == b) is { } y ? (x, y) : null;
    static Markup Ahead(Person a, Person b, List<Meet> meets)
    {
        var both = meets.Select(m => Runs(m, a, b)).Where(r => r is { A.Place: not null, B.Place: not null }).Select(r => r!.Value.A.Place < r.Value.B.Place).ToList(); if (both.Count < 2) return Markup.Empty; int n = both.Count(x => x), o = both.Count - n;
        string Width(int part) => (100.0 * part / both.Count).ToString("0.#", CultureInfo.InvariantCulture);
        return Markup.Of($"<p class=\"big\"><b>{(n == o ? $"Each in {Say.Num(n)}" : $"{Draw.Name(n > o ? a : b)}, in {(Math.Max(n, o) == both.Count ? both.Count == 2 ? "both" : "all" : Say.Num(Math.Max(n, o)))}")}</b>{(Math.Max(n, o) == both.Count && both.Count == 2 ? " races" : $"{(Math.Max(n, o) == both.Count ? "" : " of the")} {Say.Num(both.Count)} races")} that both finished.</p><div class=\"vsb\" role=\"img\" aria-label=\"{Draw.Name(a)} {n}, {Draw.Name(b, false)} {o}\">{(n > 0 ? Markup.Of($"<i class=\"{(n >= o ? "" : "o")}\" style=\"width:{Width(n)}%\"></i>") : null)}{(o > 0 ? Markup.Of($"<i class=\"{(o > n ? "" : "o")}\" style=\"width:{Width(o)}%\"></i>") : null)}</div><div class=\"vsl\"><span>{Draw.Name(a)} <b class=\"n\">{n}</b></span><span>{Draw.Name(b)} <b class=\"n\">{o}</b></span></div>");
    }
    static Markup Races(Screen d, Person a, Person b, List<Meet> meets)
    {
        if (meets.Count == 0) return Markup.Empty;
        string Of(Person p, RaceRun r) => $"{Draw.Name(p)} {r.End switch { "finished" when r.Place is int n => Say.Ordinal(n), "finished" => "finished", "restarted" => "started over", "quit" => "gave up", "crashed" => "crashed", "going" => "is racing", _ => "left early" }}";
        Markup Row(Meet m)
        {
            var (x, y) = Runs(m, a, b)!.Value; var first = (y.Place ?? 99) < (x.Place ?? 99) ? $"{Of(b, y)}, {Of(a, x)}" : $"{Of(a, x)}, {Of(b, y)}"; int others = m.Runs.Count - 2;
            return Markup.Of($"<a class=\"rr\" href=\"{d.To(m)}\">{Draw.TrackPicture(m.Track, "tpic")}<span><span class=\"nm\">{Say.Cap(Draw.Track(m.Track))}</span><br><span class=\"m s\">{first}{(others > 0 ? $", with {Say.Many(others, "other")}" : "")}</span></span><span class=\"r m s\">{Say.When(m.At)}</span></a>");
        }
        return Markup.Of($"<div class=\"fkl\">{meets.Take(8).Select(Row)}</div>{(meets.Count > 8 ? Markup.Of($"<details class=\"in-sec\" data-k=\"f-meets\"><summary>{Say.Num(meets.Count - 8)} more{Draw.Icon("down")}</summary><div class=\"fkl\">{meets.Skip(8).Take(500).Select(Row)}</div></details>") : null)}");
    }
    static Markup Rooms(List<Time> times)
    {
        if (times.Count == 0) return Markup.Empty;
        Markup Row(Time t) => Markup.Of($"<div class=\"rr pl\"><span>{(t.Public ? "A public room" : "A friends’ room")}, {Say.Minutes(t.Minutes)}<span class=\"m s\">{(t.Others == 0 ? ", just the two" : $", with {Say.Many(t.Others, "other")}")}</span></span><span class=\"r m s\">{Say.WhenFull(t.From)}</span></div>");
        return Markup.Of($"<div class=\"fkl\">{times.Take(5).Select(Row)}</div>{(times.Count > 5 ? Markup.Of($"<details class=\"in-sec\" data-k=\"f-rooms\"><summary>{Say.Num(times.Count - 5)} more{Draw.Icon("down")}</summary><div class=\"fkl\">{times.Skip(5).Take(500).Select(Row)}</div></details>") : null)}");
    }
    static Markup Both(Screen d, Person a, Person b)
    {
        var his = a.Bonds.Where(x => x.Tie.Real).Select(x => x.Who).ToHashSet(); var all = b.Bonds.Where(x => x.Tie.Real && his.Contains(x.Who)).Select(x => x.Who).ToList();
        return all.Count == 0 ? Markup.Empty : Markup.Of($"<div class=\"folk\">{all.Take(12).Select(p => Draw.PersonRow(d, p))}</div>{(all.Count > 12 ? Markup.Of($"<p class=\"m s\">and {Say.Num(all.Count - 12)} more</p>") : null)}");
    }
    /// <summary>The shortest way from one to the other over people who know each other.</summary>
    static Markup Between(Screen d, Person a, Person b, Tie? t)
    {
        if (t is { Real: true } || d.Book.Network.Of(a.Id) is not { } x || d.Book.Network.Of(b.Id) is not { } y || d.Book.Network.Path(x, y) is not { Count: > 2 } path) return Markup.Empty;
        var way = path.Select(n => d.Book.ById.GetValueOrDefault(n.Id)).OfType<Person>().ToList(); return way.Count != path.Count ? Markup.Empty : Markup.Of($"<div class=\"folk way\">{way.Select(p => Draw.PersonRow(d, p))}</div>");
    }
}
