using System.Net;
using System.Text;
using System.Text.Json;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Desk;
using BillionaireKart.Server.Problems;
using BillionaireKart.Server.Settings;
using Microsoft.Extensions.DependencyInjection;
using Place = BillionaireKart.Server.Desk.Place;

namespace BillionaireKart.Tests;

/// <summary>What the figures of the admin mean (docs/analytics.md, "What the figures say"), on books that are made here: that a number is what its link opens, that the parts of a bar add up to it,
/// and how a visit over midnight, a race of several people, and "raced again" are counted.</summary>
[Collection("app")]
public sealed partial class DeskNumbersTests(TestApp app) : IDisposable
{
    static readonly DateOnly Today = new(2026, 12, 22);
    static DateTimeOffset At(int day, double hour) => DeskClock.Begins(new DateOnly(2026, 12, day)).AddHours(hour);
    readonly DeskBook _book = new() { Made = At(22, 19) }; long _races, _reports;
    public DeskNumbersTests Hold(DateTimeOffset now) { DeskClock.Held = now; return this; }
    public void Dispose() => DeskClock.Held = null;

    // ---- a book by hand ----
    Person Somebody(string country = "US") { var p = new Person { Id = Guid.NewGuid(), Name = $"Player {_book.People.Count + 1} from {country}", Came = Came.App }; _book.People.Add(p); _book.ById[p.Id] = _book.ByAny[p.Id] = p; return p; }
    Visit Visit(Person p, DateTimeOffset at, double minutes, bool opened = true, string kind = "phone", string country = "US", double? load = null, Release? release = null)
    {
        var v = new Visit { Id = Guid.NewGuid(), P = p, At = at, Last = at.AddMinutes(minutes), Day = DeskClock.Day(at), Hour = OwnerTime.Of(at).Hour, Minutes = minutes, Opened = opened, Kind = kind, Model = kind, App = "Safari", Country = country, Load = load, Release = release };
        _book.Visits.Add(v); p.Visits.Add(v); return v;
    }
    RaceRun Race(Visit v, DateTimeOffset at, string end = "finished", string track = "davos", int? place = 3, string mode = "race", string skill = "easy", Meet? meet = null)
    {
        var r = new RaceRun { Id = ++_races, V = v, P = v.P, At = at, Day = DeskClock.Day(at), Hour = OwnerTime.Of(at).Hour, Track = track, End = end, Place = end == "finished" && mode != "timetrial" ? place : null, Mode = mode, Skill = skill, Seconds = end == "finished" ? 90 : null, Ended = end is "finished" or "quit" ? at.AddMinutes(1.5) : null, Progress = end == "finished" ? 1 : .2, Online = meet != null, Fps = 30 + _races % 30, Walls = _races % 7, Falls = _races % 3, Steering = (_races % 4) switch { 0 => null, 1 => "classic", 2 => "smooth", _ => "grip" } };
        _book.Races.Add(r); v.Races.Add(r); v.P!.Races.Add(r); if (meet != null) { r.Meet = meet; if (meet.Runs.Count == 0) _book.Meets.Add(meet); meet.Runs.Add(r); } return r;
    }
    void Report(Visit v, ProblemKind kind, string? sure = null, ProblemStatus status = ProblemStatus.Open)
    {
        var p = _book.Problems.Find(x => x.Kind == kind && x.Status == status); if (p == null) _book.Problems.Add(p = new Trouble { Id = _book.Problems.Count + 1, Kind = kind, Title = $"{kind}", Status = status });
        var r = new Report { Id = ++_reports, Problem = p, V = v, P = v.P, At = v.Last, Day = DeskClock.Day(v.Last), Hour = OwnerTime.Of(v.Last).Hour, Sure = sure, Model = v.Model }; _book.Reports.Add(r); p.Reports.Add(r); v.Reports.Add(r);
    }
    /// <summary>What the loader works out once everything is read.</summary>
    DeskBook Made()
    {
        _book.Visits.Sort((a, b) => a.At.CompareTo(b.At)); _book.Races.Sort((a, b) => a.At.CompareTo(b.At)); _book.Begins = _book.Visits[0].Day; var none = new Device(Guid.Empty, "phone", "phone", "Safari", null, false, At(1, 0), 1);
        foreach (var p in _book.People) { p.Visits.Sort((a, b) => a.At.CompareTo(b.At)); p.Races.Sort((a, b) => a.At.CompareTo(b.At)); foreach (var v in p.Visits) if (v.Opened) { p.Days.Add(v.Day); p.FirstPlayed ??= v.Day; } p.Raced = RaceRun.Races(p.Races); p.Devices = [none]; p.Last = p.Visits.Max(v => v.Last); p.Here = p.Visits.Exists(v => v.Here); }
        foreach (var v in _book.Visits) { v.Back = v.Day > v.P!.FirstDay; v.Days = BookLoader.DaysOf(v); }
        return _book;
    }
    static KeyValuePair<string, string>[] F(params string[] f) => [.. f.Select(x => KeyValuePair.Create(x[..x.IndexOf(':')], x[(x.IndexOf(':') + 1)..]))];
    static Scope Of(DeskBook b, string? span = null, params string[] f) => new(b, Span.Of(span), F(f));

    /// <summary>Sixty people over eight days, made of the same chances every time: with nights over midnight, races together, and everything that can go wrong.</summary>
    DeskBook Many()
    {
        var luck = new Random(7); T One<T>(params T[] of) => of[luck.Next(of.Length)]; var meets = Enumerable.Range(0, 20).Select(i => new Meet { Room = "R" + i, Track = One("davos", "apple-park"), At = At(14 + luck.Next(8), luck.NextDouble() * 24) }).ToList();
        for (int i = 0; i < 60; i++)
        {
            var p = Somebody(One("US", "DE", "VN")); int visits = 1 + luck.Next(4);
            for (int n = 0; n < visits; n++)
            {
                var at = At(14 + luck.Next(8), One(luck.NextDouble() * 24, 23 + luck.NextDouble())); double minutes = 5 + luck.Next(90); var v = Visit(p, at, minutes, luck.Next(5) > 0, One("phone", "computer"), One("US", "DE", "VN"), One<double?>(1, 3, null));
                if (v.Opened) for (int r = luck.Next(5); r > 0; r--) Race(v, at.AddMinutes(luck.NextDouble() * minutes), One("finished", "finished", "quit", "crashed", "closed", "restarted"), One("davos", "apple-park", "mars-colony"), 1 + luck.Next(8), One("race", "race", "timetrial"), One("easy", "hard"));
                if (luck.Next(6) == 0) Report(v, One(ProblemKind.Crash, ProblemKind.Vanished, ProblemKind.Error), One("certain", "possible", null), One(ProblemStatus.Open, ProblemStatus.Fixed));
            }
        }
        foreach (var m in meets) foreach (var p in _book.People.OrderBy(_ => luck.Next()).Take(1 + luck.Next(4)).ToList()) Race(Visit(p, m.At.AddMinutes(-1), 8), m.At.AddSeconds(luck.Next(30)), One("finished", "finished", "quit", "crashed"), m.Track!, 1 + luck.Next(8), meet: m);
        var from = new Random(3); foreach (var p in _book.People) if (from.Next(3) > 0) { p.Given = Dims.Handling[from.Next(6)]; p.Came = from.Next(2) == 0 ? Came.Unknown : new("Reddit", "social"); if (from.Next(3) == 0 && _book.People[from.Next(_book.People.Count)] is var by && by != p) { p.By = by; by.Brought.Add(p); } }
        foreach (var v in _book.Visits) v.Races.Sort((a, b) => a.At.CompareTo(b.At)); foreach (var r in _book.Races) _book.RaceById[r.Id] = r; return Made();
    }

    static readonly string[] Dimensions = ["day", "week", "hour", "weekday", "where", "on", "back", "far", "days", "many", "given", "load", "track", "skill", "end", "place", "spot", "online", "mode", "steering", "kind", "problem", "state"];
    static readonly string[] Counted = ["people", "found", "fresh", "back", "visits", "minutes", "races", "meets", "racers", "finished", "early", "won", "debut", "stayed", "each", "slow", "crashed", "reports", "hurt", "problems"];
    /// <summary>The scope that a press on one value leads to: a day is a period, and everything else a filter.</summary>
    static Scope Pressed(Scope s, string dim, string key) => dim is "day" or "week" ? s with { Span = s.Span.Cut(Dims.DayOf(key)!.Value, Dims.DayOf(key)!.Value.AddDays(dim == "week" ? 6 : 0)) } : s with { F = [.. s.F.Where(f => f.Key != dim), new(dim, key)] };
    static void Same(string what, Figure said, Figure opened) => Assert.True((Math.Round(said.V ?? 0, 6), said.N, said.Hit) == (Math.Round(opened.V ?? 0, 6), opened.N, opened.Hit), $"{what}: {said} opens {opened}");

    [Fact]
    public void Every_number_is_the_length_of_what_its_link_opens()
    {
        var b = Hold(At(22, .2)).Many(); Assert.Contains(b.Visits, v => v.Days.Length > 1); Assert.Contains(b.Meets, m => m.Runs.Count > 2);
        foreach (var s in new[] { Of(b), Of(b, "7", "on:phone"), Of(b, "2026-12-18"), Of(b, "2026-12-16..2026-12-19", "track:davos"), Of(b, "7", "far:again"), Of(b, null, "end:quit|crashed", "skill:!easy"), Of(b, null, "back:back", "far:!opened"), Of(b, null, "kind:!crash"), Of(b, "30", "ever:back"),
            Of(b, null, "weekday:Friday"), Of(b, "7", "weekday:!Friday|Saturday", "track:davos"), Of(b, null, "hour:0"), Of(b, "7", "hour:23", "far:again"), Of(b, null, "day:!2026-12-18"), Of(b, null, "week:2026-12-14", "ever:!back"), Of(b, "7", "began:!2026-12-17"), Of(b, "30", "began:7", "far:!found") })
        {
            // where the days, the hours, or the first day are narrowed, only what depends on those
            bool when = s.F.Any(f => f.Key is "hour" or "weekday" or "day" or "week" or "began");
            foreach (var m in when ? ["people", "back", "minutes", "races"] : Counted) foreach (var by in Dimensions.Where(d => Sense.Known(m, d) && (!when || d is "day" or "week" or "hour" or "weekday" or "far" or "track")))
            {
                var said = $"{m} by {by}, {s.Span.Key} {string.Join(' ', s.F.Select(f => $"{f.Key}={f.Value}"))}"; bool free = s.F.All(f => f.Key != by); if (!free) continue;
                foreach (var i in s.Count(m, by).Items) Same($"{said}, {i.Key}", i.F, Pressed(s, by, i.Key).Total(m));
                // and every field of a grid
                foreach (var and in new[] { "day", "far", "hour", "weekday", "track", "on" }.Where(d => m is "people" or "back" or "minutes" or "races" or "finished" && d != by && Sense.Known(m, d) && Sense.Splits(by, d) && s.F.All(f => f.Key != d)))
                    foreach (var i in s.Count(m, by, and).Items) foreach (var p in i.Parts) Same($"{said} and {and}, {i.Key} {p.Key}", p.F, Pressed(Pressed(s, and, p.Key), by, i.Key).Total(m));
            }
        }
    }

    [Fact]
    public void The_parts_of_a_bar_add_up_to_its_number()
    {
        var b = Hold(At(22, 19)).Many();
        foreach (var s in new[] { Of(b), Of(b, "7", "far:again") }) foreach (var m in Counted.Where(k => Measures.All[k].Counts)) foreach (var by in Dimensions.Where(d => Sense.Known(m, d))) foreach (var and in Dimensions.Where(d => d != by && Sense.Known(m, d)))
        {
            var c = s.Count(m, by, and); if (c.Parts.Count == 0) continue; c = c.Once(); Assert.True(c.Parts.Count <= 8);
            foreach (var i in c.Items) Assert.True(i.F.N == i.Parts.Sum(p => p.F.N), $"{m} by {by}, {i.Key}, split by {and}: {i.F.N} is not {string.Join(" + ", i.Parts.Select(p => $"{p.F.N} {p.Key}"))}");
        }
    }

    [Fact]
    public void A_list_a_figure_and_the_count_beside_its_link_are_one_number()
    {
        var b = Hold(At(22, 19)).Many(); var settings = app.Factory.Services.GetRequiredService<SettingsService>().Current; int looked = 0;
        foreach (var place in new[] { Place.People, Place.Racing }) foreach (var list in Lists.In(place).Where(l => l.Kind is Kind.People or Kind.Races && !l.Groups))
            foreach (var ask in new Ask[] { new(), new() { In = "7" }, new() { In = "2026-12-19" }, new() { F = F("on:phone") }, new() { F = F("track:davos", "end:quit"), In = "7" }, new() { F = F("far:again"), In = "2026-12-16..2026-12-20" }, new() { Q = "from vn" }, new() { Q = "davos", F = F("back:back") } }.Select(a => a with { Place = place, ListKey = list.Key }))
            {
                var d = new Screen(b, ask, Room.Usual, settings, app.Factory.Services); var g = d.View.Gather(); var m = list.Figures!.Figures[0]; Assert.True(g.Count == d.View.Scope.Total(m).N && g.Count == g.Items.Count, $"{ask}: {g.Count}, {g.Items.Count} rows, {m} {d.View.Scope.Total(m).N}"); looked += g.Count;
                // as another page counts it for its link
                Assert.Equal(g.Count, new Screen(b, new Ask { In = ask.In }, Room.Usual, settings, app.Factory.Services).CountOf(ask));
            }
        Assert.True(looked > 300);
        // "New" and "Came back" are the visits that are so, whatever else narrows them
        foreach (var (key, figure) in new[] { ("new", "fresh"), ("back", "back") }) foreach (var f in new[] { F(), F("track:davos"), F("on:phone", "where:US") })
            Assert.Equal(new Scope(b, Span.All, f).Total(figure).N, new Screen(b, new Ask { Place = Place.People, ListKey = key, In = "all", F = f }, Room.Usual, settings, app.Factory.Services).View.Gather().Count);
    }

    [Fact]
    public void What_a_list_is_narrowed_to_is_said_in_a_sentence_and_the_others_of_two_are_the_other_one()
    {
        var b = Hold(At(22, 19)).Many(); var settings = app.Factory.Services.GetRequiredService<SettingsService>().Current;
        foreach (var (place, f, says, button) in new[]
        {
            (Place.Racing, F("steering:grip", "landed:!front", "back:!back"), "with no-drift steering by people here for the first time who did not begin on the front page", "Did not begin on the front page"), (Place.Racing, F("online:!alone"), "online", "Online"), (Place.People, F("came:!Not known"), "not from an unknown place", "Not from an unknown place"), (Place.Racing, F("end:!" + Dims.EndedEarly), "that did not end early", "Did not end early"),
            (Place.Racing, F("came:!Reddit", "on:!phone", "track:davos"), "on Davos Circuit not on phones by people not from Reddit", "Not Phones"), (Place.People, F("where:US|NL"), "in the United States or the Netherlands", "United States or Netherlands"), (Place.People, F("days:!1", "landed:front|play"), "who began on the front page or the game page and played on more than one day", "More than one day"),
            // an app from the App Store or TestFlight is one of both, and nobody knows which
            (Place.Racing, F("who:!nobody"), "by people other than somebody removed", "Not Somebody removed"), (Place.People, F("track:davos", "controls:touch"), "who raced on Davos Circuit with touch", "Touch"), (Place.People, F("end:finished", "place:1"), "with a race that finished 1st", "1st"), (Place.People, F("where:!US|NL"), "neither in the United States nor the Netherlands", "Not United States or Netherlands"), (Place.Problems, F("kind:!online"), "without trouble online", "Not Online"), (Place.People, F("many:2"), "with 2 races", "2 races"), (Place.Racing, F("given:!smooth|grip"), "by people who did not start with smooth steering or no-drift steering", "Did not start with smooth steering or no-drift steering"), (Place.People, F("given:grip"), "who started with no-drift steering", "Started with No drift"), (Place.People, F("given:!linear"), "who did not start with linear steering", "Did not start with linear steering"),
            (Place.People, F("got:testflight"), "with the app from TestFlight", "TestFlight"), (Place.People, F("got:apple|testflight"), "with the app from the App Store or TestFlight", "App Store or TestFlight, not known which"), (Place.People, F("got:steam|direct"), "with the app from Steam or a download", "Steam or a download"), (Place.People, F("many:!0"), "with at least one race", "At least one race"),
        })
        {
            Assert.Equal(" " + says, WebUtility.HtmlDecode(new Screen(b, new Ask { Place = place, ListKey = "all", F = f }, Room.Usual, settings, app.Factory.Services).View.Phrase().ToString())); Assert.Contains(button, f.Select(x => Dims.WantWord(b, Dims.All[x.Key], x.Value)));
        }
        foreach (var (one, other) in new[] { ("back:!back", "back:new"), ("online:!alone", "online:online"), ("tv:!yes", "tv:no"), ("beta:!yes", "beta:no") }) foreach (var m in new[] { "people", "races" }) Same(one, Of(b, null, one).Total(m), Of(b, null, other).Total(m));
    }

    [Fact]
    public void How_far_somebody_got_is_of_the_visits_that_are_counted()
    {
        Hold(At(22, 19)); var p = Somebody(); var first = Visit(p, At(15, 10), 30); Race(first, At(15, 10.1)); Race(first, At(15, 10.2)); Visit(p, At(22, 9), 5); var only = Somebody(); Race(Visit(only, At(20, 9), 9), At(20, 9.05), "quit"); var last = Visit(only, At(21, 9), 9); Race(last, At(21, 9.05)); Visit(Somebody(), At(22, 8), 1, opened: false);
        var b = Made(); string Far(string? span, params string[] f) => Of(b, span, f).By("found", "far");
        Assert.Equal("again 1, finished 1, found 1", Far(null)); Assert.Equal("found 1, opened 1", Far("today")); Assert.Equal("finished 1", Far("2026-12-21")); Assert.Equal("started 1", Far("2026-12-20"));   // a finish that comes last is no race after a finish
        Assert.Equal(0, Of(b, "today", "far:" + Dims.Least(Dims.Started)).Total("people").N); Assert.Equal(Of(b, "7").Total("racers").N, Of(b, "7", "far:" + Dims.Least(Dims.Started)).Total("people").N);
        // "not" is of those who played, as whoever only saw the website did none of it
        Assert.Equal((1, 1, 1), (Of(b, null, "far:!again").Total("found").N, Of(b, null, "far:!again").Total("people").N, Of(b, null, "far:!opened|started|finished|again").Total("found").N)); Assert.Equal((2, 0), (Of(b, null, "far:!found").Total("found").N, Of(b, null, "far:!found|opened|started|finished|again").Total("found").N));
        // and so says the list
        Assert.Equal(4, Seen.In(Of(b)).Single(s => s.P == p).Far); Assert.Equal(1, Seen.In(Of(b, "today")).Single(s => s.P == p).Far);
    }

    [Fact]
    public void Whoever_plays_after_midnight_has_played_that_day_and_has_not_come_back()
    {
        Hold(At(22, .1)); var p = Somebody(); var v = Visit(p, At(21, 23.5), 35); Race(v, At(21, 23.6)); Race(v, At(22, .02), "going"); var back = Somebody(); Visit(back, At(20, 12), 5); Visit(back, At(21, 23), 20); var here = Somebody(); Visit(here, At(21, 23.9), 11.5);   // heard of a minute ago, or just before midnight
        var b = Made(); Assert.Equal(2, v.Days.Length); Assert.Equal((2, 2, 0, 1), (Of(b, "today").Total("people").N, Of(b, "today").Total("fresh").N, Of(b, "today").Total("back").N, Of(b, "today").Total("racers").N)); Assert.Equal((3, 1), (Of(b, "2026-12-21").Total("people").N, Of(b, "2026-12-21").Total("back").N));
        Assert.Equal(0, Of(b, null, "back:back").Total("races").N); Assert.Single(p.Days); Assert.Equal("0 2", Of(b, "today").By("people", "hour"));
        // by the hour and by the day of the week too: until midnight on Monday, and from midnight on Tuesday
        Assert.Equal((3, 2), (Of(b, null, "weekday:Monday").Total("people").N, Of(b, null, "weekday:Tuesday").Total("people").N)); Assert.Equal(Of(b, null, "weekday:Tuesday").Total("racers").N, Of(b, null, "weekday:Tuesday", "far:" + Dims.Least(Dims.Started)).Total("people").N); Assert.Equal((2, 0), (Of(b, null, "hour:0").Total("people").N, Of(b, "2026-12-21", "hour:0").Total("people").N));
        // its time is parted by the clock, and is there once in all
        double before = Of(b, "2026-12-21", "who:" + p.Key).Total("minutes").V!.Value, after = Of(b, "today", "who:" + p.Key).Total("minutes").V!.Value; Assert.Equal((30, 5), (Math.Round(before, 6), Math.Round(after, 6))); Assert.Equal(35, Of(b, null, "who:" + p.Key).Total("minutes").V);
        Assert.Equal(1, Of(b, "today", "track:davos").Total("races").N); Assert.Equal(1, Of(b, "2026-12-21", "track:davos").Total("races").N);
    }

    [Fact]
    public void One_race_with_four_people_is_one_race_and_four_starts()
    {
        Hold(At(22, 19)); var meet = new Meet { At = At(20, 12), Room = "BCDF", Track = "davos" }; string[] ends = ["finished", "finished", "quit", "crashed"]; for (int i = 0; i < 4; i++) Race(Visit(Somebody(), At(20, 11.9), 20), At(20, 12).AddSeconds(i), ends[i], place: i + 1, meet: meet);
        var alone = Visit(Somebody(), At(20, 9), 9); Race(alone, At(20, 9.02), mode: "timetrial"); Race(alone, At(20, 9.08), track: "apple-park", place: 1); Report(alone, ProblemKind.Vanished, "possible"); var other = Visit(Somebody(), At(20, 9), 9); Report(other, ProblemKind.Crash); Report(other, ProblemKind.Crash, "likely");
        var b = Made(); var s = Of(b); Assert.Equal((3, 1, 5), (s.Total("races").N, s.Total("meets").N, s.Total("racers").N)); Assert.Equal(((4, 6), (2, 6), (2, 5)), (s.Share("finished"), s.Share("early"), s.Share("won")));   // a time trial cannot be won
        // several filters on races are about one race
        Assert.Equal((1, 0), (Of(b, null, "track:davos", "end:quit").Total("people").N, Of(b, null, "track:apple-park", "mode:timetrial").Total("people").N)); Assert.Equal(1, Of(b, null, "track:apple-park").Total("races").N); Assert.Single(Seen.In(Of(b, null, "track:apple-park")).Single().Starts);
        // a crash is one that is certain or likely; what was never heard of again is a kind of its own
        Assert.Equal((1, 6), s.Share("crashed") is var (hit, of) ? (hit, of) : default); Assert.Equal(1, Of(b, null, "kind:crash").Total("people").N); Assert.Equal("app 1, crash 1, gone 1", s.By("reports", "kind"));
    }

    [Fact]
    public async Task A_race_that_a_crash_ended_is_told_as_that_everywhere()
    {
        await app.UseSettings(); var visitor = Guid.NewGuid(); long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(), start = now - 40 * 60_000; int s = 0; object Ev(string n, int at, object p) => new { n, s = ++s, t = start + at * 1000L, p };
        var body = new { v = new { visitor, visit = Guid.NewGuid(), started = start, landing = "home", device = "phone", browser = "app", app = "ios" }, sent = now, live = false, active = 60, e = new[] { Ev("boot", 1, new { ms = 900 }), Ev("race_start", 10, new { race = 1, track = "davos", mode = "race" }), Ev("race_progress", 40, new { race = 1, percent = 40 }), Ev("crash", 50, new { sure = "certain", doing = "racing", track = "davos" }) } };
        var req = new HttpRequestMessage(HttpMethod.Post, "/api/tally") { Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "text/plain") }; req.Headers.Add("Origin", TestApp.Origin); req.Headers.TryAddWithoutValidation("User-Agent", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15"); Assert.Equal(HttpStatusCode.NoContent, (await app.Http().SendAsync(req)).StatusCode);
        var b = await app.Book(); var p = b.Of(visitor); var race = Assert.Single(p.Races); Assert.Equal(("crashed", true), (race.End, race.Early)); var problem = Assert.Single(p.Visits[0].Reports).Problem; Assert.Equal(("The game crashed during a race", "crash"), (problem.Title, problem.Group)); Assert.Equal("crashed 1", b.About([visitor]).By("races", "end"));
        // the visit in full knows no less than the page before it, and nobody left a race that a crash ended
        var admin = await app.Admin; var visit = await admin.Read($"/admin/people/all/{p.Key}@visit-{p.Visits[0].Id}"); Assert.Contains("Started a race on Davos Circuit", visit); Assert.Contains("The game crashed during a race", visit); Assert.DoesNotContain("Left in the middle", visit);
        Assert.Contains("The game crashed on lap 2", await admin.Read($"/admin/racing/all/r{race.Id}")); Assert.Contains("The game crashed on lap 2", await admin.Read($"/admin/racing/left?who={p.Key}")); Assert.DoesNotContain("closed the game on lap", await admin.Read($"/admin/people/all/{visitor}"));
    }

    [Fact]
    public async Task A_visit_on_a_persons_page_is_what_the_figures_count_as_one()
    {
        await app.UseSettings(); var visitor = Guid.NewGuid(); long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        foreach (bool opened in new[] { true, false, false })
        {
            long start = now - 30 * 60_000; var first = opened ? new { n = "boot", s = 1, t = start + 1000, p = (object)new { ms = 900 } } : new { n = "page", s = 1, t = start + 1000, p = (object)new { name = "front" } };
            var body = new { v = new { visitor, visit = Guid.NewGuid(), started = start, landing = "home", device = "phone", site = !opened }, sent = now, live = false, active = opened ? 300 : 900, e = new[] { first } };
            var req = new HttpRequestMessage(HttpMethod.Post, "/api/tally") { Content = new StringContent(JsonSerializer.Serialize(body), Encoding.UTF8, "text/plain") }; req.Headers.Add("Origin", TestApp.Origin); req.Headers.TryAddWithoutValidation("User-Agent", "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1"); Assert.Equal(HttpStatusCode.NoContent, (await app.Http().SendAsync(req)).StatusCode);
        }
        var b = await app.Book(); var p = b.Of(visitor); Assert.Equal((3, 1, 1), (p.Visits.Count, p.Played, b.About([visitor]).Total("visits").N)); Assert.Equal(b.About([visitor]).Total("minutes").V, p.Minutes);
        var page = await (await app.Admin).Read($"/admin/people/all/{visitor}"); Assert.Contains("One visit, 5\u00a0min.", page); Assert.Contains("Two more only to the website.", page);
    }

    [Fact]
    public void Why_two_may_be_one_is_said_in_sentences()
    {
        static string Why(params string[] reasons) => Twin.Whole(new(Guid.Empty, Guid.Empty, 9, reasons));
        Assert.Equal("One left Safari, and the other opened the installed game 3 minutes later. Both look like the same iPhone, on iOS 27.2.", Why("One left Safari, and the other opened the installed game 3 minutes later", "Both look like the same iPhone, on iOS 27.2"));
        // a company's name can end with a period
        Assert.Equal("Both are on Bharti Airtel Ltd. Both look like the same Samsung Galaxy S25.", Why("Both are on Bharti Airtel Ltd.", "Both look like the same Samsung Galaxy S25"));
    }

    [Theory]
    [InlineData("Adreno (TM) 830", "Adreno 830"), InlineData("ANGLE (Qualcomm, Adreno (TM) 619, OpenGL ES 3.2)", "Adreno 619"), InlineData("ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 (0x00002882) Direct3D11 vs_5_0 ps_5_0, D3D11)", "GeForce RTX 4060")]
    [InlineData("ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x0000A7A0) Direct3D11 vs_5_0 ps_5_0, D3D11)", "Intel Iris Xe Graphics"), InlineData("ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)", "Radeon Graphics"), InlineData("ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)", "Apple M1 Pro"), InlineData("Apple GPU", null)]
    public void A_graphics_chip_is_told_by_its_model(string said, string? chip) => Assert.Equal(chip, BillionaireKart.Server.Analytics.Likeness.Gpu(said));
}
