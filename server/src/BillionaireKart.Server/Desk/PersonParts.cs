using System.Globalization;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Rating;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Desk;

/// <summary>The days somebody came, their visits, and what is folded up below: tracks, devices, online names, and places.</summary>
public static partial class PersonPage
{
    // ---- the days they came ----
    /// <summary>A box for each day while there are few, and then a square for each day of each week, as many weeks side by side as there is room for. Press one to see that day.</summary>
    static Markup Calendar(Screen d, Person p, DateOnly? day)
    {
        var today = DeskClock.Today; var visits = p.Visits.SelectMany(v => v.Days.Select(x => (Day: x, V: v))).ToLookup(x => x.Day, x => x.V); var races = p.Races.ToLookup(r => r.Day); int all = today.DayNumber - d.Book.Begins.DayNumber + 1, own = today.DayNumber - p.Visits[0].Day.DayNumber + 1;
        string Did(DateOnly x) => races[x].Any() ? Say.Races(RaceRun.Races(races[x])) : visits[x].Any(v => v.Opened) ? "Played, no race" : visits[x].Any() ? "Only the website" : "Not here";
        Markup Tip(DateOnly x) => Draw.Tip(Say.DayHead(x), Did(x), visits[x].Count(v => v.Opened) is > 0 and var n ? $"{Say.Many(n, "visit")}{(visits[x].Where(v => v.Opened).Sum(v => v.Minutes) is >= 1 / 60.0 and var m ? ", " + Say.Minutes(m) : "")}" : null);
        if (all <= 16 || own <= 14)
        {
            var from = all <= 16 ? d.Book.Begins : today.AddDays(-13); int n = today.DayNumber - from.DayNumber + 1;
            // as many races as have room as dots in a box, three above each other; more are a number
            double box = (Math.Min(420, d.Room.Sheet > 640 ? d.Room.Sheet - 136 : d.Room.Sheet) - 4 * (n - 1)) / n; int most = Math.Min(9, 3 * (int)((box - 8) / 9));
            return Markup.Of($"<div class=\"days\" style=\"--dn:{n}\">{Enumerable.Range(0, n).Select(i => from.AddDays(i)).Select(x =>
            {
                int r = races[x].Count(); bool here = visits[x].Any(); var name = n > 9 ? x.Day.ToString(CultureInfo.InvariantCulture) : x == today ? "Today" : Say.Weekday(x)[..3];
                var box = Markup.Of($"<span class=\"cell {(r > most ? "lots" : "")}\">{(r > most ? Markup.Of($"{r}") : Markup.Join(Enumerable.Repeat(Draw.Mark(), r)))}</span>{name}<span class=\"vh\">{Say.DayHead(x)}: {Did(x)}</span>");
                return here ? Markup.Of($"<a class=\"dy here\" href=\"{OnDay(d, p, x, day)}\" data-stay data-k=\"dy-{Dims.Day(x)}\"{(x == day ? Markup.Raw(" aria-current=\"date\"") : null)} {Tip(x)}>{box}</a>") : Markup.Of($"<div class=\"dy\" {Tip(x)}>{box}</div>");
            })}</div><div class=\"key\">{(p.Races.Count > 0 ? Markup.Raw("<span><i class=\"d\"></i>Race</span>") : null)}<span><i class=\"bx\"></i>Here that day</span></div>");
        }
        var begin = Dims.Monday(p.Visits[0].Day); int weeks = (today.DayNumber - begin.DayNumber) / 7 + 1, wide = Math.Min(712, d.Room.Sheet), across = Math.Max(12, ((wide > 584 ? wide - 136 : wide) + 3) / 17), rows = (weeks + across - 1) / across;
        return Markup.Of($"{Enumerable.Range(0, rows).Reverse().Select(row =>
        {
            // the last row is full, so that this week stands at the right
            int to = weeks - row * across, first = Math.Max(0, to - across); var months = new List<Markup>(); int free = 0;
            DateOnly Turn(int w) => Enumerable.Range(0, 7).Select(i => begin.AddDays(w * 7 + i)).FirstOrDefault(x => x.Day == 1);
            for (int w = first; w < to; w++) { var monday = begin.AddDays(w * 7); var month = Turn(w); if (month == default && (w > first || Turn(w + 1) != default || Turn(w + 2) != default) || w < free || w > to - 2) continue; var at = month == default ? monday : month; months.Add(Markup.Of($"<b style=\"grid-column:{w - first + 1} / span 3\">{at.ToString(at.Month == 1 || w == first && row == rows - 1 && rows > 1 ? "MMM yyyy" : "MMM", CultureInfo.InvariantCulture)}</b>")); free = w + (at.Month == 1 || w == first ? 4 : 3); }
            return Markup.Of($"<div class=\"wk-m\" aria-hidden=\"true\">{months}</div><div class=\"weeks\" role=\"group\" aria-label=\"The days they came\">{Enumerable.Range(first * 7, (to - first) * 7).Select(i => begin.AddDays(i)).Where(x => x <= today).Select(x => !visits[x].Any() ? x < p.Visits[0].Day ? Markup.Raw("<i class=\"x\"></i>") : Markup.Of($"<i {Tip(x)}></i>")
                : Markup.Of($"<a class=\"{(races[x].Any() ? "r" : "p")}\" href=\"{OnDay(d, p, x, day)}\" data-stay data-k=\"dy-{Dims.Day(x)}\"{(x == day ? Markup.Raw(" aria-current=\"date\"") : null)} {Tip(x)} aria-label=\"{Say.DayHead(x)}: {Did(x)}\"></a>"))}</div>");
        })}<div class=\"key\">{(p.Races.Count > 0 ? Markup.Raw("<span><i class=\"sq r\"></i>Raced</span>") : null)}<span><i class=\"sq p\"></i>{(p.Races.Count > 0 ? "Here, no race" : "Here")}</span></div>");
    }

    // ---- visits ----
    /// <summary>"on iPhone in Safari, for 11 min, in Osaka": what a visit was, besides when.</summary>
    static string About(Person? p, Visit v, string on = "on ", string time = "for ") => string.Join(", ", new[] { $"{on}{(v.Model is "Computer" or "Phone" or "Tablet" or "TV" ? "a " + Say.Low(v.Model) : v.Model)} {InApp(v.App)}", (v.Opened ? v.Minutes : v.Reading) is var m && m * 60 < 1 ? null : time + Say.Minutes(m), v.City is { } c && !v.Roams && p?.Places.Count > 1 ? "in " + c : null }.OfType<string>());
    static Markup OneVisit(Screen d, Person p, Visit v) => Markup.Of($"""
        <p class="big"><b>{Say.Cap(Say.WhenFull(v.At))}</b>, {About(p, v)}</p>{Did(d, v, 14)}
        <p class="s"><a class="lk m" href="{VisitPage.To(d, p, v.Id)}">This visit step by step</a></p>
        """);
    /// <summary>The visits of one day, the latest first and the others below it. A press on the time shows one step by step.</summary>
    static Markup VisitsOf(Screen d, Person p, List<Visit> visits)
    {
        Markup One(Visit v, int i) => Markup.Of($"<p class=\"{(i == 0 ? "big" : "vis-h")}\"><a class=\"lk\" href=\"{VisitPage.To(d, p, v.Id)}\"><b>{Say.Time(v.At)}</b></a>, {About(p, v)}</p>{Did(d, v, 14)}");
        const int most = 12; return Markup.Of($"{visits.Take(most).Select(One)}{(visits.Count > most ? Markup.Of($"<details class=\"in-sec day\" data-k=\"f-day\"><summary>{Say.Many(visits.Count - most, "earlier visit")} that day{Draw.Icon("down")}</summary><div>{visits.Skip(most).Select((v, i) => One(v, i + most))}</div></details>") : null)}");
    }

    /// <summary>What was done on a visit: each thing in order. A race that crashed says so, and its page has the problem. (Trouble that leads to a problem's page is one of those.)</summary>
    static Markup Did(Screen d, Visit v, int most = int.MaxValue)
    {
        var told = Tale.Story(d, v).Where(t => !t.Trouble || !t.Text.ToString().Contains("<a ", StringComparison.Ordinal)).DistinctBy(t => t.Text.ToString()).ToList();
        var steps = v.Races.Select(r => (r.At, Line: RaceLine(d, r))).Concat(Tale.Told(v).Where(r => !v.Races.Exists(x => x.End == "crashed" && Tale.EndOf(x) == r)).GroupBy(r => r.Problem).Select(g => (At: g.Min(r => r.At), Line: TroubleLine(d, g)))).Concat(told.Select(t => (t.At, Line: Markup.Of($"<li class=\"{(t.Trouble ? "bang" : "")}\">{t.Text}</li>")))).OrderBy(x => x.At).ToList();
        var left = steps.Count - most; if (left == 1) left = 0;
        if (steps.Count == 0) return Markup.Of($"<p class=\"m nothing\">{(v.Opened ? "Opened the game and did not race" : "Saw the website and left")}</p>");
        return Markup.Of($"<ul class=\"story plainly\">{(left > 0 ? steps.Take(most) : steps).Select(x => x.Line)}{(left > 0 ? Markup.Of($"<li class=\"m\">and {Say.Num(left)} more</li>") : null)}</ul>");
    }
    /// <summary>"Finished 3rd on Davos Circuit", "Gave up on lap 2 of Davos Circuit, after 1 min 12 s".</summary>
    public static Markup RaceLine(Screen d, RaceRun r)
    {
        var how = Say.Cap(Draw.EndedOn(r)); bool lap = !r.Finished;
        var notes = new[] { Draw.After(r) is { Length: > 0 } after ? after.TrimStart() : null, r.End == "finished" && r.Place != null && r.Seconds is double s ? Say.Lap(s) : null, r.Online ? r.Meet is { Runs.Count: > 1 } m ? $"online with {Say.People(m.Runs.Count - 1).Replace("people", "others").Replace("person", "other")}" : "online" : null }.OfType<string>();
        return Markup.Of($"<li class=\"ev {(r.End == "crashed" ? "bang" : "")}\"><a href=\"{d.To(r)}\">{Glyphs.Of(d.Book, "track", r.Track)}<span><span class=\"nm\">{how} {(lap ? "of" : "on")} {Draw.Track(r.Track)}</span>{string.Concat(notes.Select(n => ", " + n))}</span></a><span class=\"m s n\">{Say.Time(r.At)}</span></li>");
    }
    static Markup TroubleLine(Screen d, IGrouping<Trouble, Report> g) => Markup.Of($"<li class=\"ev bang\"><a href=\"{d.To(g.Key)}\"><span><span class=\"nm\">{g.Key.Title}</span>{(g.Count() > 1 ? ", " + Say.Times(g.Count()) : "")}</span></a><span class=\"m s n\">{Say.Time(g.Min(r => r.At))}</span></li>");

    const int AtOnce = 12;
    /// <summary>Every visit, day after day, back to the very first. More come as they are scrolled to.</summary>
    public static Markup Older(Screen d, Person p, int from)
    {
        var all = p.Visits.OrderByDescending(v => v.At).ToList(); var s = new List<Markup>();
        for (int i = from; i < Math.Min(all.Count, from + AtOnce); i++)
        {
            var v = all[i]; if (i == 0 || all[i - 1].Day != v.Day) s.Add(Markup.Of($"<h3 class=\"vd\">{Say.DayHead(v.Day)}</h3>"));
            s.Add(Markup.Of($"<div class=\"vs\"><p><a class=\"lk\" href=\"{VisitPage.To(d, p, v.Id)}\"><b>{Say.Time(v.At)}</b></a>, {About(p, v)}{(i == all.Count - 1 && all.Count > 1 ? Markup.Raw(" <span class=\"m\">· the first</span>") : null)}</p>{Did(d, v, 14)}</div>"));
        }
        if (from + AtOnce < all.Count) s.Add(Markup.Of($"<div class=\"more-rows\" data-part=\"visits\" data-rows=\"{from + AtOnce}\"></div>")); return Markup.Join(s);
    }

    // ---- folded up ----
    static Markup ByTrack(Screen d, Person p)
    {
        var tracks = p.Races.Where(r => r.Track != null).GroupBy(r => r.Track!).OrderByDescending(g => g.Count()).ThenByDescending(g => g.Max(r => r.At)).ToList(); if (tracks.Count == 0 || p.Visits.Count < 2 || p.Races.Count < 2) return Markup.Empty;
        Markup Num(int n) => n > 0 ? Markup.Of($"{Say.Num(n)}") : Markup.Raw("<span class=\"m\">0</span>");
        return Fold("tracks", "Races by track", tracks.Count, Markup.Of($"<table class=\"tb mid tracks\"><thead><tr><th>Track</th><th>Races</th><th>Won</th><th>Ended early</th><th class=\"xtra\">Usual place</th><th>Best time</th></tr></thead><tbody>{tracks.Select(g =>
        {
            var placed = g.Where(r => r.Place != null).Select(r => (double)r.Place!.Value).ToList(); var best = g.Where(r => r.Seconds != null).MinBy(r => r.Seconds);
            return Markup.Of($"<tr><td><a class=\"gn\" href=\"{d.ToTrack(g.Key)}\">{Glyphs.Of(d.Book, "track", g.Key)}<span>{Names.Track(g.Key)}</span></a></td><td><a class=\"lk\" href=\"{RacesOf(d, p).With("track", g.Key)}\">{Say.Num(RaceRun.Races(g))}</a></td><td>{Num(g.Count(r => r.Place == 1))}</td><td>{Num(g.Count(r => r.Early))}</td><td class=\"xtra\">{(placed.Count > 0 ? Markup.Of($"{Say.Ordinal((int)Math.Round(placed.Average(), MidpointRounding.AwayFromZero))}") : null)}</td><td>{(best != null ? Markup.Of($"<a class=\"lk\" href=\"{d.To(best)}\">{Say.Lap(best.Seconds)}</a>") : Markup.Raw("<span class=\"m\">none</span>"))}</td></tr>");
        })}</tbody></table>"));
    }

    /// <summary>Who else may be them, why each of somebody's browsers and apps is taken for theirs, and their rated races: asked for when their page is opened.</summary>
    sealed record More(IReadOnlyList<Twin> Twins, IReadOnlyDictionary<Guid, string> Why, IReadOnlyList<RatedRace> Rated, IReadOnlySet<Guid> Here, IReadOnlyList<(DateTimeOffset At, Device[] All)> Together, string? Settings);
    sealed record RatedRace(long Id, DateTimeOffset At, string Track, int Rank, long? Before, long? After, bool Voided);
    sealed class Marks { public Guid Visitor { get; set; } public Guid[] Players { get; set; } = []; public Guid[] Browsers { get; set; } = []; public string[] Accounts { get; set; } = []; public bool Home { get; set; } }

    /// <summary>Whom the open address is about, when it is a person's own page.</summary>
    static Person? Opened(Screen d) => d.Ask is { Id: { } id, Beside: null, Place: Place.People or Place.Today } && d.List.Key != NotPlayers.List.Key && !id.Contains('+') && !id.Contains(VisitPage.Mark, StringComparison.Ordinal) ? d.Book.Find(id.Split('@')[0]) : null;
    public static void Prepare() => Preparations.Add(async d =>
    {
        if (Opened(d) is not { } p) return; var db = d.Get<KartDb>(); var twins = (await d.Get<Twins>().AllAsync(d.Book, db)).Where(t => t.A == p || t.B == p).Take(3).ToList();
        var why = new Dictionary<Guid, string>(); var ids = p.Devices.Select(x => x.Visitor).ToArray();
        if (ids.Length > 1 && !p.You)
        {
            var all = await db.Database.SqlQuery<Marks>($"""
                SELECT visitor_id AS "Visitor", bool_or(standalone) AS "Home", coalesce(array_agg(DISTINCT player_id) FILTER (WHERE player_id IS NOT NULL), array[]::uuid[]) AS "Players", coalesce(array_agg(DISTINCT browser_id) FILTER (WHERE browser_id IS NOT NULL), array[]::uuid[]) AS "Browsers",
                       coalesce(array_agg(DISTINCT context->'hw'->>'account') FILTER (WHERE context->'hw'->>'account' IS NOT NULL), array[]::text[]) AS "Accounts" FROM analytics_visits WHERE visitor_id = ANY({ids}) AND NOT automated GROUP BY 1
                """).ToListAsync();
            foreach (var x in all)
            {
                var rest = all.Where(o => o != x).ToList();
                why[x.Visitor] = rest.Any(o => o.Players.Intersect(x.Players).Any()) ? "The same online name" : rest.Any(o => o.Browsers.Intersect(x.Browsers).Any()) ? x.Home ? "Added to the Home Screen from their browser" : "The same browser" : rest.Any(o => o.Accounts.Intersect(x.Accounts).Any()) ? "The same iCloud" : "You said so";
            }
        }
        List<RatedRace> rated = []; var names = p.Online.Select(o => o.Id).ToArray();
        if (p.Online.Any(o => o.Rated > 0)) rated = await db.RaceResults.AsNoTracking().Where(r => r.PlayerId != null && names.Contains(r.PlayerId.Value) && r.ValuationAfter != null).OrderByDescending(r => r.Race.EndedAt).Take(60)
            .Select(r => new RatedRace(r.RaceId, r.Race.EndedAt, r.Race.TrackId, r.Rank, r.ValuationBefore, r.ValuationAfter, r.Voided || r.Race.VoidedAt != null)).ToListAsync();
        HashSet<Guid> here = p.You ? await You.HereAsync(db, d.Services.GetService<IHttpContextAccessor>()?.HttpContext) : [];
        IReadOnlyList<(DateTimeOffset, Device[])> together = p.You ? [.. (await You.TogetherAsync(db)).Select(t => (t.At, p.Devices.Where(x => t.All.Contains(x.Visitor) && !here.Contains(x.Visitor)).ToArray())).Where(t => t.Item2.Length > 1)] : [];
        // what was set in the game for their latest race on a screen of their own
        var visits = p.Visits.Where(v => v.Races.Count > 0).OrderByDescending(v => v.At).Take(5).Select(v => v.Id).ToArray();
        var set = visits.Length == 0 ? null : (await db.AnalyticsEvents.AsNoTracking().Where(e => visits.Contains(e.VisitId) && e.Name == "race_start").OrderByDescending(e => e.At).Select(e => e.Props).Take(1).ToListAsync()).FirstOrDefault();
        d.Put(new More(twins, why, rated, here, together, set));
    });

    /// <summary>"8 minutes ago", "Today, 2:14 PM", and further back only the day.</summary>
    static string Used(DateTimeOffset t) => DeskClock.Day(t) == DeskClock.Today ? Say.When(t) : Say.DayName(t);

    static Markup Devices(Screen d, Person p)
    {
        if (p.Devices.Count == 1 && p.Visits.Count == 1) return Markup.Empty;
        var more = d.Ready<More>(); bool several = p.Devices.Count > 1;
        Markup Row(Device x) => Markup.Of($"<tr><td><span class=\"gn\">{Glyphs.Of(d.Book, "model", x.Label)}<span><a class=\"hv\" href=\"{d.ToDevice(x.Label)}\">{x.Label}</a>{(x.System != null ? Markup.Of($"<br><span class=\"m s\">{x.System}</span>") : null)}{(more?.Why.GetValueOrDefault(x.Visitor) is { } why ? Markup.Of($"<br><span class=\"m s\">{why}</span>") : null)}</span></span></td><td>{Dims.All["app"].Label(d.Book, x.App)}{(string.Join(", ", new[] { Versions(p, x), x.Beta ? "TestFlight" : "" }.Where(t => t.Length > 0)) is { Length: > 0 } which ? Markup.Of($"<br><span class=\"m s\">{which}</span>") : null)}</td><td class=\"xtra\">{(x.Visits > 0 ? Markup.Of($"{Say.Num(x.Visits)}") : Markup.Raw("<span class=\"m\">only the website</span>"))}</td><td>{Used(x.Last)}{(more?.Here.Contains(x.Visitor) == true ? Markup.Raw("<br><span class=\"m s\">This browser</span>") : null)}</td>{(several ? Markup.Of($"<td class=\"do\">{(more?.Here.Contains(x.Visitor) == true ? null : p.You ? Acts.Button(d, "notmine", "Not mine", new() { ["id"] = x.Visitor.ToString() }, "lk") : Acts.Button(d, "separate", "Not theirs", new() { ["id"] = x.Visitor.ToString() }, "lk"))}</td>") : null)}</tr>");
        Markup Table(IEnumerable<Device> all) => Markup.Of($"<table class=\"tb mid devs\"><thead><tr><th>Device</th><th>App or browser</th><th class=\"xtra\">Visits</th><th>Last used</th>{(several ? Markup.Raw("<th><span class=\"vh\">Whose it is</span></th>") : null)}</tr></thead><tbody>{all.Select(Row)}</tbody></table>");
        // "This is me" was said of a whole person: it can be taken back of all of it at once
        Markup Together((DateTimeOffset At, Device[] All) t) => Markup.Of($"<div class=\"m s notc\">You said “This is me” of {Say.List(t.All.Select(x => $"{x.Label} {InApp(x.App)}"))} at once, {Say.OnDay(DeskClock.Day(t.At))}. {Acts.Button(d, "notmine", t.All.Length == 2 ? "Neither is mine" : "None of these are mine", new() { ["ids"] = string.Join(',', t.All.Select(x => x.Visitor)) }, "lk", key: t.All[0].Visitor.ToString())}</div>");
        return Fold("devices", p.You ? "Your browsers and apps" : "Devices", p.Devices.Count, Markup.Of($"{Table(p.Devices.Take(20))}{(p.Devices.Count > 20 ? Markup.Of($"<details class=\"in-sec\" data-k=\"f-devs\"><summary>{Say.Num(p.Devices.Count - 20)} more{Draw.Icon("down")}</summary>{Table(p.Devices.Skip(20).Take(500))}</details>") : null)}{(more?.Together ?? []).Select(Together)}"));
    }

    static Markup OnlineNames(Screen d, Person p)
    {
        if (p.Online.Count == 0) return Markup.Empty; var rated = d.Ready<More>()?.Rated ?? [];
        var names = Markup.Of($"<table class=\"tb mid\"><thead><tr><th>Name</th><th>Valuation</th><th>Rated races</th><th>Last used</th></tr></thead><tbody>{p.Online.Take(100).Select(o => Markup.Of($"<tr><td><b>{o.Name}</b>{(o.Banned ? Markup.Raw("<span class=\"tag bad\">Banned</span>") : null)}</td><td>{Say.Money(d.Settings.Valuation(o.Mu, o.Sigma))}</td><td>{Say.Num(o.Rated)}</td><td>{Used(o.LastSeen)}</td></tr>"))}</tbody></table>");
        if (rated.Count == 0) return Fold("names", "Online names", p.Online.Count, names);
        Markup Change(RatedRace r) => r is { Voided: true } ? Markup.Raw("<span class=\"m\">Voided</span>") : r is { Before: long a, After: long b } && a != b ? Markup.Of($"<span class=\"{(b > a ? "up" : "bad")}\">{(b > a ? "+" : "−")}{Say.Money(Math.Abs(b - a))}</span>") : Markup.Raw("<span class=\"m\">no change</span>");
        Markup Race(RatedRace r) => d.Book.Meets.FirstOrDefault(m => m.Rated?.Id == r.Id) is { } m ? Markup.Of($"<a class=\"gn\" href=\"{d.To(m)}\">{Glyphs.Of(d.Book, "track", r.Track)}<span>{Names.Track(r.Track)}</span></a>") : Markup.Of($"<span class=\"gn\">{Glyphs.Of(d.Book, "track", r.Track)}<span>{Names.Track(r.Track)}</span></span>");
        return Fold("names", "Online names and rated races", p.Online.Count, Markup.Of($"{names}<h3 class=\"vd\">Rated races{(rated.Count == 60 ? ", the latest 60" : "")}</h3>{Line(rated)}<table class=\"tb mid\"><thead><tr><th>Track</th><th>Place</th><th>Change</th><th>Valuation after</th><th>When</th></tr></thead><tbody>{rated.Select(r => Markup.Of($"<tr><td>{Race(r)}</td><td>{Say.Ordinal(r.Rank)}</td><td>{Change(r)}</td><td>{Say.Money(r.After ?? 0)}</td><td>{Used(r.At)}</td></tr>"))}</tbody></table>"));
    }
    /// <summary>Their valuation after each rated race, as a line.</summary>
    static Markup Line(IReadOnlyList<RatedRace> rated)
    {
        var all = rated.Where(r => !r.Voided && r.After != null).Reverse().Select(r => (double)r.After!.Value).ToList(); if (all.Count < 3) return Markup.Empty; double lo = all.Min(), hi = all.Max(); if (hi <= lo) return Markup.Empty;
        string Y(double v) => (46 - (v - lo) / (hi - lo) * 42).ToString("0.#", CultureInfo.InvariantCulture); string X(int i) => (4 + i * 392.0 / (all.Count - 1)).ToString("0.#", CultureInfo.InvariantCulture);
        return Markup.Of($"<div class=\"val\"><svg viewBox=\"0 0 400 50\" preserveAspectRatio=\"none\" role=\"img\" aria-label=\"From {Say.Money(all[0])} to {Say.Money(all[^1])}\"><polyline points=\"{string.Join(' ', all.Select((v, i) => $"{X(i)},{Y(v)}"))}\"/></svg><span class=\"m s n\">{Say.Money(hi)}</span><span class=\"m s n\">{Say.Money(lo)}</span></div>");
    }

    static Markup Places(Screen d, Person p) => p.Places.Count < 2 ? Markup.Empty : Fold("places", "Where they have played".Replace("they", p.You ? "you" : "they"), p.Places.Select(x => (x.City, x.Country)).Distinct().Count(),
        Markup.Of($"<table class=\"tb mid\"><thead><tr><th>Place</th><th>From</th><th>To</th></tr></thead><tbody>{Enumerable.Reverse(p.Places).Take(200).Select(x => Markup.Of($"<tr><td><span class=\"gn\">{Draw.FlagGlyph(x.Country)}<span>{x.Full}</span></span></td><td>{Say.DayName(x.From)}</td><td>{(p.Here && x == p.Now ? "Now" : Say.DayName(x.To))}</td></tr>"))}</tbody></table>"));
}
