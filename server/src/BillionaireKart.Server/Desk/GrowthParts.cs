using BillionaireKart.Server.Analytics;

namespace BillionaireKart.Server.Desk;

/// <summary>What the pages of links, sources, friends, first pages, and apps are made of: the same people, counted each way.</summary>
static class GrowthParts
{
    public static Markup Section(string name, Markup? body) => body is { IsEmpty: false } ? Markup.Of($"<section class=\"sec\"><h2>{name}</h2><div>{body}</div></section>") : Markup.Empty;
    public static Markup Head(string kind, string name, Markup? buttons = null) => Markup.Of($"<div class=\"hd do-top\"><div class=\"wide\"><p class=\"kind\">{kind}</p><h1>{name}</h1></div>{(buttons is { IsEmpty: false } ? Markup.Of($"<div class=\"do\">{buttons}</div>") : null)}</div>");
    /// <summary>How wide a picture in a section is: beside its name, or below it where the page is narrow (desk.css).</summary>
    public static double Wide(Screen d) => d.Room.Sheet >= 560 ? Math.Min(712, d.Room.Sheet - 16) - 136 : d.Room.Sheet - 4;

    /// <summary>These people, or some of them, in the list of all people.</summary>
    public static Ask Folk(View v, Group g, params (string Dim, string Value)[] more)
    {
        // for a period, only the people who were new in it, as this one is, with all that they did in it; the others are all who were here
        var a = v.Ask.Go(Place.People, "all", v.F.Where(f => f.Key != g.Kind.Dim).Append(new(g.Kind.Dim, Dims.Join(Dims.All[g.Kind.Dim], [g.Key], false)))); if (g.Kind.Dim is "came" or "by" or "landed") a = Fresh(v, a);
        foreach (var (dim, value) in more) a = a.With(dim, value); return a;
    }

    /// <summary>Only those who were new in the open period.</summary>
    public static Ask Fresh(View v, Ask a) => v.Span.IsAll ? a : a.With("began", Dims.Both(Dims.All["began"], a["began"], v.Span.Key) ?? a["began"]);

    static readonly string[] Steps = Dims.Steps;
    /// <summary>" new" behind "Nobody", where <see cref="View.New"/> says so.</summary>
    public static string New(View v) => v.New.Length > 0 ? " new" : "";
    /// <summary>"4 people played. Two raced, 2 finished a race and raced again, and 2 came back. Two more only saw the website."</summary>
    /// <param name="way">How they came, where the page is about that: "began here".</param>
    public static Markup Lead(View v, Group g, string did = "played", string? way = null)
    {
        var w = g.Way; int n = w.Played, web = w.OnlyLooked;
        var only = g.Pads ? web == 1 ? "only used their phone as a controller" : "only used their phones as controllers" : "only saw the website";
        var rest = web == 0 ? "" : n > 0 ? $" {Say.Cap(Say.Word(web))} more {only}." : $" {Say.Cap(Say.Word(web))} {(web == 1 ? "person" : "people")} {only}.";
        if (n == 0 && v.Within.Length == 0) return Markup.Of($"<p class=\"lead\"><b>Nobody{v.Phrase(g.Kind.Dim)}{(way != null ? " who " + way : "")} has {did} yet.</b>{rest}</p>");
        var who = v.Who(n, way); if (way != null && who.Length == 0) did = $"{way} and {did}";
        if (n == 0) return Markup.Of($"<p class=\"lead\"><b>Nobody{New(v)}{v.Phrase(g.Kind.Dim)}{who} {did}{v.When}.</b>{rest}</p>");
        int again = w.At[4], back = w.Returned; var facts = n == 1 ? $"They {(w.Raced == 0 ? "did not race" : again > 0 ? "finished a race, raced again" : "raced")}, and {(back > 0 ? "came back" : "have not come back")}."
            : w.Raced == 0 ? $"None raced, and {PeoplePlace.Part(back, n)} came back." : $"{PeoplePlace.First(w.Raced, n)} raced, {PeoplePlace.Part(again, n)} finished a race and raced again, and {PeoplePlace.Part(back, n)} came back.";
        return Markup.Of($"<p class=\"lead\"><b>{Say.Num(n)} {v.New}{(n == 1 ? "person" : "people")}{v.Phrase(g.Kind.Dim)}{who} {did}{v.When}.</b> {facts}{rest}</p>");
    }

    /// <summary>Where each of them stopped. A press leads to those people.</summary>
    public static Markup HowFar(View v, Group g)
    {
        if (g.People.Count == 0) return Markup.Empty; var w = g.Way; bool app = g.Kind.Dim is "ours" or "beta";
        var parts = Steps.Select((k, i) => { var name = i == 0 && g.Pads ? "Only a controller" : Dims.All["far"].Label(v.Book, k); return new Charts.Pair(k, name, name, w.At[i] - (i < 4 ? w.At[i + 1] : 0), w.Back[i] - (i < 4 ? w.Back[i + 1] : 0)); }).Where(p => !app || p.Key != Dims.FoundIt).ToList();
        return Section("How far", Charts.SmallColumns(parts, Wide(v.Screen), new(k => Folk(v, g, ("far", k))), "far") + Charts.SmallKey(parts, Wide(v.Screen), "Came back", "First day only"));
    }

    /// <summary>The people of each day since it began, the new ones apart.</summary>
    public static Markup EachDay(View v, Group g, DateOnly? since = null)
    {
        if (g.People.Count == 0) return Markup.Empty;
        var begins = since ?? g.People.Min(s => s.Visits.Min(x => x.Day)); var first = g.People.Min(s => s.Visits.Min(x => x.Day)); var one = Dims.DayOf(v["day"] ?? ""); if (first < begins) begins = first;
        var from = v.Span.From is { } f && f > begins ? f : begins; var to = v.Span.To is { } t && t < DeskClock.Today ? t : DeskClock.Today; if (one is { } x1) from = to = x1; if (from > to) from = to; int days = to.DayNumber - from.DayNumber;
        var by = days == 0 ? "hour" : days > 100 ? "week" : "day"; bool played = g.Way.Played > 0;
        // on each day everybody who ever came this way, also the ones from before the period, and the same in the list that a press opens
        var scope = g.Kind.Scope(v, g.Key); if (g.Kind.Dim is "came" or "by" or "landed") scope = scope with { Only = null };
        var span = new Span(Span.Key2(from, to), from, to); var c = (scope with { Span = span }).Count(played ? "people" : "found", by, "back");
        var press = new Press(k =>
        {
            var all = v.Ask.Go(Place.People, "all", [.. v.F.Where(f => f.Key != g.Kind.Dim && f.Key != "day"), new(g.Kind.Dim, Dims.Join(Dims.All[g.Kind.Dim], [g.Key], false))]) with { In = by == "hour" ? span.Key : Board.Days(span, by, k) };
            if (by == "hour") all = all.With("hour", k); return played || v["far"] != null ? all : all.With("far", Dims.Least(Dims.FoundIt));
        });
        return Section(by switch { "hour" => "By the hour", "week" => "Each week", _ => "Each day" }, Charts.Columns(c, Wide(v.Screen), press, height: 104, label: by == "hour" ? i => i.Key is "0" or "6" or "12" or "18" ? i.Label : "" : null));
    }

    /// <summary>One thing about them, as rows: where they are, or what they play on. For one or two people the list of them says it.</summary>
    public static Markup Told(View v, Group g, string name, string dim, int least = 3, int most = 6)
    {
        bool played = g.Way.Played > 0; if (g.People.Count < least) return Markup.Empty;
        var c = g.Kind.Scope(v, g.Key).Count(played ? "people" : "found", dim, alone: true); var some = c.Items.Where(i => i.F.N > 0).ToList(); if (some.Count == 0) return Markup.Empty;
        var also = played || v["far"] != null ? Array.Empty<(string, string)>() : [("far", Dims.Least(Dims.FoundIt))]; var x = v.Ask.Go(Place.Explore, "own", Folk(v, g).F) with { M = played ? "people" : "found", By = dim };
        return Section(name, Charts.Rows(v.Book, c with { Items = some }, new(k => Folk(v, g, [(dim, k), .. also]), v[dim]), most, Markup.Of($"<a class=\"br-more\" href=\"{x}\">All {Say.Num(some.Count)}</a>")));
    }

    static readonly string[] Did = ["Only saw the website", "Played, and did not race", "Raced, and did not finish", "Finished one race", "Finished a race, and raced again"];
    /// <summary>Who they are, the ones who got furthest first.</summary>
    public static Markup Who(View v, Group g)
    {
        var d = v.Screen; if (g.People.Count == 0) return Markup.Empty; int most = g.People.Count > 40 ? 5 : 8;
        return Section("Who", Markup.Join(g.People.GroupBy(s => s.Far).OrderByDescending(x => x.Key).Select(x =>
        {
            var all = x.ToList(); int shown = all.Count <= most + 2 ? all.Count : most;
            return Markup.Of($"<div class=\"far-h\"><b>{(x.Key == 0 && g.Pads ? "Only used their phone as a controller" : Did[x.Key])}</b><span class=\"n\">{Say.Num(all.Count)}</span></div><div class=\"fkl\">{all.Take(shown).Select(s => One(d, s))}</div>{(all.Count > shown ? Markup.Of($"<p class=\"rest\"><a class=\"lk\" href=\"{Folk(v, g, ("far", Steps[x.Key]))}\">All {Say.Num(all.Count)}</a></p>") : null)}");
        })));
    }
    static Markup One(Screen d, Seen s)
    {
        int days = s.Visits.Where(x => x.Opened).Select(x => x.Day).Distinct().Count();
        return Draw.PersonRow(d, s.P, Markup.Of($"{string.Join(", ", new[] { Note(s.P), days > 1 ? $"on {Say.Num(days)} days" : "" }.Where(x => x.Length > 0))}"), Markup.Of($"{(s.P.Here ? "now" : Say.DayName(s.Last))}"));
    }
    /// <summary>Where and on what, as far as their name does not say so.</summary>
    static string Note(Person p) => p.NameIs == NameKind.Label ? Draw.Spot(p) : string.Join(", ", new[] { p.Now?.City ?? p.Now?.CountryName, p.Devices[0].Label }.Where(x => !string.IsNullOrEmpty(x)));

    /// <summary>The people that these brought in turn.</summary>
    public static Markup Onward(View v, Group g)
    {
        var d = v.Screen; var via = g.People.Select(s => s.P).Select(p => (P: p, Kids: p.Brought.Where(k => v.You || !k.You).ToList())).Where(x => x.Kids.Count > 0).OrderByDescending(x => x.Kids.Count).ToList(); if (via.Count == 0) return Markup.Empty; int n = via.SelectMany(x => x.Kids).Distinct().Count(), more = via.Count - 4;
        var who = more > 0 ? Markup.Of($"{via.Take(4).Select(x => Markup.Of($"{Draw.NameLink(d, x.P)}, "))}and {Say.Num(more)} more") : Say.List(via.Select((x, i) => Draw.NameLink(d, x.P, i == 0)));
        return Section("And from there", Markup.Of($"<p class=\"big\"><b>{who} brought {Say.Num(n)} more {(n == 1 ? "person" : "people")}.</b></p><div class=\"fkl\">{via.SelectMany(x => x.Kids.Select(k => (x.P, k))).DistinctBy(x => x.k).Take(8).Select(x => Draw.PersonRow(d, x.k, Markup.Of($"by {Draw.Name(x.P, false)}"), Markup.Of($"{Amount(x.k)}")))}</div>"));
    }
    public static string Amount(Person p) => p.Raced > 0 ? Say.Races(p.Raced) : p.FirstPlayed != null ? "never raced" : "only the website";

    /// <summary>An address as text, and a button that takes it along.</summary>
    public static Markup Address(string url) => Section("Address", Markup.Of($"<div class=\"addr\"><p class=\"url\">{Broken(url)}</p><button type=\"button\" class=\"btn\" data-copy=\"{url}\" data-k=\"copy-url\">Copy</button></div>"));
    /// <summary>With the places where a line of it may end: before each part, and not inside a word (admin/link.js does the same).</summary>
    static Markup Broken(string url) => Markup.Join(System.Text.RegularExpressions.Regex.Split(url, "(?<=[^/:])(?=/)|(?=[?&])").Select((s, i) => i > 0 ? Markup.Raw("<wbr>") + Markup.Of($"{s}") : Markup.Of($"{s}")));
    public static Markup Body(params Markup[] sections) => Markup.Of($"<div class=\"secs\">{sections}</div>");
}
