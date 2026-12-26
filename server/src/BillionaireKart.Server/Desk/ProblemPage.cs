using System.Globalization;
using System.Text.RegularExpressions;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Problems;

namespace BillionaireKart.Server.Desk;

/// <summary>The page of one problem: how often, since when, for whom, what those times have in common, and what each of them was doing just before.</summary>
public static partial class ProblemPage
{
    /// <summary>What of a problem is shown, from the address (<see cref="Ask.At"/>): one report, whether all are listed, and what they are narrowed to. "r345~all~model:iPhone 13".</summary>
    sealed record Look(long? Report, bool All, string? Dim, string? Value)
    {
        public static Look Read(string? at)
        {
            var x = new Look(null, false, null, null);
            for (var s = at ?? ""; s.Length > 0;)
            {
                int i = s.IndexOf('~'), c = s.IndexOf(':'); var part = i < 0 ? s : s[..i];
                if (part == "all") x = x with { All = true };
                else if (part[..Math.Min(1, part.Length)] == "r" && long.TryParse(part.AsSpan(1), NumberStyles.None, CultureInfo.InvariantCulture, out long id)) x = x with { Report = id };
                else return c > 0 && Dims.All.ContainsKey(s[..c]) && c + 1 < s.Length ? x with { Dim = s[..c], Value = s[(c + 1)..] } : x;   // the last one, as a value may hold anything
                s = i < 0 ? "" : s[(i + 1)..];
            }
            return x;
        }
        public override string ToString() => string.Join('~', new[] { Report is { } r ? $"r{r}" : null, All ? "all" : null, Dim != null ? $"{Dim}:{Value}" : null }.Where(s => s != null));
        public bool Has(Report r) => Dim == null || Dims.Values(Dims.All[Dim], r).Contains(Value);
        /// <summary>Narrowed by this, or no longer when it was; the latest of what is left is shown then.</summary>
        public Look Pick(string dim, string value) => this with { Report = null, Dim = Dim == dim && Value == value ? null : dim, Value = Dim == dim && Value == value ? null : value };
    }
    static Ask With(Screen d, Look look) => d.Ask with { At = look.ToString() is { Length: > 0 } s ? s : null };

    public static Trouble? Find(DeskBook b, string? id) => id is { Length: > 1 } && id[0] == 'p' && long.TryParse(id.AsSpan(1), NumberStyles.None, CultureInfo.InvariantCulture, out long n) ? b.Problems.Find(p => p.Id == n) ?? TestProblems.Of(b).FirstOrDefault(p => p.Id == n) : null;
    /// <summary>The reports that count, the latest first: all, or only those of others where the owner is left out and somebody else had it too.</summary>
    static List<Report> Counted(Screen d, Trouble p) => [.. p.Reports.Where(r => d.Ask.You || ProblemsPlace.OnlyYours(p) || r.P is not { You: true }).Reverse()];
    static Report? Shown(List<Report> narrowed, Look look) => narrowed.Find(r => r.Id == look.Report) ?? narrowed.FirstOrDefault();

    /// <summary>The report that is shown comes from the database, and so do the problems that only tests had.</summary>
    public static async Task Prepare(Screen d)
    {
        if (d.Ask.Place is not (Place.Problems or Place.Todo)) return; await TestProblems.ReadyAsync(d); if (d.List.Kind == Kind.Devices || d.List.Key == "releases" || Find(d.Book, Shell.Picked(d)) is not { } p) return;
        var look = Look.Read(d.Ask.At); var all = Counted(d, p); var shown = Shown([.. all.Where(look.Has)], look) ?? all.FirstOrDefault(); d.Put(await Steps.LoadAsync(d.Get<KartDb>(), p, shown)); if (shown != null) d.Put(new Told(await Handoff.LoadAsync(d.Get<KartDb>(), p, all, shown)));
    }

    sealed record Told(IReadOnlyList<Told1> Reports);
    /// <summary>What a problem of this kind is.</summary>
    static string What(Trouble p) => p.Kind switch
    {
        ProblemKind.Crash => "It closed by itself.", ProblemKind.Vanished => "It was never heard from again. It crashed, or they closed it.", ProblemKind.Start => "The game did not get to its title.", ProblemKind.Late => "They wanted to race, and a minute later they were not racing.",
        ProblemKind.Error => "Something in the game’s code failed. The game itself went on.", ProblemKind.Picture => "The device stopped drawing the game. The picture was gone until the game drew it again.", ProblemKind.Shader => "The device could not draw a part of the picture.", ProblemKind.File => "A picture, a sound, or a part of the game did not arrive.",
        ProblemKind.Freeze => "The game was there, and nothing moved.", ProblemKind.Online => "They lost the server in the middle of a race.", ProblemKind.Refused => "Our server did not let them race online.", ProblemKind.App => "A part of our app stopped, outside the game.", ProblemKind.Tv => "The game kept running on their own device.", _ => throw new ArgumentOutOfRangeException(nameof(p)),
    };

    // ---- whether it is dealt with ----
    /// <summary>The release it is fixed in: the first one from the moment that was set. Null while that one is still to come.</summary>
    public static Release? FixedIn(DeskBook b, Trouble p) => p is { Status: ProblemStatus.Fixed, FixedFrom: { } from } ? b.Releases.LastOrDefault(r => r.At >= from) : null;
    static Markup State(Screen d, Trouble p, List<Report> all)
    {
        string On(DateTimeOffset? t) => t is { } at ? " " + Say.Said(at) : "";
        if (p.Open) return p.ReopenedAt is { } back ? Markup.Of($"<p class=\"pb-st\"><b>Back again {Say.Said(back)}</b>{(p.FixedAt != null ? $", after it was fixed{On(p.FixedAt)}" : "")}.</p>") : Markup.Empty;
        if (p.Status == ProblemStatus.Ignored) return Markup.Of($"<p class=\"pb-st\"><b>Put aside{On(p.FixedAt)}.</b> New reports do not open it again.</p>");
        var now = FixedIn(d.Book, p); int since = p.FixedAt is { } at ? all.Count(r => r.At > at) : 0;
        Markup Choice(string to, string name, bool on) => Acts.Form(d, "fixed", new() { ["id"] = Id(p), ["in"] = to }, Markup.Of($"<button data-act=\"fixed\" data-k=\"in-{to}\" role=\"menuitemradio\" aria-checked=\"{(on ? "true" : "false")}\">{Draw.Icon("check", on ? "" : "no")}{name}</button>"));
        var menu = Markup.Of($"<template id=\"m-fixed\"><h3>Fixed in</h3>{Choice("next", "The next release", now == null)}{d.Book.Releases.Take(8).Select(r => Choice(r.Key, r.Name + (r.Live ? ", live now" : ""), r == now))}</template>");
        return Markup.Of($"<p class=\"pb-st\"><b>Fixed{On(p.FixedAt)}</b>, in <button type=\"button\" class=\"lk pb-in\" data-menu=\"#m-fixed\" data-k=\"fixed-in\" aria-haspopup=\"menu\">{(now == null ? "the next release" : $"the release of {now.Name}")}{Draw.Icon("down")}</button>. If it is reported from that release or a later one, it opens again.{(since > 0 ? $" It was reported {Say.Times(since)} since, from older releases." : "")}</p>{menu}");
    }
    /// <summary>"Dec 22, 2:57 PM" breaks after its comma, and nowhere else.</summary>
    static string Whole(string s) => s.Replace(' ', '\u00a0').Replace(",\u00a0", ", ");
    static string Id(Trouble p) => p.Id.ToString(CultureInfo.InvariantCulture);

    public static Page? Of(View v, string id)
    {
        var d = v.Screen; if (Find(d.Book, id) is not { } p) return null; bool tests = p.Reports.All(r => r.V == null) && TestProblems.Of(d.Book).Contains(p);
        var look = Look.Read(d.Ask.At); var all = Counted(d, p); var list = all.Where(look.Has).ToList(); if (list.Count == 0) { look = new(null, look.All, null, null); list = all; }
        var r = Shown(list, look); var told = d.Ready<AsSent>(); bool one = all.Count < 2, only = ProblemsPlace.OnlyYours(p); int yours = p.Reports.Count(x => x.P is { You: true }), people = all.Select(x => x.P).OfType<Person>().Distinct().Count(), tv = all.Count(x => x.OnTv);
        var act = p.Open ? Acts.Button(d, "fixed", "Mark fixed", new() { ["id"] = Id(p) }) + Acts.Button(d, "aside", "Put aside", new() { ["id"] = Id(p) }) : Acts.Button(d, "reopen", "Open again", new() { ["id"] = Id(p) });
        var kind = string.Join(" · ", new[] { Dims.KindOne(p.Group), ProblemsPlace.OnText(p) }.OfType<string>());
        var top = Markup.Of($"<div class=\"pb-top\"><div><p class=\"kind\">{kind}{ProblemsPlace.Tags(p, only)}{(tests ? Markup.Raw("<span class=\"tag\">Only our tests</span>") : null)}</p><h1>{p.Title}</h1></div><div class=\"do\">{act}{(r != null && d.Ready<Told>() != null ? CopyAll : null)}</div></div><p class=\"pb-is\">{What(p)}</p>{State(d, p, all)}");
        if (r == null) return new(p.Title, Markup.Of($"<div class=\"pb\">{top}<p class=\"m\">No report of it is kept.</p></div>"));
        static Markup Fact(string v, string n) => Markup.Of($"<div class=\"fg\"><b class=\"n\">{Whole(v)}</b><span>{n}</span></div>");
        var facts = Markup.Of($"<div class=\"fgs\">{Fact(Say.Num(all.Count), all.Count == 1 ? "Report" : "Reports")}{(only ? Fact("Only you", "Had it") : people > 0 ? Fact(Say.Num(people), people == 1 ? "Person" : "People") : null)}{(one ? null : Fact(Say.WhenFull(all[^1].At), "First"))}{Fact(Say.WhenFull(all[0].At), one ? "When" : "Last")}{(tv > 0 ? Fact(Say.Num(tv), "On a TV") : null)}</div>");
        int ours = told?.OnTests ?? 0; var beside = new[] { !only && !d.Ask.You && yours > 0 ? $"You had it too, {Say.Times(yours)}." : "", !tests && ours > 0 ? $"Our test devices had it {Say.Times(ours)}." : "" }.Where(s => s.Length > 0).ToList();
        var body = Markup.Of($"{facts}{(beside.Count > 0 ? Markup.Of($"<p class=\"m s pb-by\">{string.Join(' ', beside)}</p>") : null)}{(one ? null : When(d, all, look) + Common(d, p, all, look))}{Section(one ? "The report" : "Reports", ReportOf(d, p, r, told?.Report, one, tests), Pager(d, list, r, look), "pb-rep", "report")}{(d.Ready<Told>() is { } full ? Agent(Handoff.Write(d, p, all, full.Reports, What(p), tests)) : null)}{(one || tests ? null : WhoHad(d, p, all))}{(one ? null : Table(d, list, all.Count, r, look, tests))}{Elsewhere(d, p)}");
        return new(p.Title, Markup.Of($"<div class=\"pb\">{top}{body}</div>"));
    }
    internal static Markup Section(string name, Markup body, Markup? right = null, string cls = "", string? id = null) => body.IsEmpty ? body : Markup.Of($"<section class=\"dg {cls}\"{(id != null ? Markup.Of($" id=\"{id}\"") : null)}><header><h2>{name}</h2>{right}</header>{body}</section>");

    static readonly Markup CopyAll = Markup.Raw("<button type=\"button\" class=\"btn\" data-copy data-from=\"agent\" data-k=\"copy-agent\">Copy for AI</button>");
    /// <summary>All of it in one text, to be pasted into an agent that finds the cause.</summary>
    static Markup Agent(string text) => Section("For an AI agent", Markup.Of($"<textarea id=\"agent\" class=\"field agent\" readonly rows=\"12\" spellcheck=\"false\" aria-label=\"The problem, written up for an AI agent\">{"\n" + text}</textarea>"), Markup.Raw("<button type=\"button\" class=\"btn go\" data-copy data-from=\"agent\" data-k=\"copy-agent-2\">Copy</button>"), "pb-ai", "for-agent");

    // ---- when ----
    static Markup When(Screen d, List<Report> all, Look look)
    {
        var today = DeskClock.Today; var from = new[] { all[^1].Day.AddDays(-2), today.AddDays(-7) }.Min(); if (from < d.Book.Begins && all[^1].Day >= d.Book.Begins) from = d.Book.Begins; bool weeks = today.DayNumber - from.DayNumber > 100; var by = weeks ? "week" : "day"; var dim = Dims.All[by]; var m = Measures.All["reports"];
        var rows = look.Dim is "day" or "week" ? all : [.. all.Where(look.Has)]; var at = rows.ToLookup(r => dim.Of(r)!); var items = new List<Slot>();
        for (var x = weeks ? Dims.Monday(from) : from; x <= today; x = x.AddDays(weeks ? 7 : 1)) { var k = Dims.Day(x); IReadOnlyList<Fact> these = [.. at[k]]; items.Add(new(k, dim.Label(d.Book, k), Figure.Count(these.Count), these)); }
        return Section("When", Charts.Columns(new(m, dim, null, Figure.Count(rows.Count), rows, items, []), PageWidth(d.Room), new(k => at[k].Any() ? With(d, look.Pick(by, k)) : null, look.Dim == by ? look.Value : null), height: 104, key: false), cls: "when");
    }
    /// <summary>How wide a page is inside, from the room there is.</summary>
    internal static double PageWidth(Room room) => Math.Min(1000, room.Sheet - 16);

    // ---- what they have in common ----
    internal static readonly (string Key, string Name)[] Shared = [("model", "Device"), ("system", "System"), ("app", "App or browser"), ("version", "App version"), ("release", "Release"), ("track", "Track"), ("where", "Country"), ("back", "New or back")];
    /// <summary>How common each value is among all visits, or all races, so that "5 of 6 on an iPhone" can be read beside it.</summary>
    internal static (int N, Dictionary<string, int> Of) Usual(Screen d, Dim dim) => d.Book.Keep($"usual:{dim.Key}:{d.Ask.You}", () => { var rows = new Scope(d.Book, Span.All, [], d.Ask.You).Rows(dim.At == Knows.Race ? From.Races : From.Visits).Select(r => Dims.Values(dim, r).ToList()).Where(l => l.Count > 0).ToList(); return Tuple.Create(rows.Count, rows.SelectMany(l => l).CountBy(v => v).ToDictionary()); }).ToValueTuple();
    static Markup Common(Screen d, Trouble p, List<Report> all, Look look)
    {
        int dark = all.Count(r => r.V == null && !TestProblems.Of(d.Book).Contains(p));
        var blocks = Shared.Select(s => Block(s.Key, s.Name)).ToList(); if (blocks.All(b => b.IsEmpty)) return Markup.Empty;
        return Section("What they have in common", Markup.Of($"<div class=\"cm-g\">{Markup.Join(blocks)}</div>{(dark > 0 && dark < all.Count ? Markup.Of($"<p class=\"m s cm-u\">{(dark == 1 ? "One report says" : $"{Say.Num(dark)} reports say")} less, as the game had not loaded yet.</p>") : null)}"), Markup.Raw("<div class=\"key\"><span><i class=\"k-bar\"></i>these reports</span><span><i class=\"k-us\"></i>all visits, or all races</span></div>"));

        Markup Block(string key, string name)
        {
            var dim = Dims.All[key]; var rows = look.Dim == key ? all : [.. all.Where(look.Has)]; var known = rows.Select(r => Dims.Values(dim, r).ToList()).Where(l => l.Count > 0).ToList(); if (known.Count == 0) return Markup.Empty;
            var items = known.SelectMany(l => l).CountBy(v => v).OrderByDescending(i => i.Value).ThenBy(i => dim.Label(d.Book, i.Key), StringComparer.OrdinalIgnoreCase).ToList(); bool mine = look.Dim == key;
            if (known.Count > 1 && items[0].Value == 1 && !mine) { var shown = items.Take(items.Count > 12 ? 10 : 12).Select((i, n) => Markup.Of($"<span class=\"gw\">{Glyphs.Of(d.Book, key, i.Key)}{(n > 0 && i.Key == "our app" ? i.Key : dim.Label(d.Book, i.Key))}</span>")); return Markup.Of($"<div class=\"cm\"><h3>{name}<span>all different</span></h3><p>{(key == "release" ? Markup.Join(shown.Append(Markup.Of($"{(items.Count > 12 ? $"{Say.Num(items.Count - 10)} more" : "")}")).Select(s => Markup.Of($"<span class=\"ln3\">{s}</span>"))) : Say.List(items.Count > 12 ? shown.Append(Markup.Of($"{Say.Num(items.Count - 10)} more")) : shown))}</p></div>"); }
            var usual = Usual(d, dim); int most = items.Count == 4 ? 4 : 3; bool picked = mine && items.FindIndex(i => i.Key == look.Value) >= most;
            Markup Row(KeyValuePair<string, int> i)
            {
                double part = (double)i.Value / known.Count, others = usual.N > 0 ? (double)usual.Of.GetValueOrDefault(i.Key) / usual.N : 0; var label = dim.Label(d.Book, i.Key); var of = Say.Share(usual.Of.GetValueOrDefault(i.Key), usual.N);
                return Markup.Of($"<a class=\"cm-r\" href=\"{With(d, look.Pick(key, i.Key))}\" data-stay data-k=\"cm-{key}-{i.Key}\" data-now=\"{(mine && look.Value == i.Key ? "true" : "false")}\" data-much=\"{(i.Value > 2 && part >= .5 && others <= part / 2 ? "true" : "false")}\" {Draw.Tip(label, $"{Say.Num(i.Value)} of {Say.Many(known.Count, "report")}", of.Length > 0 ? $"{of} of all {(dim.At == Knows.Race ? "races" : "visits")}" : null)}><span class=\"nm\">{Glyphs.Of(d.Book, key, i.Key)}{label}</span><span class=\"n\"><b>{Say.Num(i.Value)}</b> of {Say.Num(known.Count)}</span><span class=\"ln2\"><i style=\"width:{part * 100}%\"></i>{(usual.N >= Say.EnoughForShare ? Markup.Of($"<u style=\"left:{others * 100}%\"></u>") : null)}</span></a>");
            }
            return Markup.Of($"<div class=\"cm\"><h3>{name}</h3>{items.Take(most).Select(Row)}{(items.Count > most ? Markup.Of($"<details class=\"more\" id=\"cm-{key}\"{(picked ? Markup.Raw(" open") : null)}><summary>{Say.Num(items.Count - most)} more</summary>{items.Skip(most).Take(200).Select(Row)}</details>") : null)}</div>");
        }
    }

    // ---- one report ----
    static Markup Pager(Screen d, List<Report> list, Report r, Look look)
    {
        int at = list.IndexOf(r); var picked = look.Dim == null ? null : Markup.Of($"<span class=\"tok\"><span>{Dims.All[look.Dim].Label(d.Book, look.Value!)}</span><a href=\"{With(d, look with { Report = null, Dim = null, Value = null })}\" data-stay data-k=\"unpick\" aria-label=\"Show all reports\">{Draw.Icon("close")}</a></span>");
        Markup Step(int to, string name, string key, string icon, string which) => to >= 0 && to < list.Count ? Markup.Of($"<a class=\"ib\" href=\"{With(d, look with { Report = to == 0 ? null : list[to].Id })}\" data-stay data-{which} data-k=\"pb-{which}\" aria-label=\"{name}\" title=\"{name} ({key})\">{Draw.Icon(icon)}</a>") : Markup.Of($"<span class=\"ib off\" aria-hidden=\"true\">{Draw.Icon(icon)}</span>");
        return Markup.Of($"<div class=\"pg\">{picked}{(list.Count > 1 ? Markup.Of($"<span class=\"n m\" aria-live=\"polite\">{Say.Num(at + 1)} of {Say.Num(list.Count)}</span>{Step(at - 1, "A later one", "left key", "back", "prev")}{Step(at + 1, "An earlier one", "right key", "next", "next")}") : null)}</div>");
    }
    /// <summary>"After 12 s", "2 h later".</summary>
    internal static string Spell(double minutes) => minutes < 1 ? $"{Math.Max(1, Math.Round(minutes * 60))} s" : minutes < 60 ? $"{Math.Round(minutes)} min" : minutes < 2880 ? $"{Math.Round(minutes / 60)} h" : $"{Math.Round(minutes / 1440)} days";
    /// <summary>What they did after it, which says how much it hurt.</summary>
    static string? Then(Report r, ReportRow? x)
    {
        if (x != null && Steps.Again(x) is { } gap) return $"Opened the game again after {Spell(gap)}";
        if (r.V == null || r.P == null) return null; double over = (r.V.Last - r.At).TotalMinutes; var next = r.P.Visits.Where(v => v.At > r.At).MinBy(v => v.At);
        return r.V.Here ? "Still here" : over >= .5 ? $"Stayed for {(over < Say.Exact ? Say.Minutes(over) : Spell(over))} more" : next != null ? $"Here again {Spell((next.At - r.At).TotalMinutes)} later" : "Not here since";
    }
    static Markup ReportOf(Screen d, Trouble p, Report r, ReportRow? x, bool one, bool tests)
    {
        static Markup Line(string k, Markup? v) => v is { IsEmpty: false } ? Markup.Of($"<div><dt>{k}</dt><dd>{v}</dd></div>") : Markup.Empty; static Markup? Words(string? s) => string.IsNullOrEmpty(s) ? null : Markup.Of($"{s}");
        var v = r.V; var (plain, code) = x != null ? Steps.Facts(p, x) : ([], []); double into = v != null ? (r.At - v.At).TotalMinutes : 0; var spot = r.P != null && Draw.Spot(r.P).Length > 0 ? v?.City ?? v?.Country switch { { } c => Countries.Name(c), _ => null } : null;
        var who = r.P is { } q ? Markup.Of($"<a class=\"fk\" href=\"{d.To(q)}\" style=\"--f:36px\">{Draw.Face(q, 36, flag: false)}<span><span class=\"nm\">{Draw.Name(q)}</span>{Draw.Star(q)}{(spot != null ? Markup.Of($"<br><span class=\"m\">{spot}</span>") : null)}</span></a>") : Markup.Of($"<span class=\"m\">{(tests ? "One of our test devices" : "Not known who")}</span>");
        var device = r.Model.Length > 0 ? Markup.Of($"{(d.Book.Visits.Exists(y => y.Model == r.Model) ? Markup.Of($"<a class=\"lk\" href=\"{d.ToDevice(r.Model)}\">{r.Model}</a>") : Markup.Of($"{r.Model}"))}{(r.System != null ? ", " + r.System : "")}") : Words(r.System);
        var plays = r.App is { } app ? Dims.All["app"].Label(d.Book, app) + (r.Version != null ? ", " + r.Version : "") : null; var release = r.OnRelease is { } rel ? Markup.Of($"<a class=\"lk\" href=\"{d.To(rel)}\">{rel.Name}</a>{(rel.Live ? ", live now" : "")}") : null;
        var track = r.Track is { } t ? Markup.Of($"{(Names.IsTrack(t) ? Markup.Of($"<a class=\"lk\" href=\"{d.ToTrack(t)}\">{Names.Track(t)}</a>") : Markup.Of($"{Names.Track(t)}"))}{(x?.Online == true ? ", online" : "")}") : null;
        return Markup.Of($"""
            <div class="rp"><div class="rp-h">{who}{(one ? null : Markup.Of($"<b class=\"rp-t\">{Say.WhenFull(r.At)}</b>"))}</div>
            <dl>{Line("On", device)}{Line("App or browser", Words(plays))}{Line("Release", release)}{Line("Track", track)}{Line("In the visit", v == null ? null : Words($"After {Spell(Math.Max(into, 1 / 60.0))}{(v.Load is double s ? $", loaded in {s.ToString("0.0", CultureInfo.InvariantCulture)} s" : "")}"))}{Line("Then", Words(Then(r, x)))}{Line("Why", x == null ? null : Words(Steps.Why(p, x)))}{plain.Select(f => Line(f.Item1, Words(f.Item2)))}</dl>
            {(x != null ? Steps.Of(p, x) + CodeOf(p, r, x, code) : null)}</div>
            """);
    }

    // ---- the code's own words ----
    [GeneratedRegex(@"^([\w./-]+\.(?:js|html)):(\d+)")]
    private static partial Regex SourceLine();
    const string Repository = "https://github.com/OkGoDoIt/Billionaire-Kart";
    static bool IsSha(string? s) => s is { Length: >= 7 and <= 64 } && s.All(char.IsAsciiHexDigitLower);
    /// <summary>What changed in a release, on GitHub, where the words of each change are.</summary>
    public static string? Changes(Release r, Release? before) => !IsSha(r.Sha) ? null : before != null && IsSha(before.Sha) ? $"{Repository}/compare/{before.Sha}...{r.Sha}" : $"{Repository}/commit/{r.Sha}";
    /// <summary>A line of the code as it was in that version. "(column" stands where only the published file is known.</summary>
    static Markup CodeLine(string line, string? build) => IsSha(build) && !line.Contains("..", StringComparison.Ordinal) && !line.Contains("(column ", StringComparison.Ordinal) && SourceLine().Match(line) is { Success: true } m
        ? Markup.Of($"<a class=\"lk\" href=\"{Repository}/blob/{build}/{m.Groups[1].Value}#L{m.Groups[2].Value}\" target=\"_blank\" rel=\"noopener\">{line}</a>") : Markup.Of($"{line}");
    static Markup CodeOf(Trouble p, Report r, ReportRow x, List<(string, string)> more)
    {
        var place = ProblemsPlace.CodePlace(p); var stack = x.Stack?.Split('\n', StringSplitOptions.RemoveEmptyEntries) ?? []; var facts = new List<(string Name, string Value)>(); if (place != null) facts.Add(("Where", place)); if (x.Message is { Length: > 0 } m) facts.Add(("Message", m));
        if (x.Build is { Length: > 0 } b) facts.Add(("Version", b[..Math.Min(7, b.Length)] + (x.AppVersion != null ? $", app {x.AppVersion}" : "") + (x.Edition is { Length: > 0 } e ? $", {e} edition" : ""))); facts.AddRange(more); if (facts.Count == 0 && stack.Length == 0) return Markup.Empty;
        return Markup.Of($"<details class=\"cd\" id=\"code\"><summary>In the code’s own words{Draw.Icon("down")}</summary><div class=\"in\"><dl class=\"kv\">{facts.Select(f => Markup.Of($"<dt>{f.Name}</dt><dd>{f.Value}</dd>"))}</dl>{(stack.Length > 0 ? Markup.Of($"<pre tabindex=\"0\" aria-label=\"Stack\">{Markup.Join(stack.Select((l, i) => Markup.Of($"{(i > 0 ? "\n" : "")}{CodeLine(l, x.Build)}")))}</pre>") : null)}</div></details>");
    }

    // ---- who, and every report ----
    static Markup WhoHad(Screen d, Trouble p, List<Report> all)
    {
        const int Most = 16; var folks = all.Where(r => r.P != null).GroupBy(r => r.P!).OrderByDescending(g => g.Count()).ThenByDescending(g => g.Max(r => r.At)).ToList(); int unknown = all.Count(r => r.P == null); if (folks.Count == 0) return Markup.Empty;
        // where it kept somebody from opening the game, they only saw the website
        var with = d.Ask.Go(Place.People, "all", [new("problem", Id(p))]) with { In = null }; if (all.Exists(r => r.V is { Opened: false })) with = with.With("far", Dims.Least(Dims.FoundIt));
        var more = folks.Count > Most ? Markup.Of($"<a class=\"br-more\" href=\"{with}\" data-k=\"who-more\">All {Say.Num(folks.Count)}</a>") : null;
        return Section("Who had it", Markup.Of($"<div class=\"folk\">{folks.Take(Most).Select(g => Draw.PersonRow(d, g.Key, Markup.Of($"{(g.Count() > 1 ? Say.Times(g.Count()) : Draw.Spot(g.Key))}")))}</div>{more}{(unknown > 0 ? Markup.Of($"<p class=\"m s\">It is not known who the other {(unknown == 1 ? "one was" : $"{Say.Num(unknown)} were")}.</p>") : null)}"));
    }
    static Markup Table(Screen d, List<Report> list, int all, Report shown, Look look, bool tests)
    {
        const int Few = 12, Most = 500; int n = look.All ? Math.Min(list.Count, Most) : list.Count <= Few + 2 ? list.Count : Few; bool tracks = list.Exists(r => r.Track != null), apps = list.Exists(r => r.App != null);
        Markup Row(Report r) => Markup.Of($"<tr{(r == shown ? Markup.Raw(" aria-current=\"true\"") : null)}><td><a href=\"{With(d, look with { Report = r == list[0] ? null : r.Id })}\" data-stay data-see=\"report\" data-k=\"rt-{r.Id}\">{Whole(Say.WhenFull(r.At))}</a></td>{(tests ? null : Markup.Of($"<td>{(r.P != null ? Draw.Name(r.P) : "Not known who")}</td>"))}<td>{r.Model}{(r.System != null ? Markup.Of($"<br><span class=\"m s\">{r.System}</span>") : null)}</td>{(apps ? Markup.Of($"<td class=\"c-app\">{(r.App is { } app ? Dims.All["app"].Label(d.Book, app) : "Not known")}{(r.Version != null ? Markup.Of($"<br><span class=\"m s\">{r.Version}</span>") : null)}</td>") : null)}<td class=\"c-rel\">{r.OnRelease?.Name ?? "Not known"}</td>{(tracks ? Markup.Of($"<td>{(r.Track != null ? Names.Track(r.Track) : "")}</td>") : null)}</tr>");
        var button = list.Count > Few + 2 ? Markup.Of($"<a class=\"br-more\" href=\"{With(d, look with { All = !look.All })}\" data-stay data-k=\"rt-all\">{(look.All ? "Fewer" : $"All {Say.Num(list.Count)}")}</a>{(look.All && list.Count > Most ? Markup.Of($"<p class=\"m s\">The latest {Say.Num(Most)}.</p>") : null)}") : null;
        return Section("All reports", Markup.Of($"<div class=\"tw\"><table class=\"tb rt\"><thead><tr><th>When</th>{(tests ? null : Markup.Raw("<th>Who</th>"))}<th>Device</th>{(apps ? Markup.Raw("<th class=\"c-app\">App or browser</th>") : null)}<th class=\"c-rel\">Release</th>{(tracks ? Markup.Raw("<th>Track</th>") : null)}</tr></thead><tbody>{list.Take(n).Select(Row)}</tbody></table></div>{button}"), look.Dim != null ? Markup.Of($"<span class=\"m s n\">{Say.Num(list.Count)} of {Say.Num(all)}</span>") : null);
    }

    /// <summary>The same thing on other devices is a problem of its own.</summary>
    static Markup Elsewhere(Screen d, Trouble p)
    {
        var others = ProblemsPlace.Hits(new(d.Book, Span.All, [], d.Ask.You)).Where(h => h.P != p && h.P.Title == p.Title && ProblemsPlace.OnText(p) != null).ToList();
        return others.Count == 0 ? Markup.Empty : Section("The same elsewhere", Markup.Of($"<div>{others.Select(h => HitLine(d, h, h.P.Open ? Say.DayName(h.Last) : null))}</div>"));
    }
    /// <summary>A problem as a line on another page.</summary>
    internal static Markup HitLine(Screen d, Hit h, string? right, Markup? tag = null, bool status = true)
    {
        var note = Say.Cap(string.Join(" · ", new[] { Dims.KindOne(h.P.Group), ProblemsPlace.Amount(h), ProblemsPlace.OnText(h.P) }.OfType<string>()));
        return Markup.Of($"<a class=\"rr pl\" href=\"{d.To(h.P)}\">{ProblemsPlace.Dot(h.P)}<span><span class=\"nm\">{h.P.Title}</span>{tag}{ProblemsPlace.Tags(h.P, h.OnlyYou, fresh: false, status)}<br><span class=\"m s\">{note}</span></span><span class=\"r m s\">{right}</span></a>");
    }
}
