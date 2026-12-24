using System.Globalization;
using System.Text.Json;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Desk;

/// <summary>What only the race itself says: each lap, what they did in it, and how many shared the screen. Asked for when its page is opened.</summary>
public sealed record RaceDetail(IReadOnlyList<RaceDetail.Driver> Drivers, IReadOnlyList<string> Controls)
{
    public sealed record Driver(string? Racer, IReadOnlyList<double> Laps, IReadOnlyList<int> Places, int? Place, int Overtakes, int Items, int Hit, int WasHit);
    public sealed record Stored(string? Detail, string? Controls);

    public static async Task Ask(Screen d)
    {
        if (d.Ask is not { Place: Place.Racing, Id: ['r', .. var n] } || !long.TryParse(n, NumberStyles.None, CultureInfo.InvariantCulture, out long id) || !d.Book.RaceById.ContainsKey(id)) return;
        var x = await d.Get<KartDb>().Database.SqlQuery<Stored>($"SELECT r.detail::text AS detail, (s.props->'controls')::text AS controls FROM analytics_races r JOIN analytics_events s ON s.id = r.id WHERE r.id = {id}").ToListAsync() is [var one, ..] ? one : null; if (x == null) return;
        d.Put(new RaceDetail([.. Array(x.Detail).Where(p => p.ValueKind == JsonValueKind.Object).Select(p => new Driver(p.TryGetProperty("racer", out var r) && r.ValueKind == JsonValueKind.String ? r.GetString() : null, [.. Numbers(p, "lap_times")], [.. Numbers(p, "ranks").Select(v => (int)v)], (int?)Number(p, "rank"), Count(p, "overtakes"), Count(p, "items"), Count(p, "hits_given"), Count(p, "hits_taken")))],
            [.. Array(x.Controls).Where(c => c.ValueKind == JsonValueKind.String).Select(c => c.GetString()!)]));
    }
    static IEnumerable<JsonElement> Array(string? json) { if (json == null) return []; var e = JsonDocument.Parse(json).RootElement; return e.ValueKind == JsonValueKind.Array ? e.EnumerateArray() : []; }
    static double? Number(JsonElement o, string name) => o.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.Number && p.TryGetDouble(out double v) && Math.Abs(v) < 1e6 ? v : null;
    static int Count(JsonElement o, string name) => (int)Math.Max(0, Number(o, name) ?? 0);
    static IEnumerable<double> Numbers(JsonElement o, string name) => o.TryGetProperty(name, out var p) && p.ValueKind == JsonValueKind.Array ? p.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.Number).Select(x => x.GetDouble()).Where(x => x is > 0 and < 1e5).Take(20) : [];
}

/// <summary>One race of one person: how it ended and where, who else was in it, how it was set up, and what came before and after it.</summary>
public static class RacePage
{
    // ---- pieces for all pages of this place ----
    public static Markup Sec(string name, Markup? body) => body is not { IsEmpty: false } ? Markup.Empty : Markup.Of($"<section class=\"sec\"><h2>{name}</h2><div>{body}</div></section>");
    /// <summary>The track across the page, and its name as the title.</summary>
    public static Markup Head(Screen d, string? track, string kind, Markup? does = null, bool voided = false) => Markup.Of($"""
        {(track != null && Names.IsTrack(track) ? Markup.Of($"<img class=\"banner\" src=\"/assets/tracks/{track}.webp\" alt=\"\">") : null)}
        <div class="hd do-top race-hd"><div class="wide"><p class="kind">{kind}{(voided ? Markup.Raw("<span class=\"tag now\">Voided</span>") : null)}</p><h1>{(track != null ? Markup.Of($"<a href=\"{d.ToTrack(track)}\">{Names.Track(track)}</a>") : Markup.Of($"{Say.Cap(Draw.Track(null))}"))}</h1></div>{(does is { IsEmpty: false } ? Markup.Of($"<div class=\"do\">{does}</div>") : null)}</div>
        """);
    /// <summary>A race as one line on another page, by the person in it.</summary>
    public static Markup Line(Screen d, RaceRun r) => Markup.Of($"<a class=\"rr who\" href=\"{d.To(r)}\">{Draw.Face(r.P, 26, flag: false)}<span><span class=\"nm\">{Draw.Name(r.P)}</span><br><span class=\"m s\">{Draw.EndedAlone(r)}{(r.Online ? ", online" : "")}</span></span><span class=\"r m s\">{Say.WhenFull(r.At)}</span></a>");
    static string Gap(double minutes) { int m = Math.Max(1, (int)Math.Round(minutes)); return m < 60 ? Say.Many(m, "minute") : Say.Minutes(m); }
    static Markup Filter(Screen d, string dim, string? value, string? text = null) => value == null ? Markup.Empty : Markup.Of($"<a class=\"lk\" href=\"{d.Ask.Go(Place.Racing, "all", [new(dim, value)])}\">{text ?? Say.Cap(Dims.All[dim].Label(d.Book, value))}</a>");

    /// <summary>What broke while it was driven, as its visit reported it. A game that was gone is only heard of afterwards.</summary>
    public static IEnumerable<Report> Trouble(RaceRun r)
    {
        if (r.V == null) return []; var next = r.V.Races.FirstOrDefault(x => x.At > r.At); var end = r.Ended ?? next?.At ?? r.V.Last.AddMinutes(10);
        return r.V.Reports.Where(x => x.At >= r.At.AddSeconds(-20) && x.At <= end && (x.Track == null || x.Track == r.Track));
    }
    public static Markup TroubleRow(Screen d, Report x, RaceRun r, bool named = false)
    {
        var into = (x.At - r.At).TotalSeconds; var when = into < 1 ? "while it loaded" : into < 3600 ? $"{Say.Lap(into)[..^2]} into it" : Say.Time(x.At);
        return Markup.Of($"<a class=\"rr plain\" href=\"{d.To(x.Problem)}\"><span><span class=\"nm\">{x.Problem.Title}</span><br><span class=\"m s\">{(named ? $"{Draw.Name(r.P)}, " : "")}{when}</span></span><span class=\"r m s\">{(x.Problem.Open ? "Open" : x.Problem.Status == Problems.ProblemStatus.Fixed ? "Fixed" : "Put aside")}</span></a>");
    }

    public static Page Of(View v, RaceRun r)
    {
        var d = v.Screen; var p = r.P; bool you = p is { You: true }, going = r.End == "going"; string their = you ? "your" : "their"; var x = d.Ready<RaceDetail>(); int nth = p == null ? 0 : RaceRun.Races(p.Races.Take(p.Races.IndexOf(r) + 1));
        // the others here, for where they stopped and how fast they were
        List<RaceRun> here = r.Track is not { } track ? [] : [.. new Scope(v.Book, Span.All, [new("track", track)], v.You).Rows(From.Races).Cast<RaceRun>().Where(o => o != r)]; var stopped = r.Finished || going ? [] : here.Where(o => o.Early).ToList();
        var room = r.Meet is { } m ? $", {OnlinePage.Kind(m)}" : "";
        return new($"{Draw.Name(p)} on {Draw.Track(r.Track)}", Markup.Of($"""
            {Head(d, r.Track, Say.WhenFull(r.At) + room, r.Meet != null ? RacingActs.VoidButton(d, r.Meet) : null, r.Meet?.Rated is { Voided: true })}
            <div class="driver">{Driver(d, r, nth, their)}</div>
            <p class="lead">{Lead(d, r, stopped)}</p>
            <div class="secs">{(r.Finished ? null : Sec("Where", Road(r, stopped)))}{Sec("What broke", Broke(d, r))}{Sec(r.Place != null && !r.Online ? "Finish" : "Who else", Others(d, r))}{Sec(you ? "Your time" : "Their time", Among(d, r, here, their))}{Sec("Lap by lap", Laps(r, x))}{Sec("Set up", SetUp(d, r, x))}{Sec("That day", ThatDay(d, r, their))}{(r.Meet != null ? OnlinePage.InRoom(d, r.Meet) : null)}</div>
            """));
    }

    static Markup Driver(Screen d, RaceRun r, int nth, string their)
    {
        var note = string.Join(", ", new[] { r.Racer != null ? $"as {Names.Racer(r.Racer)}" : null, r.V != null ? $"on {r.V.Model}" : null, r.OnTv ? "on a TV" : null, nth > 0 ? $"{their} {(nth == 1 ? "first" : Say.Ordinal(nth))} race" : null }.OfType<string>());
        return r.P is not { } p ? Markup.Of($"<span class=\"fk\"><span class=\"nm\">Somebody removed</span></span>") : Markup.Of($"<a class=\"fk\" href=\"{d.To(p)}\">{Draw.Face(p, 44, dot: false)}<span><span class=\"nm\">{Draw.Name(p)}</span>{Draw.Star(p)}{Draw.Tags(p)}<br><span class=\"m\">{note}</span></span></a>");
    }

    static string Spot(RaceRun r) => Dims.All["spot"].Of(r) ?? "";
    static Markup Lead(Screen d, RaceRun r, List<RaceRun> stopped)
    {
        if (r.Finished) return Markup.Of($"<b>{(r.Place == 1 ? "Won" : r.Place is int n ? $"Finished {Say.Ordinal(n)}" : "Finished")}{(r.Seconds is double s ? $" in {Say.Lap(s)}" : "")}.</b>");
        int part = (int)Math.Round(r.Progress * 100, MidpointRounding.AwayFromZero); var far = part < 1 ? "at the start" : $"{part}% of the way";
        if (r.End == "going") return Markup.Of($"<b>Racing now, on lap {r.Lap}</b>, {far}."); var b = Markup.Of($"<b>{Draw.EndedAlone(r)}, {far}.</b>"); if (!r.Early || stopped.Count == 0) return b;
        int near = RaceRun.Races(stopped.Where(o => o.Race != r.Race && Spot(o) == Spot(r))); var to = d.Ask.Go(Place.Racing, "left", [new("track", r.Track!), new("spot", Spot(r))]) with { In = null };
        return b + (near == 0 ? Markup.Raw(" No other race here ended in this stretch.") : Markup.Of($" <a class=\"lk\" href=\"{to}\">{Say.Cap(Say.Word(near))} other {(near == 1 ? "race" : "races")}</a> here ended in the same stretch."));
    }

    static string Pc(double x) => Math.Round(Math.Clamp(x, 0, 1) * 100, 2).ToString(CultureInfo.InvariantCulture) + "%";
    static readonly string[] Kinds = Dims.EndedEarly.Split('|');
    /// <summary>All laps as one road: how far this race got on it, and below, where the others on this track ended early.</summary>
    static Markup Road(RaceRun r, List<RaceRun> stopped)
    {
        var at = r.Progress; var piles = stopped.OrderBy(o => Array.IndexOf(Kinds, o.End)).GroupBy(o => (int)Math.Round(o.Progress * 60)).ToDictionary(g => g.Key, g => g.Select(o => o.End).ToList()); int deep = piles.Count > 0 ? piles.Values.Max(p => p.Count) : 0; bool asDots = deep <= 9;
        var them = piles.Count == 0 ? null : asDots ? Markup.Of($"<div class=\"them\" role=\"img\" aria-label=\"Where {Say.Num(stopped.Count)} other starts here ended early\" style=\"--deep:{deep * 10}px\">{piles.SelectMany(g => g.Value.Select((end, i) => Markup.Of($"<i class=\"d x\" style=\"--c:{Colors.Of("end", end, 0)};left:{Pc(g.Key / 60.0)};top:{i * 10}px\"></i>")))}</div>")
            : Markup.Of($"<div class=\"them bars\" role=\"img\" aria-label=\"Where {Say.Num(stopped.Count)} other starts here ended early\">{piles.SelectMany(g => Bar(g.Key, g.Value))}</div>");
        IEnumerable<Markup> Bar(int at, List<string> ends) { int top = 0; foreach (var (end, n) in ends.CountBy(e => e)) { int high = Math.Max(1, n * 60 / deep); yield return Markup.Of($"<i style=\"left:{Pc(at / 60.0)};top:{top}px;height:{high}px;background:{Colors.Of("end", end, 0)}\"></i>"); top += high; } }
        var sign = r.End switch { "going" => Draw.Mark("", "var(--good)"), _ => Draw.Ending(r.End) };
        return Markup.Of($"<div class=\"road2\" style=\"--laps:{r.Laps}\"><div class=\"tar\">{Enumerable.Range(0, r.Laps).Select(i => Markup.Of($"<i style=\"--w:{Pc(at * r.Laps - i)}\"></i>"))}</div><span class=\"stop\" style=\"left:{Pc(at)}\">{sign}</span><div class=\"laps3\">{Enumerable.Range(1, r.Laps).Select(i => Markup.Of($"<span>{(r.Laps > 5 ? "" : "Lap ")}{i}</span>"))}</div>{them}</div>{(stopped.Count > 0 ? Markup.Of($"<div class=\"key\"><span>{Say.Num(stopped.Count)} other {(stopped.Count == 1 ? "start" : "starts")} here ended early</span>{Kinds.Where(k => stopped.Exists(o => o.End == k)).Select(k => Markup.Of($"<span>{Draw.Mark(asDots ? "x" : "", Colors.Of("end", k, 0))}{Dims.EndWord(k)}</span>"))}</div>") : null)}");
    }
    static Markup Broke(Screen d, RaceRun r) { var all = Trouble(r).ToList(); return all.Count == 0 ? Markup.Empty : Markup.Of($"<div>{all.Select(x => TroubleRow(d, x, r))}</div>"); }

    static Markup Others(Screen d, RaceRun r)
    {
        if (r.Meet is { } m)
        {
            var parts = OnlinePage.Parts(d.Book, m); return Markup.Of($"{(parts.Any(p => p.Place != null) ? OnlinePage.Finish(parts, Math.Max(r.Field, parts.Count), r) : null)}{OnlinePage.Standings(d, m, r)}<p class=\"s\"><a class=\"lk\" href=\"{d.To(m)}\">The whole race</a></p>");
        }
        var row = r.Place != null ? OnlinePage.Finish([new(r.P, Draw.Name(r.P), r, null)], r.Field, r) : Markup.Empty; int beside = r.Humans - 1, ai = r.Field - r.Humans;
        var bots = r.Skill != null && ai > 0 ? $"{Say.Mid(ai)} {Dims.Skill(r.Skill)} AI {(ai == 1 ? "racer" : "racers")}" : "";
        if (bots.Length == 0 && beside < 1) return row;
        return row + Markup.Of($"<p class=\"big\"><b>{(beside > 0 ? $"{Say.Cap(Say.Word(beside))} more {(beside == 1 ? "person" : "people")} on the same screen" : "Only AI racers")}</b>{(bots.Length == 0 ? "" : beside > 0 ? $" and {bots}" : $", {Say.Mid(ai)} of them")}.</p>");
    }

    /// <summary>How this time stands among all others on the same track in the same engine class.</summary>
    static Markup Among(Screen d, RaceRun r, List<RaceRun> here, string their)
    {
        if (r.Seconds is not double s || r.Cc == null) return Markup.Empty; var all = here.Where(o => o.Cc == r.Cc && o.Mode == r.Mode && o.Seconds != null).ToList(); if (all.Count < 3) return Markup.Empty;
        double lo = Math.Min(s, all.Min(o => o.Seconds!.Value)), hi = Math.Max(s, all.Max(o => o.Seconds!.Value)); double X(double t) => hi > lo ? (t - lo) / (hi - lo) : .5; int slower = all.Count(o => o.Seconds > s), same = all.Count(o => o.Seconds == s);
        var own = r.P?.Races.Where(o => o != r && o.Track == r.Track && o.Cc == r.Cc && o.Mode == r.Mode && o.Seconds != null).MinBy(o => o.Seconds);
        var words = slower == all.Count ? $"The fastest of {Say.Num(all.Count + 1)} here" : slower == 0 && same == 0 ? $"The slowest of {Say.Num(all.Count + 1)} here" : $"Faster than {Say.Num(slower)} of {Say.Num(all.Count)} others here";
        return Markup.Of($"<p class=\"big\"><b>{words}</b> at {r.Cc} cc{(r.Mode == "timetrial" ? " in time trials" : "")}.{(own != null ? Markup.Of($" {Say.Cap(their)} {(own.Seconds <= s ? "best is" : "next best is")} <a class=\"lk\" href=\"{d.To(own)}\">{Say.Lap(own.Seconds)}</a>.") : null)}</p><div class=\"times\" role=\"img\" aria-label=\"From {Say.Lap(lo)} to {Say.Lap(hi)}\">{all.Select(o => Math.Round(X(o.Seconds!.Value) * 200) / 200).Distinct().Select(t => Markup.Of($"<i style=\"left:{Pc(t)}\"></i>"))}<i class=\"here\" style=\"left:{Pc(X(s))}\"></i><span class=\"lo n\">{Say.Lap(lo)}</span><span class=\"hi n\">{Say.Lap(hi)}</span></div>");
    }

    /// <summary>Each lap with its time and the place at its end, for everybody at this screen, and what they did in the race.</summary>
    static Markup Laps(RaceRun r, RaceDetail? x)
    {
        if (x == null || x.Drivers.Count == 0) return Markup.Empty; bool several = x.Drivers.Count > 1;
        return Markup.Join(x.Drivers.Take(4).Select(p =>
        {
            var best = p.Laps.Count > 1 ? p.Laps.Min() : -1; bool places = r.Mode != "timetrial" && p.Places.Count > 0;
            var table = p.Laps.Count == 0 ? null : Markup.Of($"<table class=\"tb laps\"><tr><th>Lap</th><th>Time</th>{(places ? Markup.Raw("<th>Place after it</th>") : null)}</tr>{p.Laps.Select((t, i) => Markup.Of($"<tr class=\"{(t == best ? "now" : "")}\"><td>{i + 1}{(t == best ? ", the fastest" : "")}</td><td>{Say.Lap(t)}</td>{(places ? Markup.Of($"<td>{(i < p.Places.Count ? Say.Ordinal(p.Places[i]) : "")}</td>") : null)}</tr>"))}</table>");
            var did = new List<string>(); void Add(int n, string one, string? more = null) { if (n > 0) did.Add(Say.Many(n, one, more)); }
            if (!several) { did.Add(r.Falls is > 0 and double f ? Say.Many((int)f, "fall") : "no falls"); did.Add(r.Walls is > 0 and double w ? Say.Many((int)w, "wall hit") : "no wall hits"); }
            Add(p.Overtakes, "overtake"); Add(p.Items, "item"); if (p.Hit > 0) did.Add($"hit others {Say.Times(p.Hit)}"); if (p.WasHit > 0) did.Add($"was hit {Say.Times(p.WasHit)}");
            return Markup.Of($"{(several ? Markup.Of($"<p class=\"with\">{Draw.RacerPicture(p.Racer, "pc-face")}<b>{(p.Racer != null ? Names.Racer(p.Racer) : "A racer")}</b>{(p.Place is int n && r.Finished ? $", {Say.Ordinal(n)}" : "")}</p>") : null)}{table}{(did.Count > 0 ? Markup.Of($"<p class=\"did\">{Say.Cap(Say.List(did))}.</p>") : null)}");
        })) + (several && (r.Falls > 0 || r.Walls > 0) ? Markup.Of($"<p class=\"did\">Together {Say.Many((int)(r.Falls ?? 0), "fall")} and {Say.Many((int)(r.Walls ?? 0), "wall hit")}.</p>") : Markup.Empty);
    }

    /// <summary>What they chose and what it ran on. Each value leads to all races like it.</summary>
    static Markup SetUp(Screen d, RaceRun r, RaceDetail? x)
    {
        var rows = new List<(string, Markup)> { ("Race", Markup.Of($"{Filter(d, "mode", r.Mode)}{(r.Cc != null ? Markup.Of($", {Filter(d, "cc", r.Cc)}") : null)}{(r.Laps != 3 ? $", {Say.Many(r.Laps, "lap")}" : "")}")) };
        if (r.Skill != null) rows.Add(("AI racers", Filter(d, "skill", r.Skill)));
        if (r.Racer != null) rows.Add(("Racer", Markup.Of($"<a class=\"lk\" href=\"{d.Ask.Go(Place.Racing, "tracks", id: "racer:" + r.Racer)}\">{Names.Racer(r.Racer)}</a>")));
        if (r.Controls != null) { var all = (x?.Controls.Count > 0 ? x.Controls : [r.Controls]).GroupBy(c => c).ToList(); rows.Add(("Controls", Say.List(all.Select((c, i) => { var word = Dims.All["controls"].Label(d.Book, c.Key); return Filter(d, "controls", c.Key, c.Key == "phone" && c.Count() > 1 ? $"{Say.Cap(Say.Word(c.Count()))} phones as controllers" : i > 0 ? Say.Low(word) : word) + (c.Count() > 1 && c.Key != "phone" ? Markup.Of($" ({Say.Times(c.Count())})") : Markup.Empty); })))); }
        if (r.Steering != null) rows.Add(("Steering", Filter(d, "steering", r.Steering)));
        if (r.V is { } v) rows.Add(("Device", Markup.Of($"<a class=\"lk\" href=\"{d.ToDevice(v.Model)}\">{v.Model}</a>{(v.System != null ? ", " + v.System : "")}, {(v.App == "our app" ? "in our app" : v.App == "Home Screen" ? "from the Home Screen" : Dims.All["app"].Say(d.Book, v.App))}")));
        if (r.OnTv) rows.Add(("Screen", Filter(d, "tv", "yes")));
        if (r.Fps is double f) rows.Add(("Picture", Markup.Of($"{Say.Many((int)Math.Round(f), "frame")} a second{(r.Slow is >= .01 and double slow ? $", {Math.Round(slow * 100)}% of them late" : "")}")));
        if (r.V?.Release is { } release) rows.Add(("Release", Markup.Of($"<a class=\"lk\" href=\"{d.To(release)}\">{release.Name}</a>")));
        return Markup.Of($"<dl class=\"kv\">{rows.Select(x => Markup.Of($"<dt>{x.Item1}</dt><dd>{x.Item2}</dd>"))}</dl>");
    }

    /// <summary>What they did after it in a sentence, and all their races of that day in order.</summary>
    static Markup ThatDay(Screen d, RaceRun r, string their)
    {
        if (r.P is not { } p) return Markup.Empty; var that = p.Races.Where(x => x.Day == r.Day).ToList(); bool today = r.Day == DeskClock.Today, you = p.You; var later = p.Days.Where(x => x > r.Day).Select(x => (DateOnly?)x).FirstOrDefault(); int at = that.IndexOf(r), from = Math.Clamp(at - 6, 0, Math.Max(0, that.Count - 13));
        var wait = r.Next is { } next ? (next.At - (r.Ended ?? r.At.AddSeconds(r.Seconds ?? 0))).TotalMinutes : 0; var all = d.Ask.Go(Place.Racing, "all", [new("who", p.Key)]) with { In = Dims.Day(r.Day), You = d.Ask.You || you }; int races = RaceRun.Races(that);
        var say = r.End == "going" ? Markup.Empty : r.Next is { } n ? Markup.Of($"<b>Raced again {(wait < 2 ? "right away" : $"{Gap(wait)} later")}</b>, on <a class=\"lk\" href=\"{d.To(n)}\">{Draw.Track(n.Track)}</a>, and {Draw.Ended(n)}.")
            : later is { } back ? Markup.Of($"<b>Stopped for the day</b>, and came back {Say.OnDay(back)}.") : today ? Markup.Of($"<b>{(p.Here ? "Still here" : "Has not raced again")}</b>{(p.Here ? $", and {(you ? "have" : "has")} not raced again" : "")}.") : Markup.Of($"<b>Stopped for the day</b>, and {(you ? "have" : "has")} not been back since.");
        return Markup.Of($"{(say.IsEmpty ? null : Markup.Of($"<p class=\"big\">{say}</p>"))}{(that.Count > 1 ? Markup.Of($"<ol class=\"daylist\">{that.Skip(from).Take(13).Select(x => Markup.Of($"<li class=\"{(x == r ? "here" : "")}\"><a href=\"{d.To(x)}\"{(x == r ? Markup.Raw(" aria-current=\"true\"") : null)}><span class=\"n m\">{Say.Time(x.At)}</span><span class=\"nm\">{Say.Cap(Draw.Track(x.Track))}</span><span class=\"m\">{Say.Low(Draw.EndedAlone(x))}</span></a></li>"))}</ol>") : null)}<p class=\"s more\">{(that.Count > 13 ? Markup.Of($"<a class=\"lk\" href=\"{all}\">All {Say.Races(races)} of that day</a>") : null)}<a class=\"lk\" href=\"{d.Ask.Go(Place.Today, "all", id: $"{p.Key}@{Dims.Day(r.Day)}") with { You = d.Ask.You || you }}\">{Say.Cap(their)} whole day</a></p>");
    }
}
