using System.Globalization;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Settings;

namespace BillionaireKart.Server.Desk;

/// <summary>What the things in a list are. It decides which filters make sense there and which figures stand beside it.</summary>
public enum Kind { People, Races, Online, Problems, Shares, Devices, Settings, Todo, Days, Free }

/// <summary>One thing in the middle: what the address calls it, the heading it stands under, and how it is drawn. It is drawn only when it is shown.</summary>
/// <param name="Cls">For the row's shape: "", "wide-face" (a track's picture), "small-face" (a glyph), or "none-face".</param>
/// <param name="Href">Where a press leads, where that is not its own page.</param>
public sealed record Item(string Id, string? Head, Func<Markup> Inner, string Cls = "", Ask? Href = null)
{
    /// <summary>What the row is of, by which the list can be put in another order (Orders.cs).</summary>
    public object? Of { get; init; }
    /// <summary>Something else than a row that can be picked: drawn as it is.</summary>
    public bool Plain { get; init; }
    /// <summary>It can be picked, and draws its whole row by itself, as it has buttons in it (a "need", see desk.js).</summary>
    public bool Own { get; init; }
}
/// <summary>A list as it stands now: its sentence, its things, and the number the side bar shows for it.</summary>
public sealed record Gathered(Markup Say, IReadOnlyList<Item> Items, int Count);
/// <summary>What the right side shows of one thing. The title is for the window and for "Recent" in the search.</summary>
public sealed record Page(string Title, Markup Body)
{
    public static Page Gone(string text = "This is not here any more.") => new("Gone", Markup.Of($"<div class=\"gone\"><h1>{text}</h1></div>"));
}

/// <summary>A ready-made list of a place: the entry in the side bar, what is in it, and what stands beside it.</summary>
public sealed record DeskList(Place Place, string Key, string Name, Kind Kind)
{
    /// <summary>Its name when the period changes what it is: "New today".</summary>
    public Func<Span, string>? Title { get; init; }
    /// <summary>Always this period, as "Played today" is.</summary>
    public string? Fixed { get; init; }
    /// <summary>This period unless another is chosen.</summary>
    public string? Default { get; init; }
    /// <summary>A period means nothing here.</summary>
    public bool Timeless { get; init; }
    /// <summary>Which visits, races, and reports belong to it, for its figures. Its things are counted from the same ones. A visit is asked as well as each of its races.</summary>
    public Func<View, Func<Fact, bool>?>? Only { get; init; }
    /// <summary>Which of them fit the words that are typed, so that the figures are of the things in the list.</summary>
    public Func<View, Func<Fact, bool>>? Typed { get; init; }
    /// <summary>The filters that hold the same things where all of them are, for a figure that is opened in Explore. Null where no filter does.</summary>
    public Func<View, Measure, IReadOnlyList<KeyValuePair<string, string>>?>? Same { get; init; }
    /// <summary>The period says who belongs in it, and not on which days their visits were. So a day that is pressed is a filter there, and leaves the period.</summary>
    public bool Cohort { get; init; }
    public Func<View, Gathered> Gather { get; init; } = _ => new(Markup.Empty, [], 0);
    /// <summary>The right side for one thing of it.</summary>
    public Func<View, string, Page?>? Sheet { get; init; }
    /// <summary>The rows that an open thing can stand in, where it has none of its own: one person's start in a race online is in the row of that race.</summary>
    public Func<View, string, IEnumerable<string>>? RowOf { get; init; }
    /// <summary>The right side while nothing is picked. Null: the figures of its kind, or else its first thing.</summary>
    public Func<View, Markup>? Board { get; init; }
    /// <summary>The whole middle, where that is not a list.</summary>
    public Func<View, Markup>? Middle { get; init; }
    /// <summary>Where to be instead, when what the address names has just been dealt with and is not in this list any more. Null: stay.</summary>
    public Func<View, string, Ask?>? Instead { get; init; }
    /// <summary>What the field above the list looks for: "Name, city, country, or device". Empty: there is no such field.</summary>
    public string Hint { get; init; } = "Narrow this list";
    public string Empty { get; init; } = "Nothing here.";
    /// <summary>Said in its place while the list is narrowed, where that would not be true then.</summary>
    public string? NoneLike { get; init; }
    /// <summary>The same with what it is narrowed to, where a list can say that: "No online races on Dec 1."</summary>
    public Func<View, Markup>? None { get; init; }
    /// <summary>"No problems" with the filters, the words that are typed, and the period.</summary>
    public static Func<View, Markup> No(string what) => v => Markup.Of($"{what}{v.Phrase()}{(v.List.Groups && v.Q.Length > 0 ? $" matching “{v.Q}”" : "")}{v.Within}.");
    /// <summary>That it is empty is good news, and gets a tick.</summary>
    public bool Calm { get; init; }
    /// <summary>Stands above the things and below the sentence: a picture, or a button to make something new.</summary>
    public Func<View, Markup>? Above { get; init; }
    /// <summary>What its rows say already, so that no card beside it says it again.</summary>
    public IReadOnlyList<string> Says { get; init; } = [];
    /// <summary>Filters that others of its kind have and that mean nothing in it.</summary>
    public IReadOnlyList<string> Deaf { get; init; } = [];
    /// <summary>Its things are groups (tracks, links, websites), not single people or races.</summary>
    public bool Groups { get; init; }
    /// <summary>What its sentence counts, where its kind does not say it.</summary>
    public Noun? Counts { get; init; }
    public Noun Noun => Counts ?? Kind switch { Kind.Races or Kind.Online => Noun.Races, Kind.Problems => Noun.Problems, Kind.Devices => Noun.Devices, _ => Noun.People };
    public BoardKind? Figures => Kind switch { Kind.People => BoardKind.People, Kind.Races => BoardKind.Races, Kind.Online => BoardKind.Online, Kind.Problems => BoardKind.Problems, Kind.Devices => BoardKind.Devices, _ => null };
    /// <summary>What the window is called, where the list's own name does not say what is open.</summary>
    public Func<View, string>? Window { get; init; }
    /// <summary>What the values of a filter are counted by, where that is not the first figure of its kind.</summary>
    public string? Measure { get; init; }
    /// <summary>What those are counted from, where its things are not only what its figures are of.</summary>
    public Func<View, Scope>? Counted { get; init; }
    /// <summary>Its first thing is open by itself.</summary>
    public bool OpensFirst => Board == null && Figures == null;
    public string NoneAtAll => NoneLike ?? Kind switch { Kind.People or Kind.Days => "Nobody like that.", Kind.Races or Kind.Online => "No race like that.", Kind.Problems => "No problem like that.", Kind.Devices => "No device like that.", _ => "Nothing like that." };
    public Span SpanOf(string? asked) => Timeless ? Span.All : Span.Of(Fixed ?? asked ?? Default);
}

/// <summary>How much room each part has, in pixels, as the browser measured it: a picture fits the part it is in, not the window.</summary>
public readonly record struct Room(int Mid, int Sheet)
{
    public static readonly Room Usual = new(416, 652);
    /// <summary>From the cookie that desk.js keeps: "416x652".</summary>
    public static Room Read(HttpRequest req) => req.Cookies["bk_room"]?.Split('x') is [var a, var b] && int.TryParse(a, NumberStyles.None, CultureInfo.InvariantCulture, out int mid) && int.TryParse(b, NumberStyles.None, CultureInfo.InvariantCulture, out int sheet) ? new(Math.Clamp(mid, 240, 1200), Math.Clamp(sheet, 280, 1160)) : Usual;
}

/// <summary>Everything one page of the admin is drawn from: what is on record, what the address asks for, and how much room there is.</summary>
public sealed class Screen(DeskBook book, Ask ask, Room room, KartSettings settings, IServiceProvider services)
{
    public DeskBook Book => book;
    public Ask Ask => ask;
    public Room Room => room;
    public KartSettings Settings => settings;
    public IServiceProvider Services => services;
    public T Get<T>() where T : notnull => services.GetRequiredService<T>();
    public DeskList List { get; } = Lists.Of(ask.Place, ask.ListKey);
    readonly Dictionary<Type, object> _ready = [];
    /// <summary>What a preparation (Preparations.cs) got from the database for this page, by its type.</summary>
    public void Put<T>(T ready) where T : notnull => _ready[typeof(T)] = ready;
    public T? Ready<T>() where T : class => _ready.GetValueOrDefault(typeof(T)) as T;
    /// <summary>What the last press of a button did.</summary>
    public Done? Said { get; set; }
    /// <summary>What every form needs to be taken as one of ours.</summary>
    public (string Name, string Value) Token { get; init; } = ("", "");
    /// <summary>Which side of a card is open, by the card, from the cookie that desk.js keeps: "people-where:city/people-far:days".</summary>
    public IReadOnlyDictionary<string, string> Tabs { get; init; } = new Dictionary<string, string>();
    /// <summary>How many rows of the list were there already, when it is drawn again.</summary>
    public int Rows { get; init; }
    View? _view;
    /// <summary>The open list, narrowed as the address says.</summary>
    public View View => _view ??= new(this, List, List.SpanOf(ask.In), ask.F, ask.Q, ask.You);
    /// <summary>Another list with nothing narrowed.</summary>
    public View Bare(DeskList l, string? span = null) => new(this, l, l.SpanOf(span ?? ask.In), [], "", ask.You);
    public View Side(DeskList l, IReadOnlyList<KeyValuePair<string, string>> f) => new(this, l, l.SpanOf(ask.In), f, "", ask.You);

    /// <summary>How many things a list has that a link leads to: with the filters, the period, and the words that the link takes along. It is kept with the book, as the side bar needs it on every page.</summary>
    public int CountOf(Ask to)
    {
        var l = Lists.Of(to.Place, to.ListKey); var v = new View(this, l, l.SpanOf(to.In), to.F, to.Q, to.You); if (l == List && v.Span == View.Span && to.F.SequenceEqual(ask.F) && to.Q == ask.Q && to.You == ask.You) return View.Gather().Count;
        int Count() => l.Gather(v).Count; return to.Q.Length > 0 ? Count() : book.Keep($"n:{l.Place}/{l.Key}:{Pictures.KeyOf(v)}", Count);
    }

    // ---- links ----
    /// <summary>To a person. Somebody who was not here in the chosen period, or only saw the website, opens in the list that has them.</summary>
    public Ask To(Person p)
    {
        var played = p.FirstPlayed != null; var span = Span.Of(ask.In); bool here = span.IsAll || p.Visits.Any(v => v.Opened == played && v.On(span));
        return ask.Go(Place.People, "all", played ? null : [new("far", Dims.FoundIt)], p.Key) with { In = here ? ask.In : null, You = ask.You || p.You };
    }
    public Ask To(RaceRun r) => ask.Go(Place.Racing, "all", id: "r" + r.Id) with { In = Span.Of(ask.In).Has(r.Day) ? ask.In : null, You = ask.You || r.P is { You: true } };
    public Ask To(Meet m) => ask.Go(Place.Racing, "online", id: m.Key) with { In = Span.Of(ask.In).Has(m.Day) ? ask.In : null };
    public Ask To(Trouble p) => ask.Go(Place.Problems, p.Open ? "current" : "fixed", id: "p" + p.Id) with { In = Span.Of(ask.In).Has(DeskClock.Day(p.Last)) ? ask.In : null };
    public Ask To(Release r) => ask.Go(Place.Problems, "releases", id: r.Key);
    public Ask ToTrack(string id) => ask.Go(Place.Racing, "tracks", id: id);
    public Ask ToDevice(string model) => ask.Go(Place.Problems, "devices", id: model);
}

/// <summary>One list, narrowed: what its sentence, its things, and all its figures are counted from.</summary>
public sealed class View(Screen screen, DeskList list, Span span, IReadOnlyList<KeyValuePair<string, string>> f, string q, bool you)
{
    public Screen Screen => screen;
    public DeskBook Book => screen.Book;
    public Ask Ask => screen.Ask;
    public Room Room => screen.Room;
    public DeskList List => list;
    public Span Span => span;
    public IReadOnlyList<KeyValuePair<string, string>> F => f;
    public string? this[string dim] => f.FirstOrDefault(x => x.Key == dim).Value;
    public bool Bare => f.Count == 0 && q.Length == 0;
    public string Q => q;
    public bool You => you;
    Scope? _scope, _wide;
    public Scope Scope => _scope ??= q.Length > 0 && list.Typed is { } typed ? Wide with { Typed = typed(this) } : Wide;
    /// <summary>The same whatever is typed.</summary>
    public Scope Wide => _wide ??= new(Book, span, f, you, list.Only?.Invoke(this));
    /// <summary>Takes over what another view has counted already, where both are narrowed alike.</summary>
    internal View Beside(View o) { if (o.Span == span && o.You == you && list.Only == null && o.List.Only == null && o.F.SequenceEqual(f)) _wide = o.Wide; return this; }
    /// <summary>The filters with another one, or with what it and the one that is there have in common. Null when that is nothing.</summary>
    public IReadOnlyList<KeyValuePair<string, string>>? With(string dim, string value) => Dims.Both(Dims.All[dim], this[dim], value) is { } both ? [.. f.Where(x => x.Key != dim), new(dim, both)] : null;

    // ---- words for the sentence above the list ----
    static readonly string[] Whens = ["hour", "weekday", "day", "week"];
    /// <summary>What the filters say of when, besides the period: hours, a day that is part of the period and stands in its place, and what is left out.</summary>
    (string Hours, string? Day, string But)? _whens;
    (string Hours, string? Day, string But) SayWhen()
    {
        string hours = "", rest = ""; string? day = null; var today = DeskClock.Today; Span Real(Span s) => s.Cut(Book.Begins, today); var left = Real(span);
        foreach (var (key, value) in f.Where(x => Whens.Contains(x.Key)).OrderBy(x => Dims.At(x.Key)))
        {
            var said = Dims.WantPhrase(Book, Dims.All[key], value); var (not, any) = Dims.Want(value);
            if (any.Length == 0) continue; if (not) rest += ", " + said;
            else if (key is "hour" or "weekday") hours += " " + said;
            else if (any.Select(Dims.DayOf).ToList() is var days && days.Contains(null)) rest += ", " + said;
            else
            {
                var all = days.Select(x => Real(key == "week" ? new("", x, x!.Value.AddDays(6)) : new("", x, x))).ToList(); bool Holds(Span a, Span b) => a.From <= b.From && b.To <= a.To;
                if (all.Count == 1 && Holds(all[0], left) && !(day == null && span.IsAll)) continue;   // no less than the period
                if (list.Cohort || all.TrueForAll(x => Holds(left, x))) { day = " " + said; if (all.Count == 1) left = all[0]; }
                else if (all.Count == 1 && left.Cut(all[0].From!.Value, all[0].To!.Value) is { } both && both.From <= both.To) { day = both.Tail(DateOnly.MinValue); left = both; }
                else rest += ", " + said;
            }
        }
        return (hours, day, rest);
    }
    (string Hours, string? Day, string But) Said => _whens ??= SayWhen();
    /// <summary>Something besides the period says when.</summary>
    bool Timed => Said is not ("", null, "");
    /// <summary>The list is of those who were new in the period. What they did is about a day or an hour of its own where <see cref="Timed"/>.</summary>
    bool Newcomers => list.Cohort && !span.IsAll;
    /// <summary>What the filters say of when, without the period: " around noon", " on Dec 19", ", not counting Dec 19".</summary>
    public string Besides => list.Timeless ? "" : Said.Hours + Said.Day + Said.But;
    /// <summary>" since Dec 15", " in the last 7 days", or " around noon since Dec 15". A day that is part of the period is said in its place, and one that is left out after it: " in the last 7 days, not counting Dec 19".</summary>
    public string When => list.Timeless ? "" : Newcomers && Timed ? Besides : Said.Hours + (Said.Day ?? span.Tail(Book.Begins)) + Said.But;
    /// <summary>The same, and nothing where it is about everything on record.</summary>
    public string Within => span.IsAll && !Timed ? "" : When;
    /// <summary>For what never happened: " yet", or in which time it did not.</summary>
    public string Yet => Within is { Length: > 0 } s ? s : " yet";
    /// <summary>"new " before the people of such a list, where the period is all that says when, and no filter has said so.</summary>
    public string New => Newcomers && !Timed && this["back"] != "new" ? "new " : "";
    /// <summary>Such a list, narrowed to the same people once more, which nobody needs to hear.</summary>
    public bool NewTwice => Newcomers && this["began"] == span.Key;
    /// <summary>"were new in the last 7 days".</summary>
    public string Newly(int n) => $"{(n > 1 ? "were" : "was")} new{span.Tail(Book.Begins)}";
    /// <summary>What is said behind them where a day or an hour is chosen, as they were not all new then: " who came through a friend and were new in the last 7 days".</summary>
    public string Who(int n, string? way = null) => !Timed || way == null && !Newcomers ? "" : " who " + string.Join(" and ", new[] { way, Newcomers ? Newly(n) : null }.OfType<string>());
    /// <summary>" in the United States on phones": what the list is narrowed to, in a sentence that has <see cref="When"/> as well. The words that are typed count too.</summary>
    public Markup Phrase(params string[] except) => Phrase(list.Noun, except);
    /// <summary>The same behind something else than the list is of.</summary>
    public Markup Phrase(Noun noun, params string[] except)
    {
        var s = Phrases.Of(Book, noun, f.Where(x => !except.Contains(x.Key) && (list.Timeless || !Whens.Contains(x.Key))), span.IsAll || list.Timeless ? null : span.Key);
        return Markup.Of($"{(s.Length > 0 ? " " + s : "")}{(q.Length > 0 && !list.Groups ? $" matching “{q}”" : "")}");
    }
    string[]? _words;
    /// <summary>Whether every word that is typed is in what a thing says of itself. Accents and capitals do not matter.</summary>
    public bool Says(params IEnumerable<string?> texts)
    {
        _words ??= Plain.Words(q); if (_words.Length == 0) return true;
        return Plain.Fit(_words, Plain.Of(string.Join("  ", texts.Where(t => !string.IsNullOrEmpty(t))))) > 0;
    }
    Gathered? _got;
    public Gathered Gather() => _got ??= Orders.Put(this, list.Gather(this));
}
