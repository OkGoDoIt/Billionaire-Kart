using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Desk;

/// <summary>One of our apps: who plays in it, which versions are in use, and where they got it. TestFlight has a page of its own beside them, as it is one count for all of Apple's.</summary>
public static class AppPage
{
    public const string Beta = "testflight";
    const string Connect = "https://appstoreconnect.apple.com/apps/6848325808/testflight/groups/0f8ecfbf-663f-4058-9809-89cce5430beb";
    public static Markup Glyph(DeskBook b, string edition) => Glyphs.Of(b, "version", edition == "other" ? "" : BookLoader.EditionName(edition)) is { IsEmpty: false } g ? g : Glyphs.Of(b, "app", "our app");

    /// <summary>"1.0.0 (3140)", which the visits say as "iPhone 1.0.0 (3140)".</summary>
    static string? Bare(string? version) => version?[(version.IndexOf(' ') + 1)..];
    static readonly Comparer<string> ByNumber = Comparer<string>.Create((a, b) =>
    {
        static int[] N(string s) => [.. System.Text.RegularExpressions.Regex.Matches(s, "\\d+").Select(m => int.TryParse(m.Value, out int n) ? n : int.MaxValue)];
        var (x, y) = (N(a), N(b)); for (int i = 0; i < Math.Min(x.Length, y.Length); i++) if (x[i] != y[i]) return x[i].CompareTo(y[i]); return x.Length != y.Length ? x.Length.CompareTo(y.Length) : string.CompareOrdinal(a, b);
    });
    public static string? Newest(Group g) => g.People.SelectMany(s => s.Visits).Select(x => Bare(x.Version)).OfType<string>().Distinct().Order(ByNumber).LastOrDefault();

    public static Page? Of(View v, string id)
    {
        if (id == Beta) return TestFlight(v); var all = v.Book.Keep("editions", () => v.Book.Visits.SelectMany(x => Dims.Values(Dims.All["ours"], x)).ToHashSet()); if (!all.Contains(id)) return null;
        var g = GrowthPlace.ByApp.One(v, id); var name = Dims.OurApp(id); int races = g.People.Sum(s => s.Races);
        return new(name, GrowthParts.Head("Our apps", name) + GrowthParts.Lead(v, g, "played in it") + GrowthParts.Body(GrowthParts.HowFar(v, g), GrowthParts.EachDay(v, g), races > 0 ? GrowthParts.Section("Races", Markup.Of($"<p class=\"big\"><a class=\"lk\" href=\"{v.Ask.Go(Place.Racing, "all", v.F.Where(f => f.Key != "ours").Append(new("ours", id)))}\">{Say.Races(races)}</a></p>")) : Markup.Empty, Versions(v, g),
            GrowthParts.Told(v, g, "Got it from", "got", 1), GrowthParts.Who(v, g), GrowthParts.Told(v, g, "Played on", "model"), GrowthParts.Told(v, g, "Where they are", "where")));
    }

    /// <summary>The newest first. Somebody who updated was on two of them, and is on one now.</summary>
    static Markup Versions(View v, Group g)
    {
        var used = g.People.SelectMany(s => s.Visits.Where(x => x.Version != null).Select(x => (s.P, V: x))).GroupBy(x => x.V.Version!).OrderByDescending(x => Bare(x.Key)!, ByNumber).ToList(); if (used.Count == 0) return Markup.Empty; const int most = 12;
        var now = g.People.Select(s => s.Visits.MaxBy(x => x.At)!.Version).OfType<string>().CountBy(x => x).ToDictionary();
        return GrowthParts.Section("Versions", Markup.Of($"<table class=\"tb versions\"><thead><tr><th scope=\"col\">Version</th><th scope=\"col\">People</th><th scope=\"col\">On it now</th><th scope=\"col\">Last used</th></tr></thead><tbody>{used.Take(most).Select(x => Markup.Of($"<tr><td><a class=\"lk\" href=\"{GrowthParts.Folk(v, g, ("version", x.Key))}\">{Bare(x.Key)}</a></td><td>{Say.Num(x.Select(y => y.P).Distinct().Count())}</td><td>{Say.Num(now.GetValueOrDefault(x.Key))}</td><td>{Say.DayName(x.Max(y => y.V.Last))}</td></tr>"))}</tbody></table>{(used.Count > most ? Markup.Of($"<p class=\"m s\">And {Say.Num(used.Count - most)} older ones</p>") : null)}"));
    }

    // ---- TestFlight ----
    /// <summary>What App Store Connect said at the end of each day, or nothing for a day without a check.</summary>
    public sealed record Counts(IReadOnlyList<(DateOnly Day, int SignedUp, int Installed)> Days);
    public static void Prepare() => Preparations.Add(async d =>
    {
        if (d.Ask is not { Place: Place.Growth, List: "apps", Id: Beta } || d.Book.Beta == null) return;
        var all = await d.Get<KartDb>().TestFlightSnapshots.AsNoTracking().OrderBy(s => s.CheckedAt).Select(s => new { s.CheckedAt, s.SignedUp, s.Installed }).ToListAsync();
        d.Put(new Counts([.. all.GroupBy(s => DeskClock.Day(s.CheckedAt)).Select(g => (g.Key, g.Last().SignedUp, g.Last().Installed))]));
    });

    static Page TestFlight(View v)
    {
        var d = v.Screen; var open = Markup.Of($"<a class=\"btn\" href=\"{Connect}\" target=\"_blank\" rel=\"noopener\">App Store Connect</a>"); var head = GrowthParts.Head("Our apps", "TestFlight", open);
        var people = v.Scope.Rows(From.Visits).Cast<Visit>().Where(x => x.Beta).ToList(); var g = Group.Of(new("beta", _ => f => (f as Visit ?? f.V)?.Beta == true), v, "yes", people);
        var who = g.People.Count == 0 ? GrowthParts.Section("Who played", Markup.Of($"<p class=\"big m\">Nobody{v.Phrase()}{(v.Span.IsAll ? " yet" : v.When)}</p>")) : GrowthParts.HowFar(v, g) + GrowthParts.Who(v, g);
        if (v.Book.Beta is not { } b) return new("TestFlight", head + Markup.Of($"<p class=\"lead\"><b>TestFlight was never checked.</b> The numbers come once your Mac has asked App Store Connect.</p>") + GrowthParts.Body(who));

        bool old = b.CheckedAt < DeskClock.Now.AddDays(-2); int limit = Math.Min(b.LinkLimit ?? TestFlightSnapshot.ExternalLimit, TestFlightSnapshot.ExternalLimit);
        var lead = Markup.Of($"<p class=\"lead\"><b>{Say.People(b.SignedUp)} signed up, and {(b.Installed == 0 ? "none" : b.Installed == b.SignedUp ? b.SignedUp == 1 ? "they" : "all" : Say.Num(b.Installed))} installed it.</b>{(b.Pending > 0 ? $" {Say.Cap(Say.Word(b.Pending))} {(b.Pending == 1 ? "is" : "are")} invited and {(b.Pending == 1 ? "has" : "have")} not answered." : "")}</p>");
        var link = Markup.Of($"<p class=\"big\"><b>{(b.LinkEnabled ? b.Remaining == 0 ? "Full" : "On" : "Off")}</b></p><p class=\"m\">{Say.People(b.ViaLink)} signed up by it, and {(b.InstalledViaLink > 0 ? Say.Num(b.InstalledViaLink) : "none")} installed it. {(b.Remaining == 1 ? "1 place is" : $"{(b.Remaining == 0 ? "No" : Say.Num(b.Remaining))} places are")} left of {Say.Num(limit)}.</p>");
        return new("TestFlight", head + lead + GrowthParts.Body(OverTime(d), GrowthParts.Section("Public link", link), GrowthParts.Section("Checked", Markup.Of($"<p class=\"big\">{(old ? Markup.Of($"<b>Not since {Say.WhenFull(b.CheckedAt)}</b>") : Markup.Of($"{Say.WhenFull(b.CheckedAt)}"))}</p>")), who));
    }

    /// <summary>Those who installed it, and above them those who only signed up.</summary>
    static Markup OverTime(Screen d)
    {
        if (d.Ready<Counts>() is not { Days: { Count: > 1 } days }) return Markup.Empty; var by = days.ToDictionary(x => x.Day); var from = days[0].Day; int count = DeskClock.Today.DayNumber - from.DayNumber + 1; int step = count > 100 ? 7 : 1;
        // a week is said by its last check
        var slots = Enumerable.Range(0, (count + step - 1) / step).Select(i =>
        {
            var first = from.AddDays(i * step); var last = Enumerable.Range(0, step).Select(k => first.AddDays(k)).Where(by.ContainsKey).Select(k => by[k]).LastOrDefault(); bool any = last.Day != default;
            return new Slot(Dims.Day(first), any ? (step == 1 ? Say.DayName(first) : "Week of " + Say.Date(first)) : $"{Say.DayName(first)}, not checked", any ? Figure.Count(last.SignedUp) : new(null, 0), []) { Parts = [new("back", "Installed", Figure.Count(last.Installed), []), new("new", "Not installed", Figure.Count(last.SignedUp - last.Installed), [])] };
        }).ToList();
        var c = new Counted(new("signed", "Signed up", From.Everything, Unit.Count, _ => default), Dims.All[step == 1 ? "day" : "week"], Dims.All["back"], Figure.Count(days[^1].SignedUp), [], slots, [new("back", "Installed", default, []), new("new", "Signed up, not installed", default, [])]);
        return GrowthParts.Section("Over time", Charts.Columns(c, GrowthParts.Wide(d), new(_ => null), height: 104));
    }
}
