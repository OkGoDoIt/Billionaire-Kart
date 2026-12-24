using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Rooms;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Desk;

/// <summary>One person's part in a race online: from their own visit, from the rated record, or from both.</summary>
public sealed record Part(Person? P, string Name, RaceRun? Run, RaceResult? Result)
{
    /// <summary>The name in the middle of a sentence. Only what is no name has a small letter there.</summary>
    public string Inside => P is { You: true } ? "you" : P == null && Name is Removed or Test ? Say.Low(Name) : Name;
    public const string Removed = "Somebody removed", Test = "One of our tests";
    public string? Racer => Run?.Racer ?? Result?.Racer;
    /// <summary>The rated record knows the order of everybody. Without it, only who finished has a place.</summary>
    public int? Place => Result != null ? Result.Estimated ? null : Result.Rank : Run?.Place;
    public double? Seconds => Result is { Estimated: false, TimeSeconds: double s } ? s : Run?.Seconds;
}

/// <summary>One race online with everybody in it.</summary>
public static class OnlinePage
{
    /// <summary>Everybody who drove in it, in the order in which they finished.</summary>
    public static IReadOnlyList<Part> Parts(DeskBook b, Meet m) => b.Keep("parts:" + m.Key, () =>
    {
        var results = (m.Rated?.Results ?? []).Where(r => r.CpuLevel == null).ToList(); var all = new List<Part>();
        Person? Who(RaceResult r) => r.PlayerId is Guid id ? b.ByAny.GetValueOrDefault(id) : null;
        foreach (var run in m.Runs)
        {
            var mine = results.Where(r => run.P != null && Who(r) == run.P).OrderByDescending(r => r.PlayerId == run.V?.Player).ThenByDescending(r => r.Racer == run.Racer).FirstOrDefault(); if (mine != null) results.Remove(mine);
            all.Add(new(run.P, Draw.Name(run.P), run, mine));
        }
        // who has no visit on record, or deleted what they had
        foreach (var r in results) all.Add(new(Who(r), Who(r) is { } p ? Draw.Name(p) : r.PlayerId is Guid id && b.Strangers.TryGetValue(id, out var s) ? s.Test ? Part.Test : s.Name : Part.Removed, null, r));
        return (IReadOnlyList<Part>)[.. all.OrderBy(p => p.Place ?? 99).ThenBy(p => p.Result?.Rank ?? 99).ThenByDescending(p => p.Run?.Progress ?? 0)];
    });
    public static int Size(DeskBook b, Meet m) => Parts(b, m).Count;
    /// <summary>"Nia, Imran, and Bex". Somebody on two devices is said once.</summary>
    public static string Names(DeskBook b, Meet m)
    {
        var all = Parts(b, m).GroupBy(p => p.P != null ? (object)p.P : p.Name == Part.Removed ? p : p.Name).Select((g, i) => (g.First(), N: g.Count(), I: i)).ToList();
        return Say.List(all.Select(x => (x.I > 0 ? x.Item1.Inside : x.Item1.Name) + (x.N > 1 ? $" on {Say.Mid(x.N)} devices" : "")));
    }
    /// <summary>How many karts were in it.</summary>
    static int Field(IReadOnlyList<Part> parts, Meet m) => m.Rated?.Results.Count is > 0 and int n ? n : Math.Max(parts.Count, Math.Max(parts.Max(p => p.Place ?? 0), m.Runs.Count > 0 ? m.Runs.Max(r => r.Field) : 0));
    public static string Kind(Meet m) => $"{(m.Public ? "in a public room" : "in a friends’ room")}{(m.Rated != null ? ", rated" : "")}";

    public static Page Of(View v, Meet m)
    {
        var d = v.Screen; var parts = Parts(v.Book, m); int field = Field(parts, m), ai = Math.Max(0, field - parts.Count); var going = m.Runs.Where(r => r.End == "going").ToList(); var cc = m.Runs.FirstOrDefault(r => r.Cc != null)?.Cc ?? (m.Rated?.Cc is > 0 and int c ? c.ToString(System.Globalization.CultureInfo.InvariantCulture) : null);
        var placed = parts.Where(p => p.Place != null).ToList(); var first = placed.FirstOrDefault(); var second = placed.ElementAtOrDefault(1); var gap = first?.Seconds is double a && second?.Seconds is double z ? z - a : -1;
        var lead = going.Count > 0 ? Markup.Of($"<b>Racing now, on lap {going.Max(r => r.Lap)}.</b>") : first == null ? Markup.Raw("<b>Nobody finished.</b>")
            : Markup.Of($"<b>{first.Name} {(first.Place == 1 ? "won" : $"finished {Say.Ordinal(first.Place!.Value)}")}</b>{(second != null && gap >= 0 ? $", {gap.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture)} seconds ahead of {(second.Inside)}" : "")}.");
        var skill = m.Rated?.Level is { } l ? Wire.Name(l) : m.Runs.FirstOrDefault(r => r.Skill != null)?.Skill;
        lead += Markup.Of($" {(parts.Count == 1 ? "One person" : $"{Say.Cap(Say.Word(parts.Count))} people")}{(ai > 0 ? $" and {Say.Mid(ai)} {(skill != null ? Dims.Skill(skill) + " " : "")}AI {(ai == 1 ? "racer" : "racers")}" : "")}{(cc != null ? $", at {cc} cc" : "")}.");
        return new($"Online race on {Draw.Track(m.Track)}", Markup.Of($"""
            {RacePage.Head(d, m.Track, $"{Say.WhenFull(m.At)}, {Kind(m)}", RacingActs.VoidButton(d, m), m.Rated is { Voided: true })}
            <p class="lead">{lead}</p>
            <div class="secs">{(placed.Count > 0 ? RacePage.Sec("Finish", Finish(parts, field)) : null)}{RacePage.Sec(going.Count > 0 ? "Who" : "Results", Standings(d, m))}{RacePage.Sec("What broke", Broke(d, m))}{InRoom(d, m)}</div>
            """));
    }

    /// <summary>Who is not on record has the face they drove with.</summary>
    static Markup Face(Part p, int size) => p.P == null && p.Racer is { } r && BillionaireKart.Server.Analytics.Names.IsRacer(r) ? Markup.Of($"<span class=\"face\" style=\"--f:{size}px\">{Draw.RacerPicture(r, "")}</span>") : Draw.Face(p.P, size, flag: false, dot: false);

    /// <summary>The finish as it was: a face where a person came in, and the AI racers between them.</summary>
    public static Markup Finish(IReadOnlyList<Part> parts, int field, RaceRun? here = null)
    {
        var at = parts.Where(p => p.Place != null).GroupBy(p => p.Place!.Value).ToDictionary(g => g.Key, g => g.First()); int size = Math.Clamp(Math.Max(field, at.Keys.DefaultIfEmpty(0).Max()), 1, 12);
        return Markup.Of($"<ol class=\"finish\">{Enumerable.Range(1, size).Select(i => { var p = at.GetValueOrDefault(i); return Markup.Of($"<li class=\"{(p != null ? "us" : "")} {(here != null && p?.Run == here ? "here" : "")}\">{(p != null ? Face(p, 36) : Markup.Raw("<span class=\"ai\" aria-hidden=\"true\"></span>"))}<span class=\"n\">{Say.Ordinal(i)}</span><span class=\"vh\">{(p != null ? p.Name : "An AI racer")}</span></li>"); })}</ol>");
    }

    /// <summary>Everybody with their place and time. A rated race that counts also has what it did to their valuation, and any rated one the AI racers among them.</summary>
    public static Markup Standings(Screen d, Meet m, RaceRun? here = null)
    {
        var parts = Parts(d.Book, m); var rated = m.Rated; bool counts = rated is { Voided: false }; var best = parts.Select(p => p.Seconds).OfType<double>().DefaultIfEmpty(0).Min(); bool next = parts.Any(p => p.Run?.End is not (null or "going"));
        var rows = parts.Select(p => (Place: p.Place, Order: p.Result?.Rank ?? p.Place ?? 90, Row: Row(p))).ToList();
        if (rated != null) rows.AddRange(rated.Results.Where(r => r.CpuLevel != null).Select(r => (Place: (int?)r.Rank, Order: r.Rank, Row: Markup.Of($"<tr class=\"cpu\"><td>{Say.Ordinal(r.Rank)}</td><td>{BillionaireKart.Server.Analytics.Names.Racer(r.Racer)}, an AI racer</td><td>{(r.TimeSeconds is double s && !r.Estimated ? Say.Lap(s) : "did not finish")}</td>{(counts ? Markup.Raw("<td></td>") : null)}{(next ? Markup.Raw("<td class=\"then\"></td>") : null)}</tr>"))));
        return Markup.Of($"<table class=\"tb results\"><tr><th>Place</th><th>Who</th><th>Time</th>{(counts ? Markup.Raw("<th>Valuation</th>") : null)}{(next ? Markup.Raw("<th class=\"then\">Then</th>") : null)}</tr>{rows.OrderBy(r => r.Order).Select(r => r.Row)}</table>");

        Markup Row(Part p)
        {
            var end = p.Result is { Absent: true, Estimated: true } ? "Left" : p.Run != null && !p.Run.Finished ? p.Run.End switch { "going" => "Racing", "quit" => "Gave up", "restarted" => "Started over", "crashed" => "Crashed", _ => "Closed the game" } : "Did not finish";
            var note = Markup.Of($"{(p.Racer is { } r ? $"as {BillionaireKart.Server.Analytics.Names.Racer(r)}" : "")}{(p.Run?.V is { } visit ? $", on {visit.Model}" : "")}{(p.Run is { OnTv: true } ? ", on a TV" : "")}");
            var who = p.P != null ? Draw.PersonRow(d, p.P, note) : Markup.Of($"<span class=\"fk\">{Face(p, 26)}<span><span class=\"nm\">{p.Name}</span> <span class=\"m\">{note}</span></span></span>");
            var time = p.Seconds is double s ? Markup.Of($"{(p.Run != null ? Markup.Of($"<a class=\"lk\" href=\"{d.To(p.Run)}\">{Say.Lap(s)}</a>") : Markup.Of($"{Say.Lap(s)}"))}{(s > best ? Markup.Of($"<br><span class=\"m s\">+{(s - best).ToString("0.0", System.Globalization.CultureInfo.InvariantCulture)} s</span>") : null)}")
                : p.Run != null ? Markup.Of($"<a class=\"lk\" href=\"{d.To(p.Run)}\">on lap {p.Run.Lap}</a>") : Markup.Empty;
            return Markup.Of($"<tr class=\"{(here != null && p.Run == here ? "now" : "")}\"><td>{(p.Place is int n ? Say.Ordinal(n) : end)}</td><td>{who}</td><td>{time}</td>{(counts ? Markup.Of($"<td>{Worth(p.Result)}</td>") : null)}{(next ? Markup.Of($"<td class=\"then m\">{(p.Run == null || p.Run.End == "going" ? "" : p.Run.Next != null ? "raced again" : "stopped")}</td>") : null)}</tr>");
        }
    }
    static Markup Worth(RaceResult? r)
    {
        if (r is { Voided: true }) return Markup.Raw("Too fast<br><span class=\"m s\">not rated</span>"); if (r?.ValuationAfter is not long after) return Markup.Empty;
        long by = after - (r.ValuationBefore ?? after); return Markup.Of($"${Say.Num(after)}<br><span class=\"s {(by > 0 ? "up" : by < 0 ? "down" : "m")}\">{(by == 0 ? "no change" : $"{(by > 0 ? "+" : "−")}${Say.Num(Math.Abs(by))}")}</span>");
    }

    static Markup Broke(Screen d, Meet m)
    {
        var all = m.Runs.SelectMany(r => RacePage.Trouble(r).Select(x => (Run: r, Report: x))).OrderBy(x => x.Report.At).ToList(); if (all.Count == 0) return Markup.Empty;
        return Markup.Of($"<div>{all.Select(x => RacePage.TroubleRow(d, x.Report, x.Run, named: true))}</div>");
    }

    /// <summary>The other races in the same room on that day.</summary>
    public static Markup InRoom(Screen d, Meet m, Markup? extra = null)
    {
        var all = d.Book.Meets.Concat(d.Book.Unseen).Where(x => x.Room == m.Room && x.Day == m.Day && x.Public == m.Public).OrderBy(x => x.At).ToList(); if (all.Count < 2 || m.Room.Length == 0) return Markup.Empty; int at = all.IndexOf(m), from = Math.Clamp(at - 6, 0, Math.Max(0, all.Count - 13));
        return RacePage.Sec("In this room", Markup.Of($"<p class=\"big\"><b>Race {at + 1} of {all.Count}</b></p><ol class=\"daylist\">{all.Skip(from).Take(13).Select(x => Markup.Of($"<li class=\"{(x == m ? "here" : "")}\"><a href=\"{d.To(x)}\"{(x == m ? Markup.Raw(" aria-current=\"true\"") : null)}><span class=\"n m\">{Say.Time(x.At)}</span><span class=\"nm\">{Say.Cap(Draw.Track(x.Track))}</span><span class=\"m\">{Say.People(Size(d.Book, x))}</span></a></li>"))}</ol>"));
    }
}

/// <summary>The rooms that are open at this moment, as the server that holds them says.</summary>
public sealed record RoomsNow(IReadOnlyList<RoomsNow.One> Rooms)
{
    public sealed record Seat(Guid Id, string? Typed, bool Away, bool Beside, bool Screen);
    public sealed record One(string Code, bool Public, Phase Phase, string? Track, (int At, int Of)? Cup, IReadOnlyList<Seat> Seats);

    /// <summary>Asked for before the list of races online is drawn. A room of our own tests alone is not one of them.</summary>
    public static async Task Ask(Screen d)
    {
        if (d.Ask.Place != Place.Racing || d.List.Key != "online") return; var all = new List<One>();
        foreach (var room in d.Get<RoomManager>().Rooms.Values.OrderByDescending(r => r.IsPublic).ThenBy(r => r.Code)) await RoomManager.WithRoom(room, r =>
        {
            if (!r.Closed && r.Members.Count > 0) all.Add(new(r.Code, r.IsPublic, r.Phase, r.Phase == Phase.Race ? r.Race?.TrackId : r.Phase == Phase.Results ? r.Last?.TrackId : null, r.Phase != Phase.Lobby && r.Cup is { Tracks.Count: > 0 } c ? (c.Index + 1, c.Tracks.Count) : null,
                [.. r.Members.Select(m => new Seat(m.Device, r.IsPublic ? null : m.Name, !m.Connected && m.LocalTo == null, m.LocalTo != null, m.DisplayOnly))]));
            return Task.CompletedTask;
        });
        if (all.Count == 0) return;
        var unknown = all.SelectMany(r => r.Seats).Select(s => s.Id).Where(id => !d.Book.ByAny.ContainsKey(id)).Distinct().ToList();
        if (unknown.Count > 0)
        {
            var tests = (await d.Get<KartDb>().AnalyticsVisits.Where(v => v.Automated && v.PlayerId != null && unknown.Contains(v.PlayerId.Value)).Select(v => v.PlayerId!.Value).Distinct().ToListAsync()).ToHashSet(); all.RemoveAll(r => r.Seats.All(s => tests.Contains(s.Id)));
        }
        if (!d.Ask.You) all.RemoveAll(r => r.Seats.All(s => d.Book.ByAny.GetValueOrDefault(s.Id) is { You: true }));
        if (all.Count > 0) d.Put(new RoomsNow(all));
    }

    /// <summary>Above the list while nothing is narrowed. Without an open room there is nothing.</summary>
    public static Markup Draw(View v) => v.Bare && v.Span.Has(DeskClock.Today) && v.Screen.Ready<RoomsNow>() is { } now ? Markup.Of($"<section class=\"rooms\"><h2 class=\"gh\">Rooms now</h2>{now.Rooms.Select(r => Room(v.Screen, r))}</section>") : Markup.Empty;

    static Markup Room(Screen d, One r)
    {
        var people = r.Seats.Where(s => !s.Beside).Select(s => (Seat: s, P: d.Book.ByAny.GetValueOrDefault(s.Id))).ToList(); int beside = r.Seats.Count(s => s.Beside);
        // the race that is going, where the visit of somebody in it has told of it
        var run = r.Phase == Phase.Race ? people.Select(x => x.P?.Races.LastOrDefault()).FirstOrDefault(x => x is { End: "going" } && x.Track == r.Track) : null; var track = r.Track is { } t ? BillionaireKart.Server.Analytics.Names.Track(t) : null;
        var does = r.Phase switch { Phase.Lobby => "In the lobby", Phase.Track => "Choosing a track", Phase.Race => $"Racing on {track ?? "a track"}{(run != null ? $", lap {run.Lap}" : "")}", Phase.Results => track != null ? $"Looking at the results of {track}" : "Looking at the results", _ => throw new ArgumentOutOfRangeException(nameof(r)) };
        var names = people.Select((x, i) =>
        {
            var name = x.P != null ? Desk.Draw.NameLink(d, x.P, i == 0) : Markup.Of($"{(x.Seat.Typed is { Length: > 0 } typed ? $"“{typed}”" : i == 0 ? "Somebody new" : "somebody new")}"); var as1 = x.P != null && x.Seat.Typed is { Length: > 0 } own && !x.P.Name.Equals(own, StringComparison.OrdinalIgnoreCase) ? $"as “{own}”" : null;
            var notes = new[] { as1, x.Seat.Screen ? "only a screen" : null, x.Seat.Away ? "away" : null }.OfType<string>().ToList(); return name + (notes.Count > 0 ? Markup.Of($" <span class=\"m\">({string.Join(", ", notes)})</span>") : Markup.Empty);
        }).ToList();
        if (beside > 0) names.Add(Markup.Of($"{(beside == 1 ? "somebody" : Say.People(beside))} on the same device"));
        return Markup.Of($"<div class=\"room\">{(r.Track != null ? Desk.Draw.TrackPicture(r.Track) : Markup.Of($"<span class=\"pic\">{Glyphs.Of(d.Book, "came", "A friend’s room")}</span>"))}<div><p class=\"nm\">{Say.List(names)}</p><p class=\"sb\"><i class=\"on\"></i>{(run?.Meet is { } m ? Markup.Of($"<a class=\"lk\" href=\"{d.To(m)}\">{does}</a>") : Markup.Of($"{does}"))}{(r.Cup is var (at, of) ? $", race {at} of {of} in a cup" : "")} · {(r.Public ? "public room" : "friends’ room")} {r.Code}</p></div></div>");
    }
}
