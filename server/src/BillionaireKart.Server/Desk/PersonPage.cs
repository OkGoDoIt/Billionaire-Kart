using System.Globalization;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Desk;

/// <summary>Everything about one person, what one wants to know first at the top: who it is and where, how much they play, since when, how often, and what they did last.
/// Then their races, whom they play with, and what went wrong. All the rest is folded up below. What is empty is not there, so somebody who came once has a short page.</summary>
public static partial class PersonPage
{
    /// <summary>The id is theirs, or one of their browsers or online names. It can go on: "@2026-12-22" puts that day first, "@visit-…" is one visit in full, and "PERSON+PERSON" is what two have to do with each other.</summary>
    public static Page? Of(View v, string id)
    {
        if (id.Contains(VisitPage.Mark, StringComparison.Ordinal)) return VisitPage.Of(v, id);
        if (id.Split('+') is [var a, var b]) return PairPage.Of(v, a, b);
        var at = id.Split('@'); if (v.Book.Find(at[0]) is not { } p) return Gone(v.Screen, at[0]);
        DateOnly? day = at.Length > 1 && Dims.DayOf(at[1]) is { } asked && p.Visits.Any(x => x.On(asked)) ? asked : null;
        return new(Draw.Name(p), Markup.Of($"{Head(v.Screen, p)}{Body(v.Screen, p, day)}"));
    }
    static Page Gone(Screen d, string id)
    {
        if (!Guid.TryParse(id, out var g) || d.Book.LeftOut.FirstOrDefault(l => l.Id == g || l.Visitor == g) is not { } left) return Page.Gone("This person is not here any more.");
        return new("Not a player", Markup.Of($"<div class=\"gone\"><h1>This is not counted as a player.</h1><p class=\"acts\"><a class=\"btn\" href=\"{NotPlayers.To(d, left)}\">See what it is</a></p></div>"));
    }

    // ---- small things that all parts use ----
    public static Markup Sec(string name, Markup? body) => body is { IsEmpty: false } ? Markup.Of($"<section class=\"sec\"><h2>{name}</h2><div>{body}</div></section>") : Markup.Empty;
    /// <summary>Folded up until it is asked for. It stays open while the page is drawn again.</summary>
    public static Markup Fold(string key, string name, int? n, Markup body) => body.IsEmpty ? body : Markup.Of($"<details data-k=\"f-{key}\"><summary>{name}{(n is int x ? Markup.Of($" <span class=\"n\">{Say.Num(x)}</span>") : null)}{Draw.Icon("down")}</summary><div class=\"in\">{body}</div></details>");
    public static string InCountry(DeskBook b, string cc) => Dims.All["where"].Say(b, cc);   // "in the United States"
    static string Low(string when) => when.StartsWith("Today", StringComparison.Ordinal) || when.StartsWith("Yesterday", StringComparison.Ordinal) || when == "Just now" ? char.ToLowerInvariant(when[0]) + when[1..] : when;
    public static string SinceDay(DateTimeOffset t) => "since " + Low(Say.DayName(t));
    public static string InApp(string app) => Dims.All["app"].Say(null!, app);
    static Ask RacesOf(Screen d, Person p) => d.Ask.Go(Place.Racing, "all", [new("who", p.Key)]) with { In = null, You = d.Ask.You || p.You };
    /// <summary>The same page with what they did on this day. A second press leads back to the last visit.</summary>
    static Ask OnDay(Screen d, Person p, DateOnly day, DateOnly? open) => d.Ask with { Id = day == open ? p.Key : $"{p.Key}@{Dims.Day(day)}" };

    // ---- who it is ----
    static Markup Head(Screen d, Person p)
    {
        var going = p.Here ? p.Visits.Where(v => v.Here).SelectMany(v => v.Races).LastOrDefault(r => r.End == "going") : null;
        var status = p.Here ? Markup.Of($"<span class=\"on\"></span><span>{(going != null ? Markup.Of($"On lap {going.Lap} of <a class=\"lk\" href=\"{d.To(going)}\">{Draw.Track(going.Track)}</a> now") : Markup.Of($"{(p.Visits.Any(v => v.Here && v.Opened) ? "Playing now" : "On the website now")}"))}</span>") : Markup.Of($"Last here {Say.Said(p.Last)}");
        var also = p.Typed.Concat(p.Online.Select(o => o.Name)).Prepend(p.You && p.NameIs != NameKind.Label ? p.Name : "").Where(n => n.Length > 0 && (p.You || !n.Equals(p.Name, StringComparison.OrdinalIgnoreCase))).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        IEnumerable<string> names = also.Count > 5 ? also.Take(4).Append($"{Say.Num(also.Count - 4)} more names") : also;
        return Markup.Of($"""
            <div class="hd up-do">{Draw.Face(p, 76, dot: false)}<div>
            <h1>{Draw.Name(p)}{Draw.Star(p)}{Draw.Tags(p)}</h1>{Naming(d, p)}
            <p class="un {(p.Here ? "on-now" : "")}">{status}</p>
            {(Where(d, p) is { IsEmpty: false } where ? Markup.Of($"<p class=\"un\">{where}&nbsp;{Draw.Flag(p.Now?.Country)}</p>") : null)}{(also.Count > 0 ? Markup.Of($"<p class=\"un m\">Also {Say.List(names)}</p>") : null)}
            {Living(d, p)}</div>
            <div class="do">{(p.You ? null : Markup.Of($"<button type=\"button\" class=\"btn\" data-show=\"naming\" data-name data-k=\"rename\">{(p.Star ? "Rename" : "Name")}</button>"))}<button type="button" class="ib" data-menu="#m-person" data-k="menu" aria-label="More actions" aria-haspopup="menu" aria-expanded="false">{Draw.Icon("more")}</button><template id="m-person">{Menu(d, p)}</template></div></div>
            """);
    }
    /// <summary>Where they are, and where they live or are most of the time, when that is somewhere else. A carrier's address says too little to go by.</summary>
    static Markup Where(Screen d, Person p)
    {
        static bool Same(string? a, string? b) => string.Equals(a, b, StringComparison.OrdinalIgnoreCase);
        string Full(string? city, string? cc) => city != null ? string.Join(", ", new[] { city, cc != null ? Countries.Name(cc) : null }.OfType<string>()) : cc != null ? InCountry(d.Book, cc)[3..] : "";
        var now = p.Now; string Since(bool abroad) => now == null ? "" : $" In {(abroad || now.City == null ? Full(now.City, now.Country) : now.City)} {SinceDay(now.From)}.";
        if (p.Home is { } home)
        {
            var lives = home.City != null || home.Country == null ? $"Lives in {Full(home.City, home.Country)}" : "Lives " + InCountry(d.Book, home.Country);
            bool there = now == null || (home.Country == null || Same(home.Country, now.Country)) && (home.City == null || now.City == null || Same(home.City, now.City)); if (there) return Markup.Of($"{lives}");
            bool abroad = !Same(home.Country, now!.Country); return Markup.Of($"{(abroad || home.City == null ? lives : "Lives in " + home.City)}.{Since(abroad || home.City == null)}");
        }
        if (now == null) return Markup.Empty;
        var most = p.Visits.Where(v => !v.Roams && (v.City != null || v.Country != null)).GroupBy(v => (v.City, v.Country)).Select(g => (g.Key, Days: g.Select(v => v.Day).Distinct().Count())).OrderByDescending(x => x.Days).ToList();
        if (most.Count < 2 || p.Days.Count < 2) return Markup.Of($"{(p.Days.Count > 1 ? "Plays from " : "")}{Full(now.City, now.Country)}");
        if (most[0].Days == most[1].Days) return Markup.Of($"{Since(true).Trim()}");
        var (city, cc) = most[0].Key; bool here = Same(city, now.City) && Same(cc, now.Country), far = !Same(cc, now.Country);
        return Markup.Of($"Mostly in {(here || far || city == null ? Full(city, cc) : city)}{(here ? "" : "." + Since(far))}");
    }

    // ---- how much, how, and with whom ----
    static Markup Body(Screen d, Person p, DateOnly? day)
    {
        bool once = p.Visits.Count == 1; var latest = p.Visits[^1]; var twins = d.Ready<More>()?.Twins ?? [];
        // one place for what they did: the last visit, or the day that is asked for, which stands below the days so that a press on one shows it there
        var did = day is { } on ? Sec(Say.DayName(on), VisitsOf(d, p, p.Visits.Where(v => v.On(on)).OrderByDescending(v => v.At).ToList())) : Sec(p.Here ? "This visit" : once ? "The visit" : "Last visit", OneVisit(d, p, latest));
        return Markup.Of($"""
            <p class="lead">{Lead(d, p)}</p>
            <div class="secs">{(p.You ? null : Sec("How they came", Markup.Of($"<p class=\"big\">{CameBy(d, p)}.</p>")))}
            {(once ? null : Sec("Days", Calendar(d, p, day)))}{did}
            {(p.Races.Count > 0 && !once ? Sec(p.Races.Count > 20 ? "Latest races" : "Races", Form(d, p)) : null)}
            {Sec(p.You ? "You play with" : "Plays with", PlaysWith(d, p))}{MayKnow(d, p, twins)}{OnePerson(d, p, twins)}
            {(once ? null : Sec("What broke", Broke(d, p)))}{Sec("Shared", Shared(d, p))}{(p.You ? Yours(d, p) : null)}
            </div><div class="folds">{(once ? null : Fold("visits", "Every visit", p.Visits.Count, Markup.Of($"<div data-hold=\"visits-{p.Key}-{p.Visits.Count}\">{Older(d, p, 0)}</div>")))}
            {ByTrack(d, p)}{Devices(d, p)}{OnlineNames(d, p)}{Places(d, p)}</div>
            """);
    }

    static Markup Lead(Screen d, Person p)
    {
        int n = p.Raced, days = p.Races.Select(r => r.Day).Distinct().Count(), wins = RaceRun.Races(p.Races.Where(r => r.Place == 1)), online = RaceRun.Races(p.Races.Where(r => r.Online)); var placed = p.Races.Where(r => r.Place != null).Select(r => r.Place!.Value).Order().ToList(); bool opened = p.Days.Count > 0;
        var bits = new List<string>();
        if (n > 0) { if (wins > 0) bits.Add(wins == n && n > 1 ? "all of them won" : n == 1 ? "won" : $"{Say.Num(wins)} won"); else if (placed.Count > 0) bits.Add(n == 1 ? $"finished {Say.Ordinal(placed[0])}" : "no win yet"); if (placed.Count > 2 && wins < n) bits.Add($"usually {Say.Ordinal((int)Math.Round(placed.Average(), MidpointRounding.AwayFromZero))}"); if (online > 0) bits.Add(n == 1 ? "online" : online == n ? "all online" : $"{Say.Num(online)} online"); }
        var races = n > 0 ? Markup.Of($"<b><a href=\"{RacesOf(d, p)}\">{Say.Races(n)}</a>{(n > 1 ? $" on {Say.Many(days, "day")}" : "")}</b>{string.Concat(bits.Select(b => ", " + b))}.") : Markup.Raw("<b>Never raced.</b>");
        // a visit is one to the game, here as in every figure; the ones that were only to the website are said apart
        int web = p.Visits.Count - p.Played, came = p.Visits.Select(v => v.Day).Distinct().Count(); string On(int on) => on > 1 ? $" on {Say.Num(on)} days" : " on one day";
        if (!opened) return Markup.Of($"<b>Only saw the website{(web > 1 ? $" {Say.Times(web)}" : "")}</b>{(web > 1 ? On(came) : "")}.");
        var time = p.Minutes >= .5 ? $", {Say.Minutes(p.Minutes).Replace(' ', '\u00a0')}{(p.Played > 1 ? " in all" : "")}" : "";
        return Markup.Of($"{races} {(p.Played == 1 ? "One visit" : $"{Say.Num(p.Played)} visits{On(p.Days.Count)}")}{time}.{(web > 0 ? Markup.Of($" <span class=\"m\">{Say.Cap(Say.Word(web))} more only to the website.</span>") : null)}");
    }

    /// <summary>Their latest races as places, the last one at the end. A bold one was won, and a cross ended early.</summary>
    static Markup Form(Screen d, Person p)
    {
        var last = p.Races.TakeLast(20).ToList(); int lost = last.Count(r => r.Early), again = last.Count(r => r.End == "restarted");
        Markup Mark(RaceRun r) => r.End == "restarted" ? Draw.Ending(r.End) : Markup.Of($"{r.Place?.ToString(CultureInfo.InvariantCulture) ?? r.End switch { "finished" => "–", "going" => "…", _ => "×" }}");
        var ends = string.Join(", and ", new[] { lost > 0 ? $"{Say.Word(lost)} ended early" : null, again > 0 ? $"{Say.Word(again)} {(again == 1 ? "was" : "were")} started over" : null }.OfType<string>());
        return Markup.Of($"<div class=\"form\">{last.Select(r => Markup.Of($"<a class=\"{(r.Place == 1 ? "win" : r.Finished ? "" : "out")}\" href=\"{d.To(r)}\" {Draw.Tip(Draw.Track(r.Track), Say.Cap(Draw.Ended(r)), Say.WhenFull(r.At))} aria-label=\"{Draw.Track(r.Track)}: {Draw.Ended(r)}\">{Mark(r)}</a>"))}</div>{(ends.Length > 0 ? Markup.Of($"<p class=\"m s below\">{Say.Cap(ends)}</p>") : null)}{Habits(d, p)}{(p.Races.Count > last.Count ? Markup.Of($"<p class=\"s below\"><a class=\"lk\" href=\"{RacesOf(d, p)}\">All {Say.Races(p.Raced)}</a></p>") : null)}");
    }
    /// <summary>What they choose, from three races up and where it is most of them.</summary>
    static Markup Habits(Screen d, Person p)
    {
        if (p.Races.Count < 3) return Markup.Empty;
        string? Most(Func<RaceRun, string?> what) => p.Races.Select(what).OfType<string>().GroupBy(x => x).OrderByDescending(g => g.Count()).FirstOrDefault() is { } g && g.Count() * 2 > p.Races.Count ? g.Key : null;
        string? Said(string dim, Func<RaceRun, string?> what) => Most(what) is { } x ? Dims.All[dim].Say(d.Book, x) : null;
        var all = new[] { p.Face is { } f && Most(r => r.Racer) == f ? "as " + Names.Racer(f) : null, Said("cc", r => r.Cc), Said("skill", r => r.Skill), Said("controls", r => r.Controls), Most(r => r.OnTv ? "yes" : "no") == "yes" ? "on a TV" : null }.OfType<string>().ToList();
        return all.Count == 0 ? Markup.Empty : Markup.Of($"<p class=\"below\">Mostly {Say.List(all)}.</p>");
    }

    static Markup CameBy(Screen d, Person p)
    {
        var on = Say.OnDay(DeskClock.Day(p.First)); var c = p.Came;
        if (p.By is { } by)
        {
            var how = p.ByHow switch { Told.Room => "into a room", Told.Link => "with a link", Told.Shared => "with a shared result", Told.Couch => by.You ? "on your screen" : "on their own screen", Told.Maybe => "", _ => throw new ArgumentOutOfRangeException(nameof(p)) };
            return Markup.Of($"<b>{Draw.NameLink(d, by)} brought them</b>{(how.Length > 0 ? " " + how : "")} {on}");
        }
        if (c.Link is { } tag) return Markup.Of($"<b>By your link <a class=\"lk\" href=\"{d.Ask.Go(Place.Growth, "links", id: tag) with { In = null }}\">{c.Label}</a></b> {on}");
        return c.How switch
        {
            "unknown" => Markup.Of($"<b>First here {on}</b>, and nothing says how they found it"), "app" => Markup.Of($"<b>By our app</b> {on}"),
            _ => Markup.Of($"<b>From <a class=\"lk\" href=\"{d.Ask.Go(Place.People, "all", [new("came", c.Label)]) with { In = null }}\">{(c.Label.StartsWith("A ", StringComparison.Ordinal) ? "a" + c.Label[1..] : c.Label)}</a></b> {on}"),
        };
    }

    static Markup PlaysWith(Screen d, Person p)
    {
        var real = p.Bonds.Where(b => b.Tie.Real).ToList(); var with = real.Select(b => b.Who).Concat(p.Brought).Distinct().ToList(); if (with.Count == 0) return p.Races.Count > 0 && p.Visits.Count > 1 && !p.You ? Markup.Raw("<p class=\"big m\">Nobody yet</p>") : Markup.Empty;
        // the list that it opens has also those who only looked, and You only where you are asked in
        var kids = p.Brought.Where(q => d.Ask.You || p.You || !q.You).ToList(); int n = kids.Count, raced = kids.Count(q => q.Raced > 0); (string, string)[] looked = kids.Exists(q => q.FirstPlayed == null) ? [("far", Dims.Least(Dims.FoundIt))] : []; var brought = n == 0 ? Markup.Empty : Markup.Of($"<p class=\"big\"><b>Brought <a class=\"lk\" href=\"{d.Ask.Go(Place.People, "all", [new("by", p.Key), .. looked.Select(x => KeyValuePair.Create(x.Item1, x.Item2))]) with { In = null, You = d.Ask.You || p.You }}\">{Say.People(n)}</a></b>{(n == 1 ? raced == 1 ? ", who raced" : ", who has not raced" : $", and {(raced == n ? n == 2 ? "both" : "all" : raced == 0 ? "none" : Say.Num(raced))} raced")}.</p>");
        Markup Row(Person q)
        {
            var t = real.FirstOrDefault(b => b.Who == q)?.Tie; bool by = p.Brought.Contains(q);
            var (races, days) = PairPage.Raced(p, q); var did = t == null ? "" : races > 0 ? $"{Say.Races(races)} on {Say.Many(days, "day")}" : t.Together ? $"together on {Say.Many(Math.Max(1, t.Days), "day")}" : t.Links > 0 && !by ? "opened a link" : t.Challenges > 0 ? "took on a result" : "";
            return Markup.Of($"<div class=\"fk pr\"><a href=\"{d.To(q)}\">{Draw.Face(q, 26, flag: false)}<span><span class=\"nm\">{Draw.Name(q)}</span>{Draw.Star(q)}{(by && with.Count > n ? Markup.Of($" <span class=\"m\">brought by {(p.You ? "you" : "them")}</span>") : null)}</span></a>{(did.Length > 0 ? Markup.Of($"<a class=\"r m n lk\" href=\"{PairPage.To(d, p, q)}\" aria-label=\"{Draw.Name(p)} and {Draw.Name(q, false)}: {did}\">{did}</a>") : Markup.Of($"<span class=\"r m n\">{(q.Raced > 0 ? Say.Races(q.Raced) : q.Days.Count > 0 ? "never raced" : "only the website")}</span>"))}</div>");
        }
        return Markup.Of($"{brought}<div class=\"fkl\">{with.Take(8).Select(Row)}</div>{(with.Count > 8 ? Markup.Of($"<details class=\"in-sec\" data-k=\"f-with\"><summary>{Say.Num(with.Count - 8)} more{Draw.Icon("down")}</summary><div class=\"fkl\">{with.Skip(8).Take(300).Select(Row)}</div></details>") : null)}");
    }
    /// <summary>Those who share nothing with them but a city and a provider, and those they were put together with in public races.</summary>
    static Markup MayKnow(Screen d, Person p, IReadOnlyList<Twin> asked)
    {
        var met = p.Bonds.Where(b => !b.Tie.Real && b.Tie.PublicRaces > 0).OrderByDescending(b => b.Tie.PublicRaces).ToList(); var maybe = p.By == null && !p.Bonds.Any(b => b.Tie.Real) ? p.Bonds.Where(b => b.Maybe && b.Tie.PublicRaces == 0 && asked.All(t => t.Other(p) != b.Who)).Take(3).ToList() : [];
        Markup Row(Bond b, string right) => Markup.Of($"<div class=\"fk pr\"><a href=\"{d.To(b.Who)}\">{Draw.Face(b.Who, 26, flag: false)}<span><span class=\"nm\">{Draw.Name(b.Who)}</span>{Draw.Star(b.Who)}</span></a><a class=\"r m n lk\" href=\"{PairPage.To(d, p, b.Who)}\">{right}</a></div>");
        return Markup.Of($"{(met.Count == 0 ? null : Sec("Met in public races", Markup.Of($"<div class=\"fkl\">{met.Take(4).Select(b => Row(b, Say.Races(Math.Max(1, PairPage.Raced(p, b.Who).Races))))}</div>{(met.Count > 4 ? Markup.Of($"<details class=\"in-sec\" data-k=\"f-met\"><summary>{Say.Num(met.Count - 4)} more{Draw.Icon("down")}</summary><div class=\"fkl\">{met.Skip(4).Take(300).Select(b => Row(b, Say.Races(Math.Max(1, PairPage.Raced(p, b.Who).Races))))}</div></details>") : null)}")))}{(maybe.Count == 0 ? null : Sec("May know", Markup.Of($"<div class=\"fkl\">{maybe.Select(b => Row(b, "same city and provider"))}</div>")))}");
    }

    static Markup Broke(Screen d, Person p)
    {
        var all = p.Visits.SelectMany(v => v.Reports).GroupBy(r => r.Problem).OrderByDescending(g => g.Max(r => r.At)).ToList();
        Markup Row(IGrouping<Trouble, Report> g) => Markup.Of($"<a class=\"rr pl\" href=\"{d.To(g.Key)}\"><span><span class=\"nm\">{g.Key.Title}</span>{(g.Count() > 1 ? Markup.Of($" <span class=\"m s nw\">{Say.Times(g.Count())}</span>") : null)}</span><span class=\"r m s\">{(g.Key.Status switch { Problems.ProblemStatus.Open => "", Problems.ProblemStatus.Fixed => "Fixed, ", _ => "Put aside, " })}{(g.Key.Open ? Say.DayName(g.Max(r => r.At)) : Low(Say.DayName(g.Max(r => r.At))))}</span></a>");
        return all.Count == 0 ? Markup.Empty : Markup.Of($"<div class=\"fkl\">{all.Take(6).Select(Row)}</div>{(all.Count > 6 ? Markup.Of($"<details class=\"in-sec\" data-k=\"f-broke\"><summary>{Say.Num(all.Count - 6)} more{Draw.Icon("down")}</summary><div class=\"fkl\">{all.Skip(6).Select(Row)}</div></details>") : null)}");
    }

    static Markup Shared(Screen d, Person p)
    {
        var all = d.Book.Shares.Where(s => s.By == p).ToList();
        Markup One(SharedPicture s) => Markup.Of($"<a href=\"{d.Ask.Go(Place.Growth, "shared", id: s.Id) with { In = null }}\"><img src=\"/s/{s.Id}.jpg\" width=\"1200\" height=\"630\" alt=\"\" loading=\"lazy\"><span class=\"nm\">{s.Title}</span><span class=\"m s\">{Say.DayName(s.At)}{(s.Opened.Count > 0 ? $", opened by {Say.People(s.Opened.Count)}" : "")}</span></a>");
        return all.Count == 0 ? Markup.Empty : Markup.Of($"<div class=\"pcs\">{all.Take(4).Select(One)}</div>{(all.Count > 4 ? Markup.Of($"<details class=\"in-sec\" data-k=\"f-shared\"><summary>{Say.Num(all.Count - 4)} more{Draw.Icon("down")}</summary><div class=\"pcs\">{all.Skip(4).Select(One)}</div></details>") : null)}");
    }
}
