using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Problems;
using BillionaireKart.Server.Settings;

namespace BillionaireKart.Server.Desk;

/// <summary>What waits for the owner, the newest first: problems that matter, and pairs who may be one person. It is only ever here, and never on the first page.</summary>
public static class TodoPlace
{
    /// <param name="At">When it came up.</param>
    sealed record Need(string Id, DateTimeOffset At, Trouble? Problem, Likeness? Pair, Person A, Person B);

    public static readonly IReadOnlyList<DeskList> Lists =
    [
        new(Place.Todo, "all", "To do", Kind.Todo) { Timeless = true, Hint = "", Empty = "Nothing to do.", Calm = true, Gather = Gather, Sheet = Sheet, Instead = Instead },
    ];

    static IReadOnlyList<Need> All(Screen d) => d.Book.Keep($"todo:{d.Ask.You}", () =>
    {
        var b = d.Book; var all = Matter(b, d.Settings, d.Ask.You).Select(p => new Need("p" + p.Id, p.ReopenedAt ?? p.Arrived, p, null, null!, null!)).ToList();
        foreach (var t in b.Alike)
        {
            var (x, y) = (t.A, t.B);
            var (first, second) = x.You || !y.You && x.First <= y.First ? (x, y) : (y, x);   // the one who was here first is asked about first
            all.Add(new($"{first.Key}_{second.Key}", x.First > y.First ? x.First : y.First, null, t.Like, first, second));
        }
        return (IReadOnlyList<Need>)[.. all.OrderByDescending(n => n.At).ThenBy(n => n.Id, StringComparer.Ordinal)];
    });

    // ---- which problems ----
    static int People(IEnumerable<Report> reports) { var r = reports.ToList(); return r.Select(x => x.P).OfType<Person>().Distinct().Count() + r.Count(x => x.P == null); }
    static int Visits(IEnumerable<Report> reports) { var r = reports.ToList(); return r.Select(x => x.V).OfType<Visit>().Distinct().Count() + r.Count(x => x.V == null); }
    /// <summary>
    /// The open problems that matter, by the limits in the settings, as the host's watch has them (ProblemBook.StateAsync). One that hit several people on several visits in the last week, and any that is
    /// back after it was fixed. A new one that kept somebody from playing is here from the first time, as one line. A page that was never heard of again may only have been closed,
    /// so those are here only while there are too many of them.
    /// </summary>
    static IEnumerable<Trouble> Matter(DeskBook b, KartSettings s, bool you)
    {
        var now = DeskClock.Now; bool Counts(Report r) => you || r.P?.You != true;
        // the two rates: from the last day, or from the last week while a day has too few visits
        List<Visit> Seen(int days) => [.. b.Visits.Where(v => v.Opened && v.At >= now.AddDays(-days) && (you || !v.P!.You))];
        var since = now.AddDays(-1); var seen = Seen(1); if (seen.Count < s.ProblemMinVisits) { seen = Seen(7); since = now.AddDays(-7); }
        bool Over(Func<Report, bool> what, double limit) { var hit = seen.Where(v => v.Reports.Any(what)).ToList(); return seen.Count >= s.ProblemMinVisits && hit.Count >= s.ProblemMinHitVisits && hit.Select(v => v.P).Distinct().Count() >= s.ProblemMinHitPeople && 100.0 * hit.Count / seen.Count > limit; }
        bool crashing = Over(r => r.Crash, 100 - s.ProblemCrashFreePercent), vanishing = Over(r => r.Problem.Kind == ProblemKind.Vanished, s.ProblemVanishedPercent);
        foreach (var p in b.Problems)
        {
            if (!p.Open) continue; var all = p.Reports.Where(Counts).ToList(); if (all.Count == 0) continue;
            if (p.Kind == ProblemKind.Vanished) { if (vanishing && all.Any(r => r.At >= since)) yield return p; continue; }
            var week = all.Where(r => r.At >= now.AddDays(-7)).ToList(); bool stops = p.Kind is ProblemKind.Crash or ProblemKind.Start;
            if (Visits(week) >= s.ProblemMinHitVisits && People(week) >= s.ProblemMinHitPeople || p.ReopenedAt != null || stops && p.Arrived >= now.AddHours(-s.ProblemNewHours) && People(all) >= s.ProblemNewPeople || crashing && p.Kind == ProblemKind.Crash && all.Any(r => r.At >= since)) yield return p;
        }
    }

    // ---- the list ----
    static Gathered Gather(View v)
    {
        var d = v.Screen; var all = All(d); int n = all.Count;
        return new(n == 0 ? Markup.Empty : Markup.Of($"<b>{Say.Cap(Say.Word(n))} {(n == 1 ? "thing" : "things")} for when you have time.</b>{(d.Book.AlikeLater is > 0 and var later ? $" {Say.Many(later, "more pair")} after them." : "")}"), [.. all.Select(x => new Item(x.Id, null, () => Row(d, x)) { Own = true })], n);
    }
    static Markup Row(Screen d, Need n)
    {
        bool open = Shell.Picked(d) == n.Id; var with = With(n); var back = open ? After(d, n.Id) : null;
        var (icon, title, more, yes, no) = n.Problem is { } p ? (Draw.Icon("problems"), p.Title, Where(p, d.Ask.You), ("fixed", "Mark fixed"), ("aside", "Put aside")) : (Draw.Icon("people"), Question(n), Best(n.Pair!), ("same", "Same person"), ("apart", "Two people"));
        return Markup.Of($"""
            <div class="need" id="r-{n.Id}" data-id="{n.Id}" data-cur="{(open ? "true" : "false")}"><span class="mk {(n.Problem == null ? "ok" : "")}">{icon}</span><div><a class="nm" href="{d.Ask with { Id = n.Id }}" data-k="r-{n.Id}"{(open ? Markup.Raw(" aria-current=\"true\"") : null)}>{title}</a><p class="sb">{more}</p>
            <div class="does">{Acts.Button(d, yes.Item1, yes.Item2, with, sure: n.Problem == null ? PeopleActs.SureSame(d.Book, n.A, n.B) : null, key: n.Id, back: back)}{Acts.Button(d, no.Item1, no.Item2, with, key: n.Id, back: back)}</div></div></div>
            """);
    }
    static Dictionary<string, string> With(Need n) => n.Problem is { } p ? new() { ["id"] = p.Id.ToString(System.Globalization.CultureInfo.InvariantCulture) } : new() { ["a"] = n.A.Key, ["b"] = n.B.Key };
    /// <summary>"2 people since Dec 21, on iPhone 16 and iPhone 13".</summary>
    static string Where(Trouble p, bool you)
    {
        var all = p.Reports.Where(r => you || r.P?.You != true).ToList(); int people = People(all); var on = all.Where(r => r.Model.Length > 0).GroupBy(r => r.Model).OrderByDescending(g => g.Count()).Select(g => g.Key).ToList();
        return $"{(p.ReopenedAt != null ? "Back after it was fixed. " : "")}{Say.People(people)}{(all.Count > people ? $", {Say.Times(all.Count)}" : "")} since {Say.Date(all[0].At)}{(on.Count > 0 ? ", on " + Say.List(on.Count > 3 ? [.. on.Take(3), $"{on.Count - 3} more"] : on) : "")}";
    }
    static string Question(Need n) => n.A.You ? $"Is {n.B.Name} you?" : $"Are {n.A.Name} and {n.B.Name} the same person?";
    /// <summary>What speaks for it most.</summary>
    static string Best(Likeness l) => l.Reasons.OrderBy(r => r.StartsWith("Left ", StringComparison.Ordinal) ? 0 : r.StartsWith("Both came", StringComparison.Ordinal) ? 1 : r.StartsWith("The same internet", StringComparison.Ordinal) ? 2 : r.StartsWith("Both on ", StringComparison.Ordinal) || r.StartsWith("Both in ", StringComparison.Ordinal) ? 3 : 4).First();

    /// <summary>The same as a sentence of its own.</summary>
    static string Whole(string r) => (r.StartsWith("The same ", StringComparison.Ordinal) ? "Both have t" + r[1..] : r.StartsWith("Left ", StringComparison.Ordinal) ? "One l" + r[1..] : r) + ".";

    // ---- what comes next ----
    /// <summary>Once this one is dealt with, the one below it takes its place, or the one above at the end of the list.</summary>
    static Ask After(Screen d, string id)
    {
        var all = All(d); int at = all.TakeWhile(n => n.Id != id).Count(); var next = at + 1 < all.Count ? all[at + 1] : at > 0 && at < all.Count ? all[at - 1] : null;
        return d.Ask with { Id = d.Ask.Id == null ? null : next?.Id };
    }
    /// <summary>The same for what was dealt with on the right side: a problem is still known by its number then, and so is when it came up.</summary>
    static Ask? Instead(View v, string id)
    {
        var d = v.Screen; var all = All(d); if (all.Any(n => n.Id == id)) return null;
        if (ProblemOf(d.Book, id) is { } p) return p.Open ? null : d.Ask with { Id = (all.FirstOrDefault(n => n.At <= (p.ReopenedAt ?? p.Arrived)) ?? all.LastOrDefault())?.Id };
        return id.Contains('_') ? d.Ask with { Id = all.FirstOrDefault()?.Id } : null;
    }
    static Trouble? ProblemOf(DeskBook b, string id) => id.StartsWith('p') && long.TryParse(id[1..], out var n) ? b.Problems.FirstOrDefault(p => p.Id == n) : null;

    // ---- the right side ----
    static Page? Sheet(View v, string id)
    {
        var d = v.Screen; if (All(d).FirstOrDefault(n => n.Id == id) is { Pair: not null } pair) return new(Question(pair), Pair(d, pair));
        if (ProblemOf(d.Book, id) is not { } p) return null;
        var list = Desk.Lists.Of(Place.Problems, "current");
        return list.Sheet?.Invoke(d.Bare(list, "all"), id) ?? new(p.Title, Markup.Of($"<div class=\"gone\"><h1><a class=\"lk\" href=\"{d.To(p)}\">{p.Title}</a></h1></div>"));
    }

    /// <summary>Both of them beside each other, with what speaks for it.</summary>
    static Markup Pair(Screen d, Need n)
    {
        Person[] two = [n.A, n.B]; var back = After(d, n.Id); var why = n.Pair!.Reasons.Select(Whole);
        Markup Line(string name, Func<Person, Markup> of) => Markup.Of($"<tr><th scope=\"row\">{name}</th>{two.Select(p => Markup.Of($"<td>{of(p)}</td>"))}</tr>");
        static Markup T(string s) => Markup.Of($"{s}");
        static Markup Device(Device x) => Markup.Of($"<p>{x.Label}, {x.App}{(x.System != null ? Markup.Of($"<br><span class=\"m s\">{x.System}</span>") : null)}</p>");
        static Markup Devices(Person p) => Markup.Of($"{p.Devices.Take(3).Select(Device)}{(p.Devices.Count > 3 ? Markup.Of($"<p class=\"m\">{Say.Num(p.Devices.Count - 3)} more</p>") : null)}");
        return Markup.Of($"""
            <h1 class="set-h">{(n.A.You ? "Is this you?" : "Is this the same person?")}</h1><p class="set-t">{string.Join(' ', why)}</p>
            <div class="acts">{Acts.Button(d, "same", n.A.You ? "Yes, me" : "Same person", With(n), "btn go", PeopleActs.SureSame(d.Book, n.A, n.B), key: "sheet", back: back)}{Acts.Button(d, "apart", n.A.You ? "Somebody else" : "Two people", With(n), key: "sheet", back: back)}</div>
            <table class="tb pairs"><thead><tr><td></td>{two.Select(p => Markup.Of($"<th scope=\"col\"><a href=\"{d.To(p)}\">{Draw.Face(p, 44)}<span><span class=\"nm\">{Draw.Name(p)}</span>{Draw.Star(p)}{Draw.Tags(p)}</span></a></th>"))}</tr></thead><tbody>
            {Line("Plays from", p => T(p.Now?.Full is { Length: > 0 } s ? s : "Not known"))}{Line("On", Devices)}{Line("First here", p => T(Say.WhenFull(p.First)))}{Line("Last here", p => T(p.Here ? "Here now" : Say.WhenFull(p.Last)))}
            {Line("Visits", p => T(Say.Num(p.Visits.Count)))}{Line("Races", p => T(p.Raced == 0 ? "None" : Say.Num(p.Raced)))}{Line("Came from", p => T(p.Came.Label))}
            {(two.Any(p => p.Online.Count > 0) ? Line("Online name", p => T(p.Online.Count > 0 ? Say.List(p.Online.Select(o => o.Name)) : "None")) : null)}</tbody></table>
            """);
    }
}
