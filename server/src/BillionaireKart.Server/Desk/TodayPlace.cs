using System.Globalization;

namespace BillionaireKart.Server.Desk;

/// <summary>The first page: a day in a sentence, the days around it, and everybody who was here, day after day, with what they did. Beside them stands the day by the hour (DayLines.cs).</summary>
public static class TodayPlace
{
    const int Days = 14, Many = 40;
    public static readonly IReadOnlyList<DeskList> Lists = [new(Place.Today, "all", "Today", Kind.Days) { Middle = Middle, Gather = v => new(Markup.Empty, Stream(v), 0), Sheet = PersonPage.Of, Board = DayLines.Board }];

    /// <summary>The day that is looked at: today, unless the address names another one.</summary>
    public static DateOnly TheDay(View v) => v.Span.To is { } d && !v.Span.IsAll ? d : DeskClock.Today;
    /// <summary>The same view of that day alone, which its sentence and all its pictures are counted from.</summary>
    public static View Of(View v, DateOnly day) => new(v.Screen, v.List, day == DeskClock.Today ? Span.Of("today") : Span.Day(day), v.F, "", v.You);
    static Ask ToDay(Screen d, DateOnly day) => d.Ask with { ListKey = null, Id = null, As = null, In = day == DeskClock.Today ? null : Span.Key1(day) };

    // ---- who was here ----
    /// <summary>Somebody on one day, with the visits that count on it in order.</summary>
    sealed record There(Person P, DateOnly Day, List<Visit> Visits)
    {
        public bool Played { get; } = Visits.Exists(v => v.Opened);
        public bool Here { get; } = Visits.Exists(v => v.Here) && Day == DeskClock.Today;
        /// <summary>The last that was heard of them on that day. What went on after midnight is said on the next one.</summary>
        public DateTimeOffset Last { get; } = Visits.Max(v => v.Last) is var last && DeskClock.Day(last) > Day ? DeskClock.Begins(Day.AddDays(1)).AddMinutes(-1) : last;
        /// <summary>Whether they came back that day, or were new.</summary>
        public bool Back { get; } = Visits.Exists(v => v.Opened && v.Back);
        /// <summary>Nothing is lost when they are folded away: they opened the game, and that was all.</summary>
        public bool Quiet => !P.Star && !P.You && !Here && Visits.TrueForAll(v => !v.Races.Exists(r => r.Day == Day) && v.Stays.Count == 0 && v.Reports.Count == 0);
    }
    static IEnumerable<IGrouping<DateOnly, There>> ByDay(View v) => v.Scope.Rows(From.Everything).Cast<Visit>().SelectMany(x => v.Scope.DaysOf(x).Select(d => (Day: d, X: x))).GroupBy(x => (x.Day, x.X.P!)).Select(g => new There(g.Key.Item2, g.Key.Day, [.. g.Select(x => x.X)])).GroupBy(t => t.Day).OrderByDescending(g => g.Key);

    /// <summary>What was unfolded, in the address: "web.2026-12-20~quiet.2026-12-19".</summary>
    static HashSet<string> Open(Ask ask) => [.. (ask.As ?? "").Split('~', StringSplitOptions.RemoveEmptyEntries)];

    static List<Item> Stream(View v)
    {
        var d = v.Screen; var open = Open(d.Ask); var all = new List<Item>(); var today = DeskClock.Today; bool looking = PeoplePlace.Lookers(v), any = !v.Span.IsOneDay || v.Span.To == today;
        var days = ByDay(v).ToList(); if (any) all.AddRange(days.SelectMany(g => g).Where(t => t.Here && t.Played).DistinctBy(t => t.P).OrderByDescending(t => t.Last).Select(t => Person(t, "Here now")));
        foreach (var g in days)
        {
            var head = Say.DayHead(g.Key); var people = g.Where(t => !(any && t.Here && t.Played)).OrderByDescending(t => t.Last).ToList(); var played = people.Where(t => t.Played).ToList(); var web = people.Where(t => !t.Played).ToList();
            var quiet = played.Count > Many ? played.Where(t => t.Quiet).ToList() : []; if (quiet.Count > 0) played = [.. played.Where(t => !t.Quiet)];
            all.AddRange(played.Select(t => Person(t, head)));
            Fold("quiet", quiet, played.Count > 0 ? "more played and did not race" : quiet.Count == 1 ? "person played and did not race" : "people played and did not race");
            if (looking) all.AddRange(web.Select(t => Person(t, head))); else Fold("web", web, g.Any(t => t.Played) ? "more only saw the website" : web.Count == 1 ? "person only saw the website" : "people only saw the website");

            void Fold(string what, List<There> them, string say)
            {
                if (them.Count == 0) return; var key = $"{what}.{Span.Key1(g.Key)}"; bool shown = open.Contains(key);
                // the latest twelve that were opened stay so: an address has an end
                var to = d.Ask with { As = string.Join('~', shown ? open.Where(o => o != key) : open.TakeLast(11).Append(key)) };
                all.Add(new("fold-" + key, head, () => Markup.Of($"<a class=\"fold\" href=\"{to}\" data-stay data-k=\"fold-{key}\" aria-expanded=\"{(shown ? "true" : "false")}\">{Say.Cap(Say.Word(them.Count))} {say}. <b>{(shown ? "Hide them" : "Show them")}</b></a>")) { Plain = true });
                if (shown) all.AddRange(them.Select(t => Person(t, head)));
            }
        }
        return all;
        Item Person(There t, string head) => new($"{t.P.Key}@{Span.Key1(t.Day)}", head, () => Row(d, t), "tale");
    }

    static Markup Row(Screen d, There t)
    {
        var p = t.P; return Markup.Of($"{Draw.Face(p, 32, dot: t.Here)}<span><span class=\"nm\">{Draw.Name(p)}</span>{Draw.Star(p)}{Draw.Tags(p)}<br><span class=\"sb\">{Tale.Day(d, p, t.Visits, t.Day)}<br><span class=\"m\">{string.Join(" · ", Under(t))}</span></span></span><span class=\"tm\">{(t.Here ? "now" : t.Day == DeskClock.Today ? Say.Brief(t.Last) : Say.Time(t.Last))}</span>");
    }
    /// <summary>Where they were and on what, and whether they are new. What their name says already is not said again.</summary>
    static IEnumerable<string> Under(There t)
    {
        var p = t.P; var v = t.Visits.FindLast(x => x.Races.Count > 0) ?? t.Visits.FindLast(x => x.Opened) ?? t.Visits[^1]; var where = t.Visits.FindLast(x => x.City != null)?.City ?? t.Visits.FindLast(x => x.Country != null)?.Country switch { { } c => Analytics.Countries.Name(c), _ => null }; bool label = p.NameIs == NameKind.Label;
        if (where != null && !(label && p.Name.StartsWith(where + ",", StringComparison.Ordinal))) yield return where;
        if (!(label && (p.Name + " ").Contains(v.Model + " ", StringComparison.Ordinal))) yield return v.Model;
        if (p.You) yield break;
        // somebody who had looked at the website before is new on the day they first play
        if (!t.Back && t.Visits.TrueForAll(x => !x.Back)) yield return "New" + (p.Came.How switch { "unknown" => "", "app" => ", in our app", _ => ", from " + (p.Came.Label.StartsWith("A f", StringComparison.Ordinal) ? "a" + p.Came.Label[1..] : p.Came.Label) });
        else if (t.Played) yield return $"{Say.Ordinal(p.Days.Count(x => x <= t.Day))} day here";
    }

    // ---- above them ----
    /// <summary>One day in figures: who played, and how many of them had been here before.</summary>
    readonly record struct Figures(int People, int Back, int New);
    static Figures Count(IEnumerable<Visit> visits) { var all = visits.Where(v => v.Opened).ToList(); return new(all.Select(v => v.P).Distinct().Count(), all.Where(v => v.Back).Select(v => v.P).Distinct().Count(), all.Where(v => !v.Back).Select(v => v.P).Distinct().Count()); }

    /// <summary>The owner was there that day, is in no figure, and nobody else came.</summary>
    internal static bool OnlyYou(View v, DateOnly day) => v is { You: false, Bare: true, Book.You: { } you } && you.Visits.Exists(x => x.Opened && x.On(day));

    /// <summary>"15 people played today. 8 are new, and 7 came back. 8 races. Two more only saw the website."</summary>
    static Markup Said(View v, DateOnly day)
    {
        var d = v.Screen; var one = Of(v, day); bool today = day == DeskClock.Today; var visits = one.Scope.Rows(From.Everything).Cast<Visit>().ToList(); var f = Count(visits); int found = visits.Select(x => x.P!).Distinct().Count(), looked = found - f.People, races = one.Scope.Total("races").N;
        if (day < v.Book.Begins) return Markup.Of($"<b>Nothing is on record for {Say.Date(day)}.</b> The record begins on {Say.Date(v.Book.Begins)}.");
        if (PeoplePlace.Lookers(v)) return found == 0 ? Markup.Of($"<b>Nobody{v.Phrase("far")} {PeoplePlace.DidOf(v)}{one.When}.</b>") : PeoplePlace.Crowd(one, found);
        var web = looked == 0 ? null : Markup.Of($" <span class=\"m\">{(f.People > 0 ? $"{Say.Cap(Say.Word(looked))} more" : looked == 1 ? "One person" : $"{Say.Cap(Say.Word(looked))} people")} only saw the website.</span>");
        if (f.People == 0)
        {
            bool me = OnlyYou(v, day);
            return Markup.Of($"<b>{(me ? "Nobody but you" : "Nobody")}{v.Phrase()} {(!today || one.Besides.Length > 0 ? "played" + one.When : me ? "has played today" : "has played yet today")}.</b>{web}");
        }
        int fresh = f.New, back = f.Back, n = f.People; string are = today ? "are" : "were", all = n == 2 ? "Both" : "All"; Markup New(string s) => To(Place.People, "new", s); Markup Back(string s) => To(Place.People, "back", s);
        var who = v["back"] != null || v["ever"] != null ? null : n == 1 ? back == 0 ? New($"They {are} new") : Back("They came back") : back == 0 ? New($"{all} {are} new") : fresh == 0 ? Back($"{all} came back") : Markup.Of($"{New($"{Say.Num(fresh)} {(fresh == 1 ? today ? "is" : "was" : are)} new")}, and {Back($"{Say.Num(back)} came back")}");
        if (n == 1 && visits.Exists(x => x.Opened && x.P!.You)) return Markup.Of($"<b>Only you {(!today || one.Besides.Length > 0 ? "played" + one.When : "have played today")}.</b> {(races == 0 ? T("No races") : To(Place.Racing, "all", Say.Races(races)))}.{web}");
        return Markup.Of($"{PeoplePlace.Crowd(one, n)}{(who == null ? null : Markup.Of($" {who}."))} {(races == 0 ? T("No races") : To(Place.Racing, "all", Say.Races(races)))}.{web}");

        static Markup T(string s) => Markup.Of($"{s}");
        // where the other list cannot be narrowed like this one, it has other things in it, and nothing leads there
        Markup To(Place place, string list, string text) { var kind = Desk.Lists.Of(place, list).Kind; return v.F.All(x => Dims.Fits(kind, x.Key)) ? Markup.Of($"<a class=\"lk\" href=\"{d.Ask.Go(place, list, v.F) with { In = one.Span.Key }}\">{text}</a>") : T(text); }
    }

    /// <summary>The fourteen days that the one on the screen is among, counted back from today, so that they stay in place while one after another is pressed.</summary>
    static Markup Fortnight(View v, DateOnly day)
    {
        var d = v.Screen; var today = DeskClock.Today; var begins = v.Book.Begins; var at = day < begins ? begins : day > today ? today : day; var to = today.AddDays(-(today.DayNumber - at.DayNumber) / Days * Days); var from = to.AddDays(1 - Days); if (from < begins) from = begins;
        // those who only saw the website are neither new nor back
        bool looking = PeoplePlace.Lookers(v); var by = new Scope(v.Book, new Span("", from, to), v.F, v.You).Count(looking ? "found" : "people", "day").Items.ToDictionary(i => i.Key); int n = to.DayNumber - from.DayNumber + 1; if (n < 2) return Markup.Empty;
        var parts = Enumerable.Range(0, n).Select(i => from.AddDays(i)).Select(x => { var on = by.GetValueOrDefault(Span.Key1(x)); return new Charts.Pair(Span.Key1(x), n > 9 ? x.Day.ToString(CultureInfo.InvariantCulture) : x == today ? "Today" : Say.Weekday(x)[..3], Say.DayHead(x), on?.F.N ?? 0, looking ? null : Count(on?.Rows.Cast<Visit>() ?? []).Back); }).ToList();
        var press = new Press(k => Dims.DayOf(k) is { } x ? ToDay(d, x == day ? today : x) : null, day == today ? null : Span.Key1(day)) { Always = true };
        var older = from > begins ? Markup.Of($"<a class=\"quiet\" href=\"{ToDay(d, from.AddDays(-1))}\" data-k=\"older\">{Draw.Icon("back")}Earlier</a>") : null; var newer = to < today ? Markup.Of($"<a class=\"quiet\" href=\"{ToDay(d, to.AddDays(1))}\" data-k=\"newer\">Later{Draw.Icon("next")}</a>") : null;
        var foot = looking && older == null && newer == null ? null : Markup.Of($"<div class=\"t-foot\">{(looking ? null : Charts.SmallKey(parts, d.Room.Mid, "Came back", "New"))}{older}{newer}</div>"); return Markup.Of($"{Charts.SmallColumns(parts, d.Room.Mid, press, "day")}{foot}");
    }

    static Markup Middle(View v)
    {
        var d = v.Screen; var day = TheDay(v); int todo = d.CountOf(d.Ask.Go(Place.Todo)); var items = v.Gather().Items;
        // the sentence above has said that nobody was here
        var way = items.Count > 0 ? null : v.F.Count > 0 ? Markup.Of($"<a class=\"lk\" href=\"{d.Ask with { F = [], Id = null }}\">Show everybody</a>") : OnlyYou(v, day) ? Markup.Of($"<a class=\"lk\" href=\"{d.Ask with { You = true, Id = null }}\">Show what you did</a>") : null;
        return Markup.Of($"""
            <h1 class="vh t-h1">Today</h1>
            {Shell.PhoneTop("Today", Markup.Of($"<a class=\"quiet only-phone\" href=\"{d.Ask with { Id = "figures" }}\" data-k=\"figs\">{Draw.Icon("explore")}By the hour</a>"), "only-phone")}
            <div class="strip today-say"><p class="say">{Said(v, day)}</p>{Fortnight(v, day)}</div>
            <div class="home only-phone"><a class="quiet" href="{d.Ask.Go(Place.Todo) with { In = null }}" data-k="home-todo">{Draw.Icon("todo")}To do{(todo > 0 ? Markup.Of($" <span class=\"n\">{Say.Num(todo)}</span>") : null)}</a>{Shell.YouSwitch(d, "home-you")}{Shell.Gear(d)}</div>
            {(d.Ask.F.Count > 0 ? Markup.Of($"<div class=\"chips t-chips\">{Shell.Chips(d)}{Shell.FilterButton(d)}</div>") : null)}
            <div id="list">{(items.Count > 0 ? Shell.Rows(d, 0, Math.Max(Shell.First, d.Rows)) : way != null ? Markup.Of($"<p class=\"t-none\">{way}</p>") : null)}</div>
            """);
    }
}
