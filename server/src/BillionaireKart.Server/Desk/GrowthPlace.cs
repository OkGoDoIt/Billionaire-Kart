using BillionaireKart.Server.Analytics;

namespace BillionaireKart.Server.Desk;

/// <summary>The same people, gathered by one thing: the link they came by, the friend who brought them, the app they play in. A list has a row for each, and
/// the page of one is counted from the same visits.</summary>
/// <param name="Dim">What they are gathered by, which is also the filter that finds them in other places.</param>
/// <param name="Of">Who belongs in the list at all.</param>
public sealed record Gathering(string Dim, Func<View, Func<Fact, bool>> Of)
{
    string Label(DeskBook b, string key) => Dims.All[Dim].Label(b, key);
    /// <summary>What was typed looks for the groups, and the figures beside the list follow.</summary>
    public Func<View, Func<Fact, bool>?> Only => v =>
    {
        var of = Of(v); if (v.Q.Length == 0) return of; var d = Dims.All[Dim]; var says = new Dictionary<string, bool>();
        return f => of(f) && Dims.Values(d, f).Any(k => says.TryGetValue(k, out bool yes) ? yes : says[k] = v.Says(Label(v.Book, k)));
    };
    public IReadOnlyList<Group> Groups(View v)
    {
        var d = Dims.All[Dim]; var by = new Dictionary<string, List<Visit>>();
        foreach (var x in v.Scope.Rows(From.Everything).Cast<Visit>()) foreach (var k in Dims.Values(d, x)) { if (!by.TryGetValue(k, out var l)) by[k] = l = []; l.Add(x); }
        return [.. by.Select(g => Group.Of(this, v, v.Scope, g.Key, g.Value)).OrderByDescending(g => g.N).ThenByDescending(g => g.Web).ThenBy(g => g.Name, StringComparer.OrdinalIgnoreCase)];
    }
    /// <summary>What the page of one is counted from: the list's filters and period, whatever is typed.</summary>
    public Scope Scope(View v, string key) => new(v.Book, v.Span, [.. v.F.Where(x => x.Key != Dim), new(Dim, Dims.Join(Dims.All[Dim], [key], false))], v.You, Of(v));
    public Group One(View v, string key) { var s = Scope(v, key); return Group.Of(this, v, s, key, s.Rows(From.Everything).Cast<Visit>()); }
}

/// <summary>One of them, with its people.</summary>
public sealed record Group(Gathering Kind, string Key, string Name, IReadOnlyList<Seen> People, Way Way, bool Looked)
{
    public static Group Of(Gathering kind, View v, Scope s, string key, IEnumerable<Visit> visits)
    {
        var people = Seen.Of(s, visits); return new(kind, key, Dims.All[kind.Dim].Label(v.Book, key), people, Way.Of(people), PeoplePlace.Lookers(v));
    }
    /// <summary>Its number in the list: who played, or in a list of those who only looked, who did that.</summary>
    public int N => Looked ? Way.Found : Way.Played;
    public int Web => Looked ? 0 : Way.OnlyLooked;
    /// <summary>They held a phone for a game on somebody else's screen, and saw no website.</summary>
    public bool Pads => Kind.Dim == "came" && Key == "A friend’s screen";
    /// <summary>"2 raced · 2 came back · 2 only the website".</summary>
    public IEnumerable<string> Bits(View v) => new[] { N == 0 || Looked || v["far"] != null ? null : Way.Raced > 0 ? $"{Say.Num(Way.Raced)} raced" : "none raced", N > 0 && Way.Returned > 0 && v["back"] == null ? $"{Say.Num(Way.Returned)} came back" : null, Web > 0 ? $"{Say.Num(Web)} only {(Pads ? "as a controller" : "the website")}" : null }.OfType<string>();
}

/// <summary>How people get here, and through whom.</summary>
public static class GrowthPlace
{
    /// <summary>Those who were here for the first time in the period.</summary>
    static Func<Fact, bool> New(View v, Func<Person, bool>? and = null) { var span = v.Span; return f => f.P is { } p && span.Has(p.FirstDay) && (and == null || and(p)); }
    /// <summary>"Nobody in Japan came from “zz” today."</summary>
    static Func<View, Markup> None(string did, string from, bool fresh = true) => v => Markup.Of($"Nobody{(fresh ? GrowthParts.New(v) : "")}{v.Phrase()}{(fresh ? v.Who(1) : "")} {(v.Q.Length > 0 ? $"{from} “{v.Q}”" : did)}{v.Within}.");
    static bool Website(string? page) => page != null && Entrance.IsWebsite(page.Split(':')[0]);
    static bool InApp(Fact f) => (f as Visit ?? f.V)?.App == "our app";

    public static readonly Gathering
        ByLink = new("came", v => New(v, p => p.Came.Link != null)), BySource = new("came", v => New(v)), ByFriend = new("by", v => New(v, p => p.By != null)),
        ByApp = new("ours", _ => InApp), ByPage = new("landed", v => New(v, p => Website(p.Visits[0].Began)));

    static Markup Row(Markup? lead, string name, IEnumerable<string> bits, int n) => Markup.Of($"{lead}<span><span class=\"nm\">{name}</span><br><span class=\"sb\">{string.Join(" · ", bits)}</span></span><span class=\"tm n\"><b>{Say.Num(n)}</b></span>");
    static Item Item(View v, Group g, string cls, Func<Markup?> lead, params IEnumerable<string> after) => new(g.Key, null, () => Row(lead(), g.Name, [.. g.Bits(v), .. after], g.N), cls) { Of = g };
    /// <summary>Everybody in the list, once, however many of its groups they are in.</summary>
    static Way All(View v) => Way.Of(PeoplePlace.Seen(v));
    static int Shown(View v, Way w) => PeoplePlace.Lookers(v) ? w.Found : w.Played;

    // ---- links ----
    /// <summary>The links that belong in the list: all of them, and in a period or with a filter only the ones it says something of.</summary>
    static List<(PostedLink Link, Group Group)> LinksOf(View v)
    {
        var by = ByLink.Groups(v).ToDictionary(g => g.Key); var none = Way.Of([]);
        return [.. v.Book.Links.Where(l => by.ContainsKey(l.Label) || l.Made && v.F.Count == 0 && v.Span.Has(DeskClock.Day(l.At)) && v.Says(l.Name, l.Site)).Select(l => (l, by.GetValueOrDefault(l.Label) ?? new(ByLink, l.Label, l.Label, [], none, false)))];
    }
    static Item LinkItem(View v, PostedLink l, Group g)
    {
        int again = g.N + g.Web > 0 ? 0 : LinkPage.Again(v, l).Count;
        return new(l.Tag, null, () => Row(Glyphs.Of(v.Book, "came", l.Label), l.Name, [LinkPage.Posted(v.Book, l), .. g.Bits(v), .. g.N + g.Web > 0 ? [] : again > 0 ? [$"{Say.Num(again)} who had been here before"] : new[] { "nobody yet" }], g.N), "small-face") { Of = g };
    }
    static Gathered Links(View v)
    {
        var all = LinksOf(v); if (all.Count == 0) return new(Markup.Empty, [], 0);
        var w = All(v); int n = Shown(v, w), web = w.OnlyLooked; bool one = all.Count == 1; var yours = !v.Bare || !v.Span.IsAll ? Say.Many(all.Count, "link") : one ? "Your link" : $"Your {Say.Num(all.Count)} links";
        Markup say;
        if (n > 0) say = Markup.Of($"<b>{yours} brought {Say.Num(n)} {v.New}{(n == 1 ? "person" : "people")}{v.Phrase("far")}{Those(v, n)} {PeoplePlace.DidOf(v) ?? "played"}{v.When}.</b>") + Markup.Of($"{PeoplePlace.Both(v, w, n)}") + PeoplePlace.OnlyLooked(v, w);
        else if (web > 0) say = Markup.Of($"<b>{yours} brought nobody{v.Phrase("far")}{Those(v, 1)} played{v.When}.</b> <a class=\"lk m\" href=\"{v.Ask.With("far", Dims.FoundIt)}\">{Say.Cap(Say.Word(web))} {(web == 1 ? "person" : "people")} only saw the website.</a>");
        else say = Markup.Of($"<b>Nobody{GrowthParts.New(v)}{v.Phrase("far")}{v.Who(1)} came by {Say.Low(yours)}{v.Yet}.</b>");
        return new(say, [.. all.Select(x => LinkItem(v, x.Link, x.Group))], all.Count);
    }

    /// <summary>" who", or " who were new in the last 7 days and".</summary>
    static string Those(View v, int n) => v.Who(n) is { Length: > 0 } s ? s + " and" : " who";

    // ---- the others ----
    static Gathered Sources(View v)
    {
        // what nobody knows comes last, however much it is
        var all = BySource.Groups(v).OrderBy(g => g.Key == Came.Unknown.Label).ToList(); var w = All(v); int n = Shown(v, w), app = all.FirstOrDefault(g => g.Key == Came.App.Label)?.N ?? 0, dark = all.FirstOrDefault(g => g.Key == Came.Unknown.Label)?.N ?? 0;
        var say = Markup.Empty;
        if (n > 0)
        {
            say = v.New.Length == 0 || v["far"] != null ? PeoplePlace.Crowd(v, n, v.New) : PeoplePlace.Crowd(v, n, v.New, "");
            if (v["far"] == null && v["came"] == null && n > 1) say += Markup.Of($"{(app > 0 ? $" {Say.Cap(Say.Word(app))} came by our app{(dark > 0 ? $", and it is not known how {Say.Mid(dark)} {(dark == 1 ? "other" : "others")} came" : "")}." : dark > 0 ? $" It is not known how {(dark == n ? "they" : $"{Say.Mid(dark)} of them")} came." : "")}");
        }
        else if (w.OnlyLooked > 0) say = Nobody(v);
        return new(n > 0 ? say + PeoplePlace.OnlyLooked(v, w) : say, [.. all.Select(g => Item(v, g, "small-face", () => Glyphs.Of(v.Book, "came", g.Key)))], n);
    }
    static Markup Nobody(View v, string? way = null) => Markup.Of($"<b>Nobody{GrowthParts.New(v)}{v.Phrase()}{v.Who(1, way)} {(way != null && v.Who(1, way).Length == 0 ? way + " and " : "")}played{v.When}.</b>") + PeoplePlace.OnlyLooked(v, All(v));

    static Gathered Friends(View v)
    {
        var all = ByFriend.Groups(v); var w = All(v); int n = Shown(v, w);
        var say = n > 0 ? PeoplePlace.Crowd(v, n, v.New, way: n == 1 ? "was brought by a friend" : "were brought by a friend") + Markup.Of($"{PeoplePlace.Both(v, w, n)}") + PeoplePlace.OnlyLooked(v, w) : w.OnlyLooked > 0 ? Nobody(v, "was brought by a friend") : Markup.Empty;
        return new(say, [.. all.Select(g => { var by = v.Book.Find(g.Key); return new Item(g.Key, null, () => Row(Draw.Face(by, 32), Draw.Name(by), g.Web > 0 && g.N > 0 ? [Brought(g), $"{Say.Num(g.Web)} only the website"] : [Brought(g)], g.N)) { Of = g }; })], n);
    }
    static string Brought(Group g)
    {
        var names = g.People.Where(s => s.Played || g.N == 0 || g.Looked).Select(s => Draw.Name(s.P, false)).ToList();
        return "Brought " + Say.List(names.Count > 5 ? [.. names.Take(4), $"{Say.Num(names.Count - 4)} more"] : names);
    }

    static Gathered Pages(View v)
    {
        var all = ByPage.Groups(v); var w = All(v); int n = Shown(v, w);
        var say = n > 0 ? PeoplePlace.Crowd(v, n, v.New, way: v["far"] == null && v.Who(n, "").Length == 0 ? "began on the website and played" : "began on the website") + Markup.Of($"{PeoplePlace.Both(v, w, n)}") + PeoplePlace.OnlyLooked(v, w) : w.OnlyLooked > 0 ? Nobody(v, "began on the website") : Markup.Empty;
        return new(say, [.. all.Select(g => Item(v, g, "none-face", () => null))], n);
    }

    static Gathered Apps(View v)
    {
        var all = ByApp.Groups(v); int n = Shown(v, All(v)); var b = v.Book.Beta;
        var items = all.Where(g => g.N > 0).Select(g => Item(v, g, "small-face", () => AppPage.Glyph(v.Book, g.Key), AppPage.Newest(g) is { } newest ? ["version " + newest] : [])).ToList();
        int testers = v.Scope.Rows(From.Visits).Cast<Visit>().Where(x => x.Beta).Select(x => x.P).Distinct().Count();
        if (v.Says("TestFlight") && (testers > 0 || v.F.Count == 0)) items.Add(new(AppPage.Beta, null, () => Row(Glyphs.Of(v.Book, "version", "iPhone"), "TestFlight", b == null ? ["never checked"] : [.. b.LinkEnabled ? b.Remaining == 0 ? new[] { "public link full" } : [] : ["public link off"], $"{Say.Num(b.SignedUp)} signed up", $"{Say.Num(b.Installed)} installed", $"checked {Say.Said(b.CheckedAt)}"], testers), "small-face"));
        var say = n > 0 ? PeoplePlace.Crowd(v, n, did: "played in our apps") + Markup.Of($"{(b != null && v.Bare && v.Span.IsAll ? $" {Say.Cap(Say.Word(b.SignedUp))} signed up for TestFlight, and {(b.Installed > 0 ? Say.Mid(b.Installed) : "none")} installed it." : PeoplePlace.Both(v, Way.Of(PeoplePlace.Seen(v)), n))}") : items.Count > 0 ? Markup.Of($"<b>Nobody{v.Phrase()} played in our apps{v.When}.</b>") : Markup.Empty;
        return new(say, items, n);
    }

    public static readonly IReadOnlyList<DeskList> Lists =
    [
        new(Place.Growth, "links", "Links you posted", Kind.People) { Groups = true, Cohort = true, Hint = "Link", Says = ["came"], Empty = "You have not posted a link yet.", NoneLike = "No link like that.", Only = ByLink.Only, Gather = Links, Sheet = LinkPage.Of, Above = LinkMaker.Of },
        new(Place.Growth, "from", "Where they came from", Kind.People) { Groups = true, Cohort = true, Same = (v, _) => v.Span.IsAll ? v.F : v.With("began", v.Span.Key), Hint = "Website or way in", Says = ["came"], Empty = "Nobody has come yet.", None = None("was here", "came from"), Only = BySource.Only, Gather = Sources, Sheet = SourcePage.Of },
        new(Place.Growth, "friends", "Brought by a friend", Kind.People) { Groups = true, Cohort = true, Hint = "Who brought them", Says = ["by"], Empty = "Nobody was brought by a friend yet.", None = None("was brought by a friend", "was brought by"), Only = ByFriend.Only, Gather = Friends, Sheet = BringerPage.Of },
        SharedPage.List,
        new(Place.Growth, "pages", "First page", Kind.People) { Groups = true, Cohort = true, Hint = "Page", Says = ["landed"], Empty = "Nobody has begun on the website yet.", None = None("began on the website", "began on"), Only = ByPage.Only, Gather = Pages, Sheet = StartPage.Of },
        new(Place.Growth, "apps", "Our apps", Kind.People) { Groups = true, Same = (v, _) => v.With("app", "our app"), Hint = "App", Says = ["ours", "app", "came", "landed"], Empty = "Nobody has played in our apps yet.", None = None("played in our apps", "played in", false), Only = ByApp.Only, Gather = Apps, Sheet = AppPage.Of },
    ];
}
