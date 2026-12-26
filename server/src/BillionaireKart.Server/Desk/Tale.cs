using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Problems;

namespace BillionaireKart.Server.Desk;

/// <summary>What somebody did, in words: a day as a sentence or two, and a visit as lines in order. Both say only what is on record, and what says nothing to a
/// reader (a menu in passing, a kind of deed that this server does not know yet) is left out.</summary>
public static class Tale
{
    /// <summary>Something they did, to follow "they": "won Davos Circuit". What has a comma or an "and" of its own stands as its own sentence.</summary>
    readonly record struct Part(Markup Text, bool Own = false);
    static Part P(MarkupHandler text) => new(Markup.Of(text));
    static Markup T(string text) => Markup.Of($"{text}");

    // ---- a day ----
    /// <summary>One day in a sentence or two: "Raced 3 times, finished 2nd at best on Davos Circuit, and ended one early. Shared the result." What went wrong follows, in red.
    /// It has no links, as it stands in a row that is one. The visits are theirs on that day, in order.</summary>
    public static Markup Day(Screen d, Person p, IReadOnlyList<Visit> visits, DateOnly day)
    {
        var now = day == DeskClock.Today ? Now(visits) : null; var parts = new List<Part>(); var races = visits.SelectMany(v => v.Races).Where(r => r.Over && r.Day == day).OrderBy(r => r.At).ToList(); bool raced = races.Count > 0 || visits.Any(v => v.Races.Exists(r => r.Day == day));
        var stays = visits.SelectMany(v => v.Stays).ToList(); var met = Rooms(stays, races, now != null); parts.AddRange(met); if (races.Count > 0) parts.Add(Raced(races, stays.Count > 0, visits));
        parts.AddRange(Besides(d, visits, raced));
        if (!raced && stays.Count == 0) parts = Idle(visits, parts);
        var said = Sentences(parts); var hurt = Hurt(visits);
        return Markup.Of($"{(now != null ? Sentence(now) : null)}{(now != null && !said.IsEmpty ? " " : "")}{said}{(hurt.IsEmpty ? null : Markup.Of($" <span class=\"hurt\">{hurt}</span>"))}");
    }

    static bool Still(Stay s) => s.To is not { } t || t > DeskClock.Now;
    static bool There(Person p, string code) => p.Here && p.Visits.Any(v => v.Here && v.Stays.Any(s => s.Code == code && Still(s)));
    /// <summary>"you, Bex, and Callum", with the names set apart from the words, as a name can have a comma or an "and" in it.</summary>
    static Markup Folk(IReadOnlyList<Person> them)
    {
        var some = them.OrderByDescending(o => o.You).ThenByDescending(o => o.Star).Take(them.Count > 5 ? 4 : 5).Select(o => o.You ? T("you") : Markup.Of($"<bdi class=\"tn\">{o.Name}</bdi>")); return Say.List(them.Count > 5 ? some.Append(T($"{Say.Word(them.Count - 4)} others")) : some);
    }

    /// <summary>What they are in the middle of: "is in a room with you and Tobias, on lap 2 of Davos Circuit".</summary>
    static Markup? Now(IReadOnlyList<Visit> visits)
    {
        var v = visits.FirstOrDefault(v => v.Here); if (v == null) return null;
        var race = v.Races.FirstOrDefault(r => r.End == "going"); var stay = v.Stays.LastOrDefault(Still); var on = race == null ? null : Markup.Of($"on lap {race.Lap} of {OnTrack(race)}");
        if (stay == null) return on == null ? null : Markup.Of($"is {on}{(race!.Online ? " online" : "")}");
        var with = stay.With.Where(o => There(o, stay.Code)).ToList(); var room = stay.Public ? "a public room" : "a room";
        var where = with.Count > 0 ? Markup.Of($"is in {room} with {Folk(with)}") : race is { Online: true } ? Markup.Of($"is in {room}") : Markup.Of($"is alone in {room}");
        return on == null ? where : Markup.Of($"{where}, {on}");
    }

    /// <summary>Whom they were in rooms with. The room they are in at this moment has been said.</summary>
    static IEnumerable<Part> Rooms(List<Stay> stays, List<RaceRun> races, bool now)
    {
        var past = stays.Where(s => !(now && Still(s))).ToList(); var here = stays.Except(past).SelectMany(s => s.With.Where(o => There(o, s.Code))).ToHashSet();
        var friends = stays.Where(s => !s.Public).SelectMany(s => s.With).Where(o => !here.Contains(o)).Distinct().ToList(); var others = stays.Where(s => s.Public).SelectMany(s => s.With).Where(o => !here.Contains(o) && !friends.Contains(o)).Distinct().ToList();
        if (friends.Count > 0) yield return new(Markup.Of($"was in a room with {Folk(friends)}"), friends.Count > 1);
        if (others.Count > 0) yield return new(Markup.Of($"met {Folk(others)} in a public room"), others.Count > 1);
        // somebody who is not on record any more can have been there, and then there was a race with more than one in it
        if (past.Count > 0 && !(now && past.Count < stays.Count) && friends.Count + others.Count + here.Count == 0 && !races.Exists(r => r.Online)) yield return P($"waited alone in {(past.TrueForAll(s => s.Public) ? "a public room" : "a room")}");
    }

    static Markup OnTrack(RaceRun r) => r.Track == null ? T(r.Mode == "timetrial" ? "a time trial" : "a race") : Markup.Of($"{(r.Mode == "timetrial" ? "a time trial on " : "")}<b>{Draw.Track(r.Track)}</b>");
    /// <summary>The crash or the disappearance that ended a race: the last one of its visit, and nothing was heard after it.</summary>
    internal static Report? EndOf(RaceRun r) => r.End is "crashed" or "closed" && r.V!.Races[^1] == r ? r.V.Reports.LastOrDefault(x => x.Problem.Kind is ProblemKind.Crash or ProblemKind.Vanished && x.At >= r.At && (x.InRace || x.Track == r.Track)) : null;

    static Part Raced(List<RaceRun> all, bool room, IReadOnlyList<Visit> visits)
    {
        var online = !room && all.TrueForAll(r => r.Online) ? " online" : "";
        if (all is [var one])
        {
            var on = OnTrack(one); bool trial = one.Mode == "timetrial";
            return one.End switch
            {
                "finished" when trial => P($"drove {on}{(one.Seconds is double s ? $" in {Say.Lap(s)}" : "")}"),
                "finished" => one.Place switch { 1 => P($"won {on}{online}"), int n => P($"finished {Say.Ordinal(n)} on {on}{online}"), null => P($"finished {on}{online}") },
                "restarted" => P($"started over on lap {one.Lap} of {on}{online}{Draw.After(one)}"), "quit" => P($"gave up on lap {one.Lap} of {on}{online}{Draw.After(one)}"),
                _ => one.End == "crashed" || EndOf(one) != null ? trial ? P($"drove {on}") : one.Track == null ? P($"raced once{online}") : P($"raced on {on}{online}") : P($"closed the game on lap {one.Lap} of {on}{online}{Draw.After(one)}"),
            };
        }
        int count = all.Count, done = all.Count(r => r.Finished), wins = all.Count(r => r.Place == 1), early = all.Count(r => r.Early); var placed = all.Where(r => r.Place != null).OrderBy(r => r.Place).ToList(); bool trials = all.TrueForAll(r => r.Mode == "timetrial"), same = all[0].Track != null && all.TrueForAll(r => r.Track == all[0].Track);
        var where = same ? Markup.Of($" on <b>{Draw.Track(all[0].Track)}</b>") : Markup.Empty;
        var said = new List<Markup> { trials ? Markup.Of($"drove <b>{Say.Word(count)}</b> time trials{where}") : Markup.Of($"raced <b>{Say.Times(count)}</b>{where}{online}") };
        if (done == 0) said.Add(T(count == 2 ? "finished neither" : "finished none"));
        else if (trials) { if (same && all.Min(r => r.Seconds) is double best) said.Add(T($"needed {Say.Lap(best)} at best")); }
        else if (wins == count) said.Add(T(count == 2 ? "won both" : "won every one"));
        else if (wins > 0) said.Add(T($"won {Say.Word(wins)}"));
        else if (placed.Count > 0) said.Add(Markup.Of($"finished {Say.Ordinal(placed[0].Place!.Value)}{(placed.Count > 1 ? " at best" : "")}{(same || placed[0].Track == null ? null : Markup.Of($" on {Draw.Track(placed[0].Track)}"))}"));
        if (early > 0 && done > 0) said.Add(T($"ended {Say.Word(early)} early{(early == 1 ? Draw.After(all.Find(r => r.Early)!) : "")}"));
        return new(Say.List(said), said.Count > 1);
    }

    static bool Has(IReadOnlyList<Visit> visits, string deed) => visits.Any(v => v.Did.Contains(deed));
    static IEnumerable<Note> All(IReadOnlyList<Visit> visits, string deed) => visits.SelectMany(v => v.Notes).Where(x => x.Key == deed || deed[^1] == ':' && x.Key.StartsWith(deed, StringComparison.Ordinal));
    static string Cup(string? about, bool start = false)
    {
        var x = (about ?? "").Split(' '); var name = x[0].Length > 0 ? "the " + Names.Cup(x[0]) : "a cup";
        return x.Length < 2 || !int.TryParse(x[1], out int n) ? "finished " + name : n == 1 ? "won " + name : $"finished {name} in {Say.Ordinal(n)} place";
    }
    static Markup Whose(Screen d, string? id, bool link)
    {
        var by = d.Book.Shares.FirstOrDefault(s => s.Id == id)?.By; return by == null ? T("a shared result") : by.You ? T("your shared result") : Markup.Of($"{(link ? Draw.NameLink(d, by) : Markup.Of($"<bdi class=\"tn\">{by.Name}</bdi>"))}’s shared result");
    }
    static string Their(Visit v) => v.P is { You: true } ? "your" : "their";
    static bool OnTv(IReadOnlyList<Visit> visits) => Has(visits, "tv_on") || visits.Any(v => v.Races.Exists(r => r.OnTv));

    /// <summary>What they did besides racing, as far as it says something about the day.</summary>
    static IEnumerable<Part> Besides(Screen d, IReadOnlyList<Visit> visits, bool raced)
    {
        var their = Their(visits[0]);
        foreach (var cup in All(visits, "cup_end").Select(x => Cup(x.About)).Distinct()) yield return P($"{cup}");
        var opened = All(visits, "challenge_open").Select(x => Whose(d, x.About, false).ToString()).Distinct().ToList(); if (opened.Count == 1) yield return P($"opened {Markup.Raw(opened[0])}"); else if (opened.Count > 1) yield return P($"opened {Say.Word(opened.Count)} shared results");
        if (OnTv(visits)) yield return P($"{(raced ? "played on a TV" : "moved the game to a TV")}");
        if (Has(visits, "pad_join")) yield return P($"connected a phone as a controller");
        if (Has(visits, "page:pad")) yield return P($"used {their} phone as a controller");
        var shared = All(visits, "share:").Select(HowShared).Distinct().ToList(); if (shared.Count > 0) yield return P($"{(shared.Exists(s => s is "shared" or "copied") ? "shared" : shared.Contains("qr") ? "showed the code of" : "saved the picture of")} the result");
        if (Has(visits, "invite")) yield return P($"sent a link to {their} room");
        if (Has(visits, "download")) yield return P($"downloaded our app");
    }

    /// <summary>A day without a race or a room: what they looked at, and how far that went.</summary>
    static List<Part> Idle(IReadOnlyList<Visit> visits, List<Part> did)
    {
        var site = Site(visits).ToList(); bool opened = visits.Any(v => v.Opened), here = visits.Any(v => v.Here), pad = Has(visits, "page:pad"); var all = new List<Part>();
        if (!opened)
        {
            if (site.Count == 0 && did.Count == 0) return [P($"{(visits.Any(v => v.Landed is "room" or "roomqr") ? "followed a link to a room and left" : visits.Any(v => v.Landed is "play" or "quick" or "installed" or "app" or "shortcut") ? "left" : "")}{(visits.Any(v => v.Landed is "room" or "roomqr" or "play" or "quick" or "installed" or "app" or "shortcut") ? " before the game had loaded" : "saw the website and left")}")];
            all.AddRange(site.Take(3)); all.AddRange(did); if (!here && !pad) all.Add(P($"left")); return all;
        }
        // the front page is on the way to the game, and a page that somebody looked for is not
        if (visits.Any(v => v.Reports.Exists(x => x.Problem.Kind == ProblemKind.Start)) && !Ran(visits)) return [.. site.Where((_, i) => i < 2 && !OnlyFront(visits)), .. did, P($"tried to open the game")];
        if (!OnlyFront(visits)) all.AddRange(site.Where(s => !s.Text.ToString().Contains("front page", StringComparison.Ordinal)).Take(2));
        var menus = Menus(visits).ToList(); all.AddRange(did);
        all.Add(menus.Count > 2 ? P($"looked around the menus") : menus.Count > 0 ? P($"looked at {Say.List(menus)}") : did.Count > 0 ? default : visits.All(v => v.Resumed) ? P($"came back to the game {(visits[0].P is { You: true } ? "you" : "they")} had left open") : P($"opened the game"));
        all.Add(P($"{(here ? "has not raced yet" : "did not race")}")); return [.. all.Where(x => x.Text != null)];
    }
    /// <summary>Something was seen of the game, so it did start at least once.</summary>
    static bool Ran(IReadOnlyList<Visit> visits) => visits.Any(v => v.Races.Count > 0 || v.Stays.Count > 0) || Menus(visits).Any();
    static bool OnlyFront(IReadOnlyList<Visit> visits) => All(visits, "page:").All(x => x.Key is "page:front");

    static readonly (string Deed, string Name)[] Screens = [("screen:items", "the items"), ("screen:howto", "How to Play"), ("screen:records", "Records"), ("screen:options", "Options"), ("install_open", "Get the App"), ("screen:racers", "the racers"), ("screen:tracks", "the tracks"), ("screen:cups", "the cups"), ("screen:online", "online play")];
    static IEnumerable<string> Menus(IReadOnlyList<Visit> visits) => Screens.Where(s => Has(visits, s.Deed)).Select(s => s.Name);

    // ---- the website ----
    static readonly (string Part, string Name)[] Front = [("racers", "the racers"), ("chaos", "the items"), ("tracks", "the tracks"), ("together", "playing together"), ("rich", "the Rich List")];
    /// <summary>How far down the front page they came: "looked at the front page as far as the tracks".</summary>
    static string FrontPage(IReadOnlyList<Visit> visits) => Has(visits, "section:end") || Has(visits, "section:foot") ? "looked at the whole front page" : Array.FindLastIndex(Front, f => Has(visits, "section:" + f.Part)) is >= 0 and var i ? "looked at the front page as far as " + Front[i].Name : "saw the front page";
    static IEnumerable<Part> Site(IReadOnlyList<Visit> visits)
    {
        if (Has(visits, "page:front")) yield return P($"{FrontPage(visits)}");
        var guides = All(visits, "page:guide").Concat(All(visits, "page:guide:")).Select(x => x.Key.Split(':').ElementAtOrDefault(2)).Distinct().ToList();
        if (guides.Count is 1 or 2 && !guides.Contains(null)) yield return P($"read the {Say.List(guides.Select(g => Names.Track(g!)))} {(guides.Count == 1 ? "guide" : "guides")}"); else if (guides.Count > 0) yield return P($"read {(guides.Count == 1 ? "a track guide" : $"{Say.Word(guides.Count)} track guides")}");
        if (Has(visits, "page:quiz")) yield return P($"{(All(visits, "page:license").Any() ? "took the driver quiz" : "opened the driver quiz")}"); else if (All(visits, "page:license").Any()) yield return P($"looked at a driver’s license");
        if (Has(visits, "page:directory")) yield return P($"looked through the tracks"); if (Has(visits, "page:tvguide")) yield return P($"read how to play on a TV"); if (Has(visits, "page:support")) yield return P($"read How to Play"); if (Has(visits, "page:bench")) yield return P($"looked at KartBench");
        var apps = All(visits, "page:download").Concat(All(visits, "page:download:")).Select(x => x.Key.Split(':').ElementAtOrDefault(2)).OfType<string>().Distinct().Select(GuideWords.Page).ToList(); if (apps.Count > 0) yield return P($"read how to get the app for {Say.List(apps)}");
        var films = All(visits, "preview:").Select(x => x.Key[8..]).Where(t => t.Length > 0).Distinct().ToList(); if (films.Count == 1) yield return P($"watched {(guides.Count == 1 && guides[0] == films[0] ? "its" : $"the {Names.Track(films[0])}")} preview"); else if (films.Count > 1) yield return P($"watched {Say.Word(films.Count)} track previews");
    }

    static string HowShared(Note x) => x.About switch { "saved" => "saved", "qr" => "qr", "copied" => "copied", _ => x.Key.Contains("CopyToPasteboard", StringComparison.Ordinal) ? "copied" : x.Key.Contains("SaveToCameraRoll", StringComparison.Ordinal) ? "saved" : "shared" };
    static readonly (string Says, string Name)[] Ways = [("whatsapp", "WhatsApp"), ("activity.Message", "Messages"), ("messaging", "Messages"), ("activity.Mail", "Mail"), ("gmail", "Gmail"), ("telegram", "Telegram"), ("discord", "Discord"), ("instagram", "Instagram"), ("facebook", "Facebook"), ("reddit", "Reddit"), ("AirDrop", "AirDrop"), ("gamecenter", "Game Center"), ("shareplay", "SharePlay"), ("steam", "Steam")];
    /// <summary>" in Messages". A phone says it by a name that only a developer knows, and one that is not known here is left out.</summary>
    static string Through(string? way) => string.IsNullOrEmpty(way) ? "" : Ways.FirstOrDefault(w => way.Contains(w.Says, StringComparison.OrdinalIgnoreCase)).Name is { } n ? " in " + n : way.Contains('.') || way.Contains('/') ? "" : " in " + way;

    // ---- what went wrong ----
    /// <summary>What they must have noticed that day. A script that failed or a file that did not come is on the page of the visit.</summary>
    static Markup Hurt(IReadOnlyList<Visit> visits)
    {
        var all = visits.SelectMany(v => v.Reports).ToList(); var game = new List<Markup>(); var rest = new List<Markup>(); int Of(params ProblemKind[] kinds) => all.Count(x => kinds.Contains(x.Problem.Kind)); static string More(int n) => n > 1 ? " " + Say.Times(n) : "";
        if (Of(ProblemKind.Start) is > 0 and var none) if (Ran(visits)) rest.Add(T(none == 1 ? "one time the game did not start" : $"{Say.Times(none)} the game did not start")); else game.Add(T("did not start" + More(none)));
        var tv = all.Where(x => x.Problem.Kind == ProblemKind.Tv).ToList(); bool Tv(string word) => tv.Exists(x => x.Problem.Title.Contains(word, StringComparison.Ordinal));
        if (Tv("did not move") || tv.Count == 0 && Has(visits, "tv_fail")) { if (OnTv(visits)) rest.Add(T("one try to move the game to the TV failed")); else game.Add(T("did not move to the TV")); }
        if (Tv("controller")) rest.Add(T("the controller stopped working on the TV")); if (Tv("disconnected") || tv.Count == 0 && Has(visits, "tv_drops")) rest.Add(T("the TV kept disconnecting"));
        if (Of(ProblemKind.Late) > 0) rest.Add(T("a race was not ready after a minute"));
        if (Of(ProblemKind.Freeze) is > 0 and var still) game.Add(T("stood still for seconds" + More(still)));
        if (Of(ProblemKind.Picture) > 0) rest.Add(T("the picture went away")); if (Of(ProblemKind.Online) is > 0 and var cut) rest.Add(T("the connection broke in a race" + More(cut))); if (Of(ProblemKind.Refused) > 0) rest.Add(T($"the server turned {(visits[0].P is { You: true } ? "you" : "them")} away"));
        foreach (var (kind, n, word) in new[] { (ProblemKind.Vanished, Of(ProblemKind.Vanished), "disappeared"), (ProblemKind.Crash, Crashes(all), "crashed") })
        {
            if (n == 0) continue; var mine = all.Where(x => x.Problem.Kind == kind).ToList(); bool Of2(string what) => mine.TrueForAll(x => x.Problem.Title.StartsWith(what, StringComparison.Ordinal));
            var end = n == 1 ? visits.SelectMany(v => v.Races).FirstOrDefault(r => EndOf(r) is { } e && mine.Contains(e)) : null;
            if (Of2("The front page")) rest.Add(T($"the front page {word}{More(n)}")); else if (Of2("The phone controller")) rest.Add(T($"the phone controller {word}{More(n)}")); else game.Add(T($"{word}{More(n)}{(end != null ? $" on lap {end.Lap}{Draw.After(end)}" : "")}"));
        }
        if (game.Count > 0) rest.Insert(0, Markup.Of($"the game {Say.List(game)}")); return Join(rest.Select(Sentence));
    }
    /// <summary>What went wrong on a visit. An app tells of its own crash a second time, with what only it knows. That is no second one.</summary>
    internal static IEnumerable<Report> Told(Visit? v) => v == null ? [] : v.Reports.Where(x => x.Sure != null || x.Problem.Kind != ProblemKind.Crash || !v.Reports.Exists(r => r.Crash));
    static int Crashes(IReadOnlyList<Report> all) => all.Count(x => x.Crash) is > 0 and var n ? n : all.Any(x => x.Problem.Kind == ProblemKind.Crash) ? 1 : 0;

    // ---- sentences ----
    /// <summary>Every text here begins with a small letter of its own, never with a name or a tag.</summary>
    static Markup Cap(Markup m) { var s = m.ToString(); return s.Length == 0 ? m : Markup.Raw(char.ToUpperInvariant(s[0]) + s[1..]); }
    static Markup Sentence(Markup m) => Markup.Of($"{Cap(m)}.");
    static Markup Join(IEnumerable<Markup> sentences) => sentences.Aggregate(Markup.Empty, (a, b) => a.IsEmpty ? b : Markup.Of($"{a} {b}"));
    /// <summary>Short things become one sentence together: "Won Davos Circuit and shared the result."</summary>
    static Markup Sentences(IEnumerable<Part> parts)
    {
        var all = new List<Markup>(); var few = new List<Markup>(); void Flush() { if (few.Count > 0) all.Add(Sentence(few is [var a, var b] && a.ToString().Contains(" and ", StringComparison.Ordinal) ? Markup.Of($"{a}, and {b}") : Say.List(few))); few.Clear(); }
        foreach (var p in parts) if (p.Own) { Flush(); all.Add(Sentence(p.Text)); } else few.Add(p.Text);
        Flush(); return Join(all);
    }

    // ---- a visit ----
    /// <summary>One visit as lines in order, besides its races: "Read the Davos Circuit guide", "Was in a room with An". Trouble (a crash, a freeze) is marked. A person and a
    /// problem in it can be pressed, so a line never stands inside a link.</summary>
    public static IReadOnlyList<(DateTimeOffset At, Markup Text, bool Trouble)> Story(Screen d, Visit v)
    {
        IReadOnlyList<Visit> me = [v]; var lines = new List<(DateTimeOffset At, Markup Text, bool Trouble)>(); void Add(DateTimeOffset at, Markup text, bool bad = false) => lines.Add((at, Cap(text), bad)); bool raced = v.Races.Count > 0; var up = v.Notes.FirstOrDefault(x => x.Key == Note.Loaded);
        DateTimeOffset When(Func<Note, bool> of) => v.Notes.FirstOrDefault(of)?.At ?? v.At; bool page = false; var seen = new HashSet<string>();
        if (v.Resumed) Add(v.At, T($"came back to the game {(v.P is { You: true } ? "you" : "they")} had left open"));
        foreach (var x in v.Notes)
        {
            var kind = x.Key.Split(':')[0]; if (kind is "page" or "preview" && x.Key != "page:pad") page = true;
            if (Line(x) is { } line && seen.Add(line.ToString())) Add(x.At, line);
        }
        if (v.Opened && page && !v.Resumed) Add(up?.At ?? When(x => x.Key.StartsWith("screen:", StringComparison.Ordinal)), T("opened the game"));
        var menus = Screens.Where(s => v.Did.Contains(s.Deed) && s.Deed != "install_open" && (!raced && v.Stays.Count == 0 || s.Deed is "screen:items" or "screen:howto" or "screen:records" or "screen:options")).ToList();
        if (menus.Count > 0) Add(When(x => menus.Exists(m => m.Deed == x.Key)), T("looked at " + Say.List(menus.Select(m => m.Name))));
        foreach (var s in v.Stays)
        {
            bool now = v.Here && Still(s); var with = now ? s.With.Where(o => There(o, s.Code)).ToList() : s.With; var room = s.Public ? "a public room" : "a room"; var stayed = now ? "" : Long((s.To ?? v.Last) - s.From); bool company = with.Count > 0 || v.Races.Exists(r => r.Online && r.At >= s.From && (s.To == null || r.At <= s.To));
            Add(s.From, with.Count > 0 ? Markup.Of($"{(now ? "is" : "was")} in {room} with {Say.List(with.OrderByDescending(o => o.You).ThenByDescending(o => o.Star).Select(o => Draw.NameLink(d, o, false)))}{stayed}") : company ? Markup.Of($"{(now ? "is" : "was")} in {room}{stayed}") : now ? T($"is alone in {room}") : T($"waited alone in {room}{stayed}"));
        }
        foreach (var g in Told(v).GroupBy(x => x.Problem))
        {
            var end = g.Count() == 1 ? v.Races.FirstOrDefault(r => EndOf(r) == g.First()) : null;
            Add(g.First().At, Markup.Of($"<a class=\"lk\" href=\"{d.To(g.Key)}\">{Cap(T(Fault(g.Key, v.P is { You: true })))}</a>{(end != null ? $" on lap {end.Lap}{Draw.After(end)}" : g.Count() > 1 ? " " + Say.Times(g.Count()) : "")}"), true);
        }
        if (!v.Reports.Exists(x => x.Problem.Kind == ProblemKind.Tv)) foreach (var (deed, text) in new[] { ("tv_fail", "the game did not move to the TV"), ("tv_drops", "the TV kept disconnecting") }) if (v.Did.Contains(deed)) Add(When(x => x.Key == deed), T(text), true);
        var story = lines.OrderBy(l => l.At).ToList(); bool failed = v.Reports.Exists(x => x.Problem.Kind == ProblemKind.Start) && !Ran(me);
        if (!v.Opened && !v.Here && !v.Did.Contains("page:pad")) story.Add((v.Last, T(page ? "Left without opening the game" : failed ? "Left" : "Left before the game had loaded"), false));
        else if (v.Opened && !v.Here && !raced && v.Stays.Count == 0 && !failed) { if (story.Count == 0) story.Add((v.Last, T("Opened the game"), false)); story.Add((v.Last, T("Did not race"), false)); }
        return story;

        Markup? Line(Note x)
        {
            var part = x.Key.Split(':', 3); var of = part.ElementAtOrDefault(2) ?? part.ElementAtOrDefault(1);
            switch (part[0])
            {
                case "page": return part[1] switch
                {
                    "front" => T(FrontPage(me)), "guide" => T(part.Length > 2 ? $"read the {Names.Track(part[2])} guide" : "read a track guide"), "quiz" => T(v.Did.Contains("page:license") ? "took the driver quiz" : "opened the driver quiz"),
                    "license" => T(x.About is { } racer ? $"looked at the driver’s license of {Names.Racer(racer)}" : "looked at a driver’s license"), "directory" => T("looked through the tracks"), "tvguide" => T("read how to play on a TV"), "support" => T("read How to Play"), "bench" => T("looked at KartBench"),
                    "download" => T(part.Length > 2 ? $"read how to get the app for {GuideWords.Page(part[2])}" : "read how to get the app"), "pad" => T($"used {Their(v)} phone as a controller"), _ => T("read another page of the website"),
                };
                case "preview": return of is { Length: > 0 } ? T($"watched the {Names.Track(of)} preview") : null;
                case "download": return T("downloaded our app"); case "install_open": return T("opened Get the App"); case "pad_join": return T("connected a phone as a controller"); case "tv_on": return T("moved the game to a TV");
                case "challenge_open": return Markup.Of($"opened {Whose(d, x.About, true)}"); case "cup_end": return T(Cup(x.About));
                case "share": return T(HowShared(x) switch { "copied" => "copied a link to the result", "saved" => "saved the picture of the result", "qr" => "showed the code of the result", _ => "shared the result" + Through(string.Join(':', x.Key.Split(':').Skip(1))) });
                case "invite": var how = (x.About ?? "").Split(' ', 2); return T(how[0] == "copied" ? $"copied a link to {Their(v)} room" : $"sent a link to {Their(v)} room" + Through(how.ElementAtOrDefault(1)));
                default: return null;   // sections and menus are said together, trouble by its report, and what a newer game may tell not at all
            }
        }
    }
    static string Long(TimeSpan t) => t.TotalSeconds < 1 ? " for a moment" : $" for {Say.Minutes(t.TotalMinutes)}";

    /// <summary>What a problem was to the one who had it.</summary>
    static string Fault(Trouble p, bool you) => p.Kind switch
    {
        ProblemKind.Crash or ProblemKind.Vanished => (p.Title.StartsWith("The front page", StringComparison.Ordinal) ? "the front page" : p.Title.StartsWith("The phone controller", StringComparison.Ordinal) ? "the phone controller" : "the game") + (p.Kind == ProblemKind.Crash ? " crashed" : " disappeared"),
        ProblemKind.Start => p.Title.Contains("no 3D graphics", StringComparison.Ordinal) ? "the game did not start, because the browser has no 3D graphics" : "the game did not start", ProblemKind.Late => "a race was not ready after a minute", ProblemKind.Freeze => "the game stood still for seconds",
        ProblemKind.Picture => "the picture went away", ProblemKind.Online => "the connection broke in a race", ProblemKind.Refused => $"the server turned {(you ? "you" : "them")} away", ProblemKind.Error => "something broke in the game", ProblemKind.File => "a file did not load", ProblemKind.Shader => "a part of the picture could not be drawn", ProblemKind.App => "a part of the app failed",
        ProblemKind.Tv => p.Title.Contains("disconnected", StringComparison.Ordinal) ? "the TV kept disconnecting" : p.Title.Contains("controller stopped", StringComparison.Ordinal) ? "the controller stopped working on the TV" : "the game did not move to the TV", _ => throw new ArgumentOutOfRangeException(nameof(p)),
    };
}
