using BillionaireKart.Server.Analytics;

namespace BillionaireKart.Server.Desk;

/// <summary>One way in: a website, a friend's link, our app, or nothing that is known.</summary>
public static class SourcePage
{
    static readonly Dictionary<string, string> Hows = new() { ["search"] = "A search engine", ["social"] = "Social media", ["website"] = "A website", ["link"] = "A link you posted", ["room"] = "Through a friend", ["shared"] = "Through a friend", ["friend"] = "Through a friend", ["screen"] = "Through a friend" };
    public static Page? Of(View v, string id)
    {
        var d = v.Screen; var all = v.Book.Keep("came-how", () => v.Book.People.GroupBy(p => p.Came.Label).ToDictionary(g => g.Key, g => g.First().Came)); if (!all.TryGetValue(id, out var came)) return null;
        var g = GrowthPlace.BySource.One(v, id); var link = v.Book.Links.FirstOrDefault(l => l.Label == id);
        var button = link != null ? Markup.Of($"<a class=\"btn\" href=\"{d.Ask.Go(Place.Growth, "links", v.F.Where(f => f.Key != "came"), link.Tag)}\">Open the link</a>") : came.How == "app" ? Markup.Of($"<a class=\"btn\" href=\"{d.Ask.Go(Place.Growth, "apps")}\">Our apps</a>") : came.How is "room" or "shared" or "friend" or "screen" ? Markup.Of($"<a class=\"btn\" href=\"{d.Ask.Go(Place.Growth, "friends")}\">Brought by a friend</a>") : null;
        return new(id, GrowthParts.Head(Hows.GetValueOrDefault(came.How, "Where they came from"), id, button) + GrowthParts.Lead(v, g) + GrowthParts.Body(GrowthParts.HowFar(v, g), GrowthParts.EachDay(v, g), Senders(v, g), came.How is "app" or "unknown" ? Markup.Empty : GrowthParts.Onward(v, g),
            GrowthParts.Who(v, g), GrowthParts.Told(v, g, "Played on", "model"), GrowthParts.Told(v, g, "Where they are", "where"), came.How is "search" or "social" or "website" ? GrowthParts.Told(v, g, "First page", "landed") : Markup.Empty));
    }
    /// <summary>Through whom, where it was somebody.</summary>
    static Markup Senders(View v, Group g)
    {
        var by = g.People.Where(s => s.P.By != null).GroupBy(s => s.P.By!).OrderByDescending(x => x.Count()).ToList(); if (by.Count == 0) return Markup.Empty; const int most = 8;
        return GrowthParts.Section("Through", Markup.Of($"<div class=\"fkl\">{by.Take(most).Select(x => Draw.PersonRow(v.Screen, x.Key, null, Markup.Of($"brought {Say.Num(x.Count())}")))}</div>{(by.Count > most ? Markup.Of($"<p class=\"rest\"><a class=\"lk\" href=\"{v.Ask.Go(Place.Growth, "friends", [.. v.F.Where(f => f.Key != "came"), new("came", g.Key)])}\">All {Say.Num(by.Count)}</a></p>") : null)}"));
    }
}

/// <summary>Somebody who brought others, and whom those brought.</summary>
public static class BringerPage
{
    const int Most = 12, Deep = 5;
    public static Page? Of(View v, string id)
    {
        var d = v.Screen; if (v.Book.Find(id) is not { } p) return null; var g = GrowthPlace.ByFriend.One(v, p.Key); var span = v.Span; var here = v.Wide with { Only = f => f.P is { By: not null } q && span.Has(q.FirstDay) };
        var fits = here.Rows(From.Everything).Select(f => f.P!).ToHashSet(); var all = new HashSet<Person>();
        void Walk(Person q) { foreach (var k in q.Brought.Where(fits.Contains)) if (k != p && all.Add(k)) Walk(k); }
        Walk(p); var kids = p.Brought.Where(fits.Contains).ToList(); int n = all.Count, further = n - kids.Count; var w = Way.Of(Seen.In(here).Where(s => all.Contains(s.P)));
        string None(int x) => x > 0 ? Say.Num(x) : "none";
        var what = n == 1 ? $" They {(w.Raced > 0 ? "raced" : w.Played > 0 ? "did not race" : "only saw the website")}, and {(w.Returned > 0 ? "came back" : "have not come back")}." : $" {(w.Raced == n ? n == 2 ? "Both" : "All" : Say.Cap(None(w.Raced)))} raced, and {(w.Returned == n ? n == 2 ? "both" : "all" : None(w.Returned))} came back.";
        var lead = kids.Count == 0 ? Markup.Of($"<p class=\"lead\"><b>Brought nobody{GrowthParts.New(v)}{v.Phrase("by")}{Those(1)}{v.Yet}.</b></p>") : Markup.Of($"<p class=\"lead\"><b>Brought {Say.Num(kids.Count)} {v.New}{(kids.Count == 1 ? "person" : "people")}{v.Phrase("by")}{Those(kids.Count)}{v.Within}{(further > 0 ? $", who brought {Say.Num(further)} more" : "")}.</b>{what}</p>");
        string Those(int n) => v.Who(n, "").Length == 0 ? "" : (v.Who(n) is { Length: > 0 } s ? s + " and" : " who") + (n == 1 ? " was" : " were") + " here";
        var drawn = new HashSet<Person> { p };
        Markup Branch(Person q, int deep)
        {
            var next = q.Brought.Where(k => fits.Contains(k) && drawn.Add(k)).OrderByDescending(k => k.Brought.Count).ThenBy(k => k.First).ToList();
            var rest = next.Count > Most ? Markup.Of($"<p class=\"rest\" style=\"--in:{deep + 1}\"><a class=\"lk\" href=\"{GrowthParts.Fresh(v, v.Ask.Go(Place.People, "all", v.F.Where(f => f.Key != "by"))).With("by", q.Key).With("far", v["far"] ?? Dims.Least(Dims.FoundIt))}\">All {Say.Num(next.Count)} that {(q.You ? "you" : q.Name)} brought</a></p>") : null;
            return Markup.Of($"<div style=\"--in:{deep}\">{Draw.PersonRow(d, q, Markup.Of($"{(deep == 0 ? "" : How(q))}"), Markup.Of($"{GrowthParts.Amount(q)}"))}</div>{(deep < Deep ? Markup.Of($"{next.Take(Most).Select(k => Branch(k, deep + 1))}{rest}") : null)}");
        }
        var button = Markup.Of($"<a class=\"btn\" href=\"{d.To(p)}\">Open {(p.You ? "your" : "their")} page</a>");
        return new(Draw.Name(p), GrowthParts.Head("Brought by a friend", Draw.Name(p), button) + lead + GrowthParts.Body(kids.Count > 0 ? GrowthParts.Section("Who brought whom", Markup.Of($"<div class=\"fkl tree\">{Branch(p, 0)}</div>")) : Markup.Empty, GrowthParts.HowFar(v, g), GrowthParts.EachDay(v, g), GrowthParts.Told(v, g, "How they came", "came", 4), GrowthParts.Told(v, g, "Where they are", "where")));
    }
    static string How(Person p) => p.Came.How switch { "room" => "into a room", "shared" => "with a shared result", "friend" => "with a link", "screen" => "on their screen", _ => "" };
}

/// <summary>A page of the website that visits began on.</summary>
public static class StartPage
{
    public static Page? Of(View v, string id)
    {
        var all = v.Book.Keep("began", () => v.Book.People.Select(p => p.Visits[0].Began).OfType<string>().ToHashSet()); if (!all.Contains(id)) return null;
        var g = GrowthPlace.ByPage.One(v, id); var name = Dims.Page(id);
        return new(name, GrowthParts.Head("First page", name) + GrowthParts.Lead(v, g, way: "began here") + GrowthParts.Body(GrowthParts.HowFar(v, g), GrowthParts.EachDay(v, g), GrowthParts.Told(v, g, "Came from", "came", 1), GrowthParts.Who(v, g), GrowthParts.Told(v, g, "Played on", "model"), GrowthParts.Told(v, g, "Where they are", "where"), PathOf(id) is { } path ? GrowthParts.Address(BookLoader.Site + path) : Markup.Empty));
    }
    static string? PathOf(string id) => id.Split(':') switch { ["front"] => "/", ["directory"] => "/tracks/", ["guide", var t] => $"/tracks/{t}/", ["bench"] => "/tracks/kartbench/", ["quiz"] => "/quiz/", ["support"] => "/support/", ["tvguide", ..] => "/download/tv/", ["download", var s] => $"/download/{s}/", _ => null };
}
