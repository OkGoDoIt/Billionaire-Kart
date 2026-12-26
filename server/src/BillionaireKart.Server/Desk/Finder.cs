using System.Globalization;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Problems;
using BillionaireKart.Server.Settings;

namespace BillionaireKart.Server.Desk;

/// <summary>What the search finds, over everything: people first, and whatever else goes by that name. What is known of each thing is made plain once for each book (FinderBook.cs),
/// so that a letter typed costs a few milliseconds also with thousands of people.</summary>
public static class Finder
{
    /// <summary>One thing that was found: how well it fits, and how it is drawn, which only the best ones are.</summary>
    readonly record struct Found(int Fit, double Then, Func<Markup> Draw);
    const int People = 6;

    /// <param name="q">What is typed.</param>
    /// <param name="dim">"recent:/admin/people/all/x /admin/racing/tracks/davos" with nothing typed: what was opened last. "same:PERSON": somebody is wanted for "Same person as…".</param>
    public static Markup Of(Screen d, string q, string? dim)
    {
        var words = Plain.Words(q.Length > 200 ? q[..200] : q);
        if (dim?.StartsWith("same:", StringComparison.Ordinal) == true) return d.Book.Find(dim[5..].Split('@')[0]) is { } a ? Markup.Of($"<h2 id=\"find-q\">{(a.You ? "Which one is you, too?" : $"Who is the same person as {Draw.Name(a)}?")}</h2>") + Same(d, a, words) : Nothing("This person is not here any more.");
        if (words.Length == 0) return Recent(d, dim?.StartsWith("recent:", StringComparison.Ordinal) == true ? dim[7..] : "") + Ready(d);
        var (folk, all) = Folk(d, words, People);
        var groups = new List<(string Name, IReadOnlyList<Found> Hits)>
        {
            ("People", folk), ("Lists", Best(FinderLists(d, words), 5)), ("Tracks", Best(Tracks(d, words), 4)), ("Racers", Best(Racers(d, words), 4)), ("Devices", Best(Devices(d, words), 4)), ("Problems", Best(Problems(d, words), 4)),
            ("Growth", Best(Ways(d, words), 4)), ("Links you posted", Best(Links(d, words), 4)), ("Shared results", Best(Shares(d, words), 3)), ("Rooms", Best(Rooms(d, q.Trim()), 4)), ("Visits and races", Best(ById(d, q.Trim()), 4)), ("Explore", Best(Explore(d, words), 4)), ("Settings", Best(Settings(d, words), 4)), ("Do", Best(Does(d, words), 2)),
        }.Where(g => g.Hits.Count > 0).ToList();
        if (groups.Count == 0) return Nothing("Nothing like that.");
        // once something goes by that name or by that word, what only has it in the middle of another one is left out
        if (groups.Max(g => g.Hits[0].Fit) >= 25) groups = [.. groups.Select(g => (g.Name, Hits: (IReadOnlyList<Found>)[.. g.Hits.Where(h => h.Fit >= 20)])).Where(g => g.Hits.Count > 0)];
        // the group with the very name that was typed comes first; in between, they stand in their own order
        return Markup.Join(groups.OrderByDescending(g => g.Hits[0].Fit).Select(g => Group(g.Name, [.. g.Hits.Select(h => h.Draw())], g.Name == "People" && all > g.Hits.Count ? Markup.Of($"<a class=\"hit all\" role=\"option\" href=\"{Everywhere(d, Place.People, "all") with { Q = q.Trim() }}\"><span></span><span class=\"nm\">All {Say.Num(all)} people</span></a>") : null)));
    }

    // ---- how it is drawn ----
    static Markup Nothing(string text) => Markup.Of($"<div class=\"none-here\"><h2>{text}</h2></div>");
    static Markup Group(string name, IReadOnlyList<Markup> hits, Markup? after = null) => hits.Count == 0 ? Markup.Empty : Markup.Of($"<h3 role=\"presentation\">{name}</h3>{Markup.Join(hits)}{after}");
    static Markup Inner(Markup lead, Markup name, Markup? sub, string? end) => Markup.Of($"<span class=\"ld\">{lead}</span><span><span class=\"nm\">{name}</span>{(sub is { IsEmpty: false } ? Markup.Of($"<br><span class=\"sb\">{sub}</span>") : null)}</span><span class=\"e\">{end}</span>");
    static Markup Hit(Ask to, Markup lead, Markup name, Markup? sub = null, string? end = null) => Markup.Of($"<a class=\"hit\" role=\"option\" href=\"{to}\">{Inner(lead, name, sub, end)}</a>");
    static Markup T(string? s) => Markup.Of($"{s}");
    static List<Found> Best(IEnumerable<Found> found, int most) => [.. found.Where(f => f.Fit > 0).OrderByDescending(f => f.Fit).ThenByDescending(f => f.Then).Take(most)];
    /// <summary>The search is over everything, whatever period or filter is open behind it.</summary>
    static Ask Everywhere(Screen d, Place place, string? list = null, IEnumerable<KeyValuePair<string, string>>? f = null, string? id = null) => d.Ask.Go(place, list, f, id) with { In = null };

    // ---- people ----
    static double Weight(Person p) => (p.Here ? 4 : 0) + (p.Star ? 2 : p.Friend ? 1 : 0) + (p.Races.Count > 0 ? .5 : 0) + (p.Last - DateTimeOffset.UnixEpoch).TotalDays / 1e5;
    static (List<Found> Hits, int All) Folk(Screen d, string[] words, int most)
    {
        var hits = new List<(Person P, int Fit)>(); int all = 0;
        foreach (var (p, name, more) in FinderBook.People(d.Book)) if (Plain.Fit(words, name, more) is > 0 and var fit) { hits.Add((p, fit)); if (p.FirstPlayed != null && (d.Ask.You || !p.You)) all++; }
        return (Best(hits.Select(x => new Found(x.Fit, Weight(x.P), () => Hit(To(d, x.P), Draw.Face(x.P, 28), Name(x.P, words), About(x.P, words), Seen(x.P)))), most), all);
    }
    static Ask To(Screen d, Person p) => d.To(p) with { In = null, F = p.FirstPlayed != null ? [] : [new("far", Dims.FoundIt)] };
    static Markup Name(Person p, string[] words) => Markup.Of($"{Plain.Mark(Draw.Name(p), words)}{Draw.Star(p)}{Draw.Tags(p)}");
    static string Seen(Person p) => p.Here ? "Here now" : Say.Brief(p.Last);
    /// <summary>"Also Beth · Seattle · iPhone 13 · 4 races": the other name is said where it is what was found.</summary>
    static Markup About(Person p, string[] words)
    {
        var name = Plain.Of(Draw.Name(p)); var also = words.Length == 0 ? null : p.Typed.Concat(p.Online.Select(o => o.Name)).Append(p.You ? p.Name : null).FirstOrDefault(n => n != null && Plain.Of(n) != name && words.Any(w => !name.Contains(w, StringComparison.Ordinal) && Plain.Of(n).Contains(w, StringComparison.Ordinal)));
        var place = p.NameIs == NameKind.Label && p.Now?.City is { } c && p.Name.StartsWith(c + ",", StringComparison.Ordinal) ? p.Now.CountryName : p.Now?.Full;
        var parts = new[] { also == null ? null : Markup.Of($"Also {Plain.Mark(also, words)}"), string.IsNullOrEmpty(place) ? null : Plain.Mark(place, words), Plain.Mark(p.Devices[0].Label, words), T(p.Raced > 0 ? Say.Races(p.Raced) : p.Days.Count > 0 ? "never raced" : "only the website") }.OfType<Markup>().ToList();
        return Markup.Join(parts.Select((m, i) => i == 0 ? m : Markup.Of($" · {m}")));
    }

    /// <summary>"Same person as…": people only, the likely ones first. A press asks once more, and says who becomes one.</summary>
    static Markup Same(Screen d, Person a, string[] words)
    {
        var alike = d.Book.Alike.Select(t => (t.A, t.B, t.Like.Score)).Where(x => x.A == a || x.B == a).ToDictionary(x => (x.A == a ? x.B : x.A)!, x => x.Score);
        double Near(Person p) => (alike.TryGetValue(p, out int s) ? 10 + s : 0) + (p.Now?.City != null && p.Places.Any(x => a.Places.Any(y => y.City == x.City && y.Country == x.Country && x.City != null)) ? 4 : 0) + (p.Devices.Any(x => a.Devices.Any(y => y.Label == x.Label)) ? 2 : 0) + (p.Star ? .5 : 0);
        List<(Person P, double Fit)> found = words.Length == 0 ? [.. d.Book.People.Where(p => p != a).Select(p => (p, Near(p)))] : [.. FinderBook.People(d.Book).Where(x => x.P != a).Select(x => (x.P, Fit: (double)Plain.Fit(words, x.Name, x.More))).Where(x => x.Fit > 0).Select(x => (x.P, x.Fit + Near(x.P)))];
        if (found.Count == 0) return Nothing(words.Length > 0 ? "Nobody like that." : "Nobody else is here yet.");
        return Group(words.Length > 0 ? "People" : "Likely first", [.. found.OrderByDescending(x => x.Fit).ThenByDescending(x => x.P.Last).Take(12).Select(x => Acts.Form(d, "same", new() { ["a"] = a.Key, ["b"] = x.P.Key }, Markup.Of($"<button class=\"hit\" role=\"option\">{Inner(Draw.Face(x.P, 28), Name(x.P, words), About(x.P, words), Seen(x.P))}</button>"),
            PeopleActs.SureSame(d.Book, a, x.P, $"{Draw.Name(a)} and {Draw.Name(x.P, false)} become one person, with the visits, races, and names of both.")))]);
    }

    // ---- lists: the ready ones, and everybody with something in common ----
    static Markup PlaceIcon(Place p) => Draw.Icon(Draw.IconOf(p));
    static IEnumerable<Found> FinderLists(Screen d, string[] words)
    {
        yield return new(Plain.Fit(words, "highest valuations"), 3, () => Hit(Everywhere(d, Place.Racing, "rated"), PlaceIcon(Place.Racing), Plain.Mark("Highest valuations", words), null, "Racing"));
        foreach (var place in Enum.GetValues<Place>())
        {
            var name = Shell.NameOf(place); var lists = Lists.In(place);
            yield return new(Plain.Fit(words, Plain.Of(name), lists.Count == 1 ? "go to " + FinderBook.Other(lists[0]) : "go to"), 3, () => Hit(Everywhere(d, place), PlaceIcon(place), Plain.Mark(name, words)));
            if (lists.Count > 1 && place != Place.Explore) foreach (var l in lists) yield return new(Plain.Fit(words, Plain.Of(l.Name), Plain.Of($"go to {name} {FinderBook.Other(l)}")), 2, () => Hit(Everywhere(d, place, l.Key), PlaceIcon(place), Plain.Mark(l.Name, words), null, name));
        }
        if (DeskClock.Today.AddDays(-1) is var before && before >= d.Book.Begins) yield return new(Plain.Fit(words, "yesterday", Plain.Of(Say.DayHead(before))), 3, () => Hit(Everywhere(d, Place.Today) with { In = Span.Key1(before) }, PlaceIcon(Place.Today), Plain.Mark("Yesterday", words), null, "Today"));
        foreach (var c in FinderBook.Common(d.Book, d.Ask.You)) yield return new(Plain.Fit(words, c.Plain, c.More), Math.Min(.99, c.N / 1e5), () => Hit(Everywhere(d, Place.People, "all", [new(c.Dim, c.Key)]), Glyphs.Of(d.Book, c.Dim, c.Key) is { IsEmpty: false } g ? g : PlaceIcon(Place.People), Markup.Of($"Everyone {Plain.Mark(c.Phrase, words)}"), null, Say.People(c.N)));
    }

    // ---- things ----
    static IEnumerable<Found> Tracks(Screen d, string[] words) => FinderBook.Raced(d.Book, d.Ask.You, r => r.Track, "track", SettingDef.AllTracks).Select(t => new Found(Plain.Fit(words, Plain.Of(Names.Track(t.Id)), "track"), t.N, () => Hit(d.ToTrack(t.Id) with { In = null }, Draw.TrackPicture(t.Id), Plain.Mark(Names.Track(t.Id), words), null, Say.Races(t.N))));
    static IEnumerable<Found> Racers(Screen d, string[] words) => FinderBook.Raced(d.Book, d.Ask.You, r => r.Racer, "racer", SettingDef.SplitList(SettingDef.ByKey["Racers"].Default)).Select(t => new Found(Plain.Fit(words, Plain.Of(Names.Racer(t.Id)), "racer"), t.N, () => Hit(Everywhere(d, Place.Racing, "all", [new("racer", t.Id)]), Draw.RacerPicture(t.Id), Markup.Of($"Races as {Plain.Mark(Names.Racer(t.Id), words)}"), null, Say.Races(t.N))));
    static IEnumerable<Found> Devices(Screen d, string[] words) => FinderBook.Models(d.Book, d.Ask.You).Select(m => new Found(Plain.Fit(words, Plain.Of(m.Name), "device"), m.N, () => Hit(d.ToDevice(m.Name) with { In = null }, Glyphs.Of(d.Book, "model", m.Name), Plain.Mark(m.Name, words), T("How it runs there"))));
    /// <summary>The rows of Growth that have a page: "Google", "Android app", "TestFlight", "TV guide".</summary>
    static IEnumerable<Found> Ways(Screen d, string[] words)
    {
        foreach (var (list, dim, key, name) in FinderBook.Ways(d.Book, d.Ask.You)) yield return new((list == "apps" ? FinderBook.AlsoApp(key) : []).Select(x => Plain.Fit(words, x) * 9 / 10).Append(Plain.Fit(words, Plain.Of(name))).Max(), 1, () => Hit(Everywhere(d, Place.Growth, list, id: key), list == "apps" ? AppPage.Glyph(d.Book, key) : Glyphs.Of(d.Book, dim, key) is { IsEmpty: false } g ? g : PlaceIcon(Place.Growth), Plain.Mark(name, words), null, Lists.Of(Place.Growth, list).Name));
        yield return new(Plain.Fit(words, "testflight", "beta testers"), 2, () => Hit(Everywhere(d, Place.Growth, "apps", id: AppPage.Beta), Glyphs.Of(d.Book, "version", "iPhone"), Plain.Mark("TestFlight", words), null, "Our apps"));
    }
    static string State(Trouble p) => p.Status switch { ProblemStatus.Open => "Open", ProblemStatus.Fixed => "Fixed", _ => "Put aside" };
    static IEnumerable<Found> Problems(Screen d, string[] words) => d.Book.Problems.Select(p => new Found(Plain.Fit(words, Plain.Of(p.Title), Plain.Of($"problem {Dims.KindWord(p.Group)} {State(p)} {p.Id}")) is var f && !p.Open ? f * 9 / 10 : f, (p.Last - DateTimeOffset.UnixEpoch).TotalDays,
        () => Hit(d.To(p) with { In = null }, Draw.Icon("problems", p.Open ? "bad" : ""), Plain.Mark(p.Title, words), T($"{State(p)} · last {Say.Said(p.Last)}"), Say.Many(d.Ask.You || ProblemsPlace.OnlyYours(p) ? p.Reports.Count : p.Reports.Count(r => r.P is not { You: true }), "report"))));
    static IEnumerable<Found> Links(Screen d, string[] words) => d.Book.Links.Select(l => new Found(Plain.Fit(words, Plain.Of(l.Name), Plain.Of($"{l.Url} {l.Tag} link")), l.At.ToUnixTimeSeconds(), () => Hit(Everywhere(d, Place.Growth, "links", id: l.Tag), Draw.Icon("link"), Plain.Mark(l.Name, words), Plain.Mark(l.Url, words), Say.Date(l.At))));
    static IEnumerable<Found> Shares(Screen d, string[] words) => d.Book.Shares.Select(s => (S: s, By: Draw.Name(s.By))).Select(x => new Found(Plain.Fit(words, Plain.Of(x.S.Title), Plain.Of($"shared result picture {x.By} {(x.S.Track is { } t ? Names.Track(t) : "")} {x.S.Id}")), x.S.At.ToUnixTimeSeconds(),
        () => Hit(Everywhere(d, Place.Growth, "shared", id: x.S.Id), Draw.TrackPicture(x.S.Track), Plain.Mark(x.S.Title, words), Markup.Of($"By {Plain.Mark(Draw.Name(x.S.By, false), words)}"), Say.Date(x.S.At))));
    static IEnumerable<Found> Settings(Screen d, string[] words)
    {
        var service = d.Get<SettingsService>(); Ask To(string id) => Everywhere(d, Place.Settings, "all", id: id);
        foreach (var s in SettingDef.All) yield return new(Plain.Fit(words, Plain.Of(s.Label), Plain.Of($"{s.Group} {s.Description} setting")) * 2 / 3, 0,   // their names are made of common words
             () => Hit(To(s.Key), PlaceIcon(Place.Settings), Plain.Mark(s.Label, words), T(s.Group), SettingsPlace.Said(s, service.ValueOf(s.Key))));
        var link = SettingsPlace.Link; yield return new(Plain.Fit(words, Plain.Of(link.Name), Plain.Of(link.Text)), 0, () => Hit(To(link.Id), Draw.Icon("link"), Plain.Mark(link.Name, words), T("This admin")));
    }
    static IEnumerable<Found> Does(Screen d, string[] words)
    {
        var you = d.Ask.You ? "Leave you out of the figures" : "Include you in the figures";
        yield return new(Plain.Fit(words, Plain.Of(you), "me with without"), 1, () => Hit(d.Ask with { You = !d.Ask.You }, PlaceIcon(Place.People), Plain.Mark(you, words)));
        yield return new(Plain.Fit(words, "sign out", "log logout signout"), 0, () => SettingsPlace.SignOut(d, "hit out"));
    }

    // ---- by what only a machine calls it ----
    static IEnumerable<Found> Rooms(Screen d, string q)
    {
        if (q.StartsWith("room ", StringComparison.OrdinalIgnoreCase)) q = q[5..].Trim(); if (q.Length < 3 || !FinderBook.Rooms(d.Book).TryGetValue(q.ToUpperInvariant(), out var room)) yield break;
        foreach (var m in room.Meets) yield return new(100, m.At.ToUnixTimeSeconds(), () => Hit(d.To(m) with { In = null }, Draw.TrackPicture(m.Track), T($"Room {m.Room}"), T($"{Say.Cap(Draw.Track(m.Track))} · {Folks(m.Runs.Select(r => r.P!))}"), Say.When(m.At)));
        if (room.Meets.Count == 0) foreach (var p in room.People.Take(4)) yield return new(100, Weight(p), () => Hit(To(d, p), Draw.Face(p, 28), T(Draw.Name(p)), T($"Was in room {q.ToUpperInvariant()}"), Say.When(room.At)));
    }
    static string Folks(IEnumerable<Person> some) { var them = some.Distinct().OrderByDescending(p => p.You).ToList(); return Say.List(them.Count > 3 ? [.. them.Take(3).Select(p => Draw.Name(p)), $"{them.Count - 3} more"] : them.Select(p => Draw.Name(p))); }
    /// <summary>A visit, person, player, or browser by its long id or the beginning of it, and a race or a problem by its number, as the server's messages have it.</summary>
    static IEnumerable<Found> ById(Screen d, string q)
    {
        var b = d.Book; q = q.ToLowerInvariant(); if (q.StartsWith("race ", StringComparison.Ordinal)) q = "r" + q[5..].Trim(); else if (q.StartsWith("problem ", StringComparison.Ordinal)) q = "p" + q[8..].Trim(); q = q.Replace("#", "");
        if (q.Length > 1 && long.TryParse(q[0] is 'r' or 'o' or 'p' ? q[1..] : q, NumberStyles.None, CultureInfo.InvariantCulture, out long n))
        {
            if (q[0] != 'p' && b.RaceById.TryGetValue(n, out var r)) yield return new(q[0] is 'r' or 'o' ? 100 : 60, 2, () => Hit(d.To(r) with { In = null }, Draw.TrackPicture(r.Track), T($"Race {r.Id}"), T($"{Say.Cap(Draw.Track(r.Track))} · {Draw.Name(r.P)} {Draw.Ended(r)}"), Say.When(r.At)));
            if (q[0] is not ('r' or 'o') && b.Problems.FirstOrDefault(p => p.Id == n) is { } x) yield return new(q[0] == 'p' ? 100 : 60, 1, () => Hit(d.To(x) with { In = null }, Draw.Icon("problems"), T($"Problem {x.Id}"), T(x.Title), State(x)));
        }
        if (q.Length < 6 || !q.All(c => char.IsAsciiHexDigit(c) || c == '-') || !q.Any(char.IsAsciiDigit)) yield break;
        bool Is(Guid id) => id.ToString().StartsWith(q, StringComparison.Ordinal);
        foreach (var v in b.Visits.Where(v => Is(v.Id)).Take(3)) yield return new(90, 3, () => Hit(To(d, v.P!), Draw.Face(v.P, 28), T($"A visit by {Draw.Name(v.P, false)}"), T($"{v.Model} · {v.Id}"), Say.When(v.At)));
        foreach (var p in b.ByAny.Where(x => Is(x.Key)).Select(x => x.Value).Distinct().Take(3)) yield return new(90, 4, () => Hit(To(d, p), Draw.Face(p, 28), T(Draw.Name(p)), About(p, []), Seen(p)));
    }

    // ---- pictures of Explore ----
    static readonly Dictionary<string, string> Other = new()
    {
        ["people"] = "players users visitors", ["fps"] = "frame rate fps performance smooth", ["slow"] = "lag laggy", ["load"] = "speed startup", ["crashed"] = "crash crashes", ["reports"] = "errors problems bugs", ["where"] = "countries nation", ["on"] = "phone computer tablet mobile desktop", ["model"] = "devices", ["app"] = "browsers chrome safari",
        ["came"] = "source referrer link", ["racer"] = "characters", ["skill"] = "ai hard easy", ["steering"] = "handling settings", ["given"] = "steering test experiment handling", ["stayed"] = "retention returning came back", ["each"] = "average", ["release"] = "deploy versions", ["minutes"] = "playtime", ["back"] = "returning retention",
    };
    /// <summary>The ready ones by name, and "races by country" or "crash device" as the picture it asks for.</summary>
    static IEnumerable<Found> Explore(Screen d, string[] words)
    {
        foreach (var l in Lists.In(Place.Explore)) yield return new(Plain.Fit(words, Plain.Of(l.Name), "explore " + FinderBook.Other(l)), 1, () => Hit(Everywhere(d, Place.Explore, l.Key), PlaceIcon(Place.Explore), Plain.Mark(l.Name, words)));
        foreach (var k in d.Ready<Kept>()?.All ?? []) if (ExplorePlace.Read(k.Address) is { } to) yield return new(Plain.Fit(words, Plain.Of(k.Name), "explore kept picture"), 2, () => Hit(to with { You = d.Ask.You }, PlaceIcon(Place.Explore), Plain.Mark(k.Name, words), null, "Kept"));
        var ask = words.Where(w => w.Length > 2 && w is not ("each" or "per" or "the")).ToArray(); if (ask.Length < 2) yield break;
        bool In(string w, string name, string key) => Plain.Of($"{name} {Other.GetValueOrDefault(key)}").Split(' ').Any(x => x.StartsWith(w, StringComparison.Ordinal));
        int Fits(string name, string key, string[] of) => of.Count(w => In(w, name, key));
        var m = Measures.List.Select(x => (M: x, N: Fits(x.Name, x.Key, ask))).Where(x => x.N > 0).OrderByDescending(x => x.N).Select(x => x.M).FirstOrDefault(); if (m == null) yield break;
        var rest = ask.Where(w => !In(w, m.Name, m.Key)).ToArray(); if (rest.Length == 0) yield break;   // what is left says by what
        int i = 0; foreach (var by in Dims.List.Where(x => x.Key is not ("who" or "by" or "problem")).Where(x => Fits(x.Name, x.Key, rest) == rest.Length).Take(3))
            yield return new(50, -i++, () => Hit(Everywhere(d, Place.Explore, "own") with { M = m.Key, By = by.Key }, PlaceIcon(Place.Explore), Plain.Mark($"{m.Name} by {ExplorePlace.Low(by)}", words)));
    }

    // ---- before anything is typed ----
    /// <summary>What was opened last, by its addresses. Each is looked up again, and what is gone is skipped.</summary>
    static Markup Recent(Screen d, string addresses)
    {
        var now = (d.Ask with { F = [], In = null, Q = "", You = false }).ToString().Split('?')[0];
        return Group("Opened last", [.. addresses.Split(' ', StringSplitOptions.RemoveEmptyEntries).Where(a => a != now).Distinct().Take(8).Select(a => One(d, a)).OfType<Markup>().Take(6)]);
    }
    static Markup? One(Screen d, string address)
    {
        var p = address.Split('/'); if (p.Length != 5 || p[1] != "admin" || !Enum.TryParse<Place>(p[2], true, out var place)) return null;
        string list = Uri.UnescapeDataString(p[3]), id = Uri.UnescapeDataString(p[4]); var b = d.Book; var to = Everywhere(d, place, list, id: id);
        if (b.Find(id.Split('@')[0]) is { } who) return Hit(to with { F = place == Place.People && who.Days.Count == 0 ? [new("far", Dims.FoundIt)] : [] }, Draw.Face(who, 28), Name(who, []), id.Contains('@') && Dims.DayOf(id.Split('@')[1]) is { } day ? T(Say.DayHead(day)) : About(who, []), Seen(who));
        switch (place)
        {
            case Place.Racing when Names.IsTrack(id): return Hit(to, Draw.TrackPicture(id), T(Names.Track(id)), null, "Track");
            case Place.Racing when id.Length > 1 && id[0] is 'r' or 'o' && long.TryParse(id[1..], out long n) && b.RaceById.TryGetValue(n, out var r): return Hit(to, Draw.TrackPicture(r.Track), T(Say.Cap(Draw.Track(r.Track))), T(id[0] == 'o' && r.Meet is { } m ? Folks(m.Runs.Select(x => x.P!)) : $"{Draw.Name(r.P)} {Draw.Ended(r)}"), Say.When(r.At));
            case Place.Problems when id.Length > 1 && id[0] == 'p' && long.TryParse(id[1..], out long k): return b.Problems.FirstOrDefault(x => x.Id == k) is { } q ? Hit(d.To(q) with { In = null }, Draw.Icon("problems"), T(q.Title), T(State(q)), Say.Brief(q.Last)) : null;
            case Place.Problems when list == "releases": return b.Releases.FirstOrDefault(x => x.Key == id) is { } rel ? Hit(to, PlaceIcon(place), T($"The release of {rel.Name}"), null, rel.Live ? "Live" : null) : null;
            case Place.Problems when list == "devices": return b.Visits.Any(v => v.Model == id) || b.Reports.Any(x => x.Model == id) ? Hit(to, Glyphs.Of(b, "model", id), T(id), null, "Device") : null;
            case Place.Growth when list == "links": return b.Links.FirstOrDefault(x => x.Tag == id) is { } l ? Hit(to, Draw.Icon("link"), T(l.Name), null, "Link you posted") : null;
            case Place.Growth when list == "shared": return b.Shares.FirstOrDefault(x => x.Id == id) is { } s ? Hit(to, Draw.TrackPicture(s.Track), T(s.Title), T($"By {Draw.Name(s.By, false)}"), "Shared result") : null;
            case Place.Growth when b.Visits.Any(v => v.Came.Label == id): return Hit(to, Glyphs.Of(b, "came", id), T(id), null, "Where they came from");
            default: return null;
        }
    }
    static readonly (Place Place, string List)[] First = [(Place.People, "here"), (Place.People, "today"), (Place.People, "new"), (Place.People, "back"), (Place.Racing, "all"), (Place.Racing, "online"), (Place.Racing, "tracks"), (Place.Growth, "links"), (Place.Growth, "from"), (Place.Problems, "current"), (Place.Problems, "devices")];
    static Markup Ready(Screen d) => Group("Lists", [.. First.Select(f => Lists.In(f.Place).FirstOrDefault(l => l.Key == f.List)).OfType<DeskList>().Select(l => Hit(Everywhere(d, l.Place, l.Key), PlaceIcon(l.Place), T(l.Name), null, Shell.NameOf(l.Place)))]);
}
