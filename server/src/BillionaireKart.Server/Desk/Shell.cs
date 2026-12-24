namespace BillionaireKart.Server.Desk;

/// <summary>The three parts of the admin: the places on the left, the list in the middle, and on the right the one thing that is picked, or the figures of the whole list.
/// All of it is drawn here from the address; page.js only swaps the parts that changed.</summary>
public static class Shell
{
    public static readonly Place[] Main = [Place.Today, Place.Explore, Place.People, Place.Racing, Place.Growth, Place.Problems];
    public static string NameOf(Place p) => p == Place.Todo ? "To do" : p.ToString();
    static string TitleOf(DeskList l, Screen d) => l.Title?.Invoke(l.SpanOf(d.Ask.In)) ?? l.Name;
    internal const int First = 60;   // rows at once; the others come as they are scrolled to

    /// <summary>Another list, with what was narrowed here as far as it means something there.</summary>
    static Ask Along(Screen d, Place place, string? list = null)
    {
        var l = Lists.Of(place, list); var a = d.Ask.Go(place, list, d.Ask.F.Where(f => Dims.Fits(l.Kind, f.Key) && !l.Deaf.Contains(f.Key)));
        // the order that was chosen holds for the lists beside it that have it as well
        if (l.Place == d.List.Place && l.Groups == d.List.Groups && d.Ask.Sort is { } sort && Orders.For(l).Any(o => o.Key == sort)) a = a with { Sort = sort };
        if (place is Place.Today or Place.Todo or Place.Settings) return a with { In = null };
        // where a day is the period, the one that is chosen becomes that
        if (!l.Cohort && !l.Timeless) foreach (var key in (string[])["day", "week"]) if (a[key] is { } on && Dims.DayOf(on) is { } day && Span.Of(a.In).Cut(day, key == "week" ? day.AddDays(6) : day) is var span && span.From <= span.To) a = a.With(key, null) with { In = span.Key };
        return a;
    }

    // ---- the left side ----
    public static Markup Side(Screen d)
    {
        var ask = d.Ask; var here = d.Book.People.Where(p => p.Here && (ask.You || !p.You)).OrderByDescending(p => p.Last).ToList(); int todo = d.Book.AlikeKnown ? d.CountOf(ask.Go(Place.Todo)) : 0;
        Markup Item(Place p, string cls = "") => Markup.Of($"<a class=\"place {cls}\" href=\"{Along(d, p)}\" data-k=\"pl-{p}\"{(ask.Place == p ? Markup.Raw(" aria-current=\"page\"") : null)}>{Draw.Icon(Draw.IconOf(p))}<span>{NameOf(p)}</span>{(p == Place.Todo && todo > 0 ? Markup.Of($"<span class=\"soft n\">{Say.Num(todo)}</span>") : null)}</a>");
        Markup Ready(Place p) => ask.Place != p || Lists.In(p).Count < 2 || Lists.In(p).All(l => l.Middle != null) ? Markup.Empty : Markup.Of($"<div class=\"readies\">{Lists.In(p).Where(l => l.Middle == null).Select(l => Markup.Of($"<a class=\"ready\" href=\"{Along(d, p, l.Key)}\" data-k=\"li-{l.Key}\"{(d.List == l && ask.Beside == null ? Markup.Raw(" aria-current=\"true\"") : null)}>{TitleOf(l, d)}<span class=\"n\">{Say.Num(d.CountOf(Along(d, p, l.Key)))}</span></a>"))}</div>");
        return Markup.Of($"""
            <button type="button" class="find-btn" data-find data-k="find" aria-label="Search everything" title="Search everything">{Draw.Icon("search")}<span>Search</span><kbd></kbd></button>
            <div class="places">{Main.Select(p => Item(p) + Ready(p))}</div>
            <div class="side-foot"><div class="now-box">{(here.Count == 0 ? Markup.Raw("<p class=\"now-head\">Nobody is here now</p>") : Markup.Of($"<p class=\"now-head\">Here now</p>{here.Take(6).Select(p => Markup.Of($"<a class=\"now-row\" href=\"{d.To(p)}\">{Draw.Face(p, 24, flag: false)}<span class=\"nm\">{Draw.Name(p)}</span></a>"))}{(here.Count > 6 ? Markup.Of($"<a class=\"now-row m\" href=\"{ask.Go(Place.People, "here")}\">{Say.Num(here.Count - 6)} more</a>") : null)}"))}</div>
            {Item(Place.Todo, "low")}<div class="side-end">{YouSwitch(d)}{Gear(d)}</div></div>
            """);
    }
    internal static Markup YouSwitch(Screen d, string key = "you") => Markup.Of($"<a class=\"withyou\" href=\"{d.Ask with { You = !d.Ask.You }}\" data-k=\"{key}\" data-stay>{Markup.Raw(d.Ask.You ? "<span>With you ·</span> <b>Leave out</b>" : "<span>Without you ·</span> <b>Include</b>")}</a>");
    internal static Markup Gear(Screen d) => Markup.Of($"<a class=\"ib\" href=\"{d.Ask.Go(Place.Settings)}\" aria-label=\"Settings\" title=\"Settings\"{(d.Ask.Place == Place.Settings ? Markup.Raw(" aria-current=\"page\"") : null)}>{Draw.Icon("settings")}</a>");

    // ---- the middle ----
    public static Markup FindButton() => Markup.Of($"<button type=\"button\" class=\"ib only-phone\" data-find aria-label=\"Search everything\">{Draw.Icon("search")}</button>");
    /// <summary>What the list is narrowed to. Press one to change it, or its cross to drop it.</summary>
    public static Markup Chips(Screen d) => Markup.Join(d.Ask.F.Select(f =>
    {
        var dim = Dims.All[f.Key]; var (not, any) = Dims.Want(dim, f.Value); var word = Dims.WantWord(d.Book, dim, f.Value);
        return Markup.Of($"<span class=\"tok\"><button type=\"button\" data-menu=\"part:values:{f.Key}\" data-k=\"t-{f.Key}\" aria-haspopup=\"menu\">{(not ? null : Markup.Join(any.Take(3).Select(v => Glyphs.Of(d.Book, f.Key, v))))}{word}</button><a href=\"{d.Ask.With(f.Key, null)}\" aria-label=\"Remove {word}\" data-k=\"x-{f.Key}\">{Draw.Icon("close")}</a></span>");
    }));
    public static Markup FilterButton(Screen d) => Markup.Of($"<button type=\"button\" class=\"quiet filter-btn\" data-menu=\"#m-filter\" data-k=\"filter\" aria-haspopup=\"menu\">{Draw.Icon("filter")}Filter</button><template id=\"m-filter\">{FilterMenu(d)}</template>");
    static readonly string[] FilterGroups = ["Who", "Device", "Race", "Problem", "When"];
    static Markup FilterMenu(Screen d) => Markup.Join(FilterGroups.Select(g =>
    {
        var own = Dims.List.Where(x => x.Group == g && Dims.Fits(d.List.Kind, x.Key) && !d.List.Deaf.Contains(x.Key) && x.Key is not ("who" or "by" or "day" or "week")).ToList();
        return own.Count == 0 ? Markup.Empty : Markup.Of($"<h3>{g}</h3>{own.Select(x => Markup.Of($"<button type=\"button\" role=\"menuitem\" data-menu=\"part:values:{x.Key}\">{x.Name}{Draw.Icon("next")}</button>"))}");
    }));
    public static Markup SpanButton(Screen d, bool counts = true)
    {
        var span = d.View.Span; var l = d.List; var name = span.Name(d.Book.Begins);
        // a list that is one period, such as "Played today", becomes everyone in another one
        Ask To(string key) => l.Fixed == null ? d.Ask with { In = key == (l.Default ?? "all") ? null : key, Id = null } : key == l.Fixed ? d.Ask with { In = null, Id = null } : d.Ask.Go(l.Place, "all", d.Ask.F) with { In = key, Sort = d.Ask.Sort };
        // a period that is longer than the record says the same as "Everything"
        var ready = Span.Ready.Where(r => r.Key == span.Key || r.Key == l.Fixed || Span.Of(r.Key) is var s && (s.IsAll || (s.IsOneDay ? s.To >= d.Book.Begins : s.From > d.Book.Begins)));
        return Markup.Of($"<button type=\"button\" class=\"quiet span {(span.IsAll ? "" : "set")}\" data-menu=\"#m-span\" data-k=\"span\" aria-haspopup=\"menu\" aria-label=\"Period: {name}\">{name}{Draw.Icon("down")}</button><template id=\"m-span\">{ready.Select(r => Markup.Of($"<a href=\"{To(r.Key)}\" role=\"menuitemradio\" aria-checked=\"{(span.Key == r.Key ? "true" : "false")}\">{(span.Key == r.Key ? Markup.Of($"<b>{r.Name}</b>") : Markup.Of($"{r.Name}"))}{(counts ? Markup.Of($"<span class=\"n\">{Say.Num(d.CountOf(To(r.Key)))}</span>") : null)}</a>"))}{Dates(d, span)}</template>");
    }
    /// <summary>Any days at all, from the calendar that every browser has.</summary>
    static Markup Dates(Screen d, Span span) => Markup.Of($"<hr><form class=\"days\" data-days=\"{d.Ask with { In = null, Id = null }}\"><label>From <input type=\"date\" name=\"from\" min=\"{Dims.Day(d.Book.Begins)}\" max=\"{Dims.Day(DeskClock.Today)}\" value=\"{(span.From is { } f ? Dims.Day(f) : "")}\" required></label><label>To <input type=\"date\" name=\"to\" min=\"{Dims.Day(d.Book.Begins)}\" max=\"{Dims.Day(DeskClock.Today)}\" value=\"{(span.To is { } t ? Dims.Day(t) : Dims.Day(DeskClock.Today))}\" required></label><button class=\"btn\">Show these days</button></form>");

    /// <summary>The values of one filter to choose from, with how many there are of each in the open list.</summary>
    public static Markup Values(Screen d, string key)
    {
        if (!Dims.All.TryGetValue(key, out var dim)) return Markup.Empty;
        var v = d.View; var measure = d.List.Place != Place.Explore ? d.List.Measure ?? d.List.Figures?.Figures[0] ?? "people" : d.Ask.M is { } own && Measures.All.ContainsKey(own) ? own : d.List.Measure ?? "people"; if (measure == "people" && PeoplePlace.Lookers(v)) measure = "found"; var c = (d.List.Counted?.Invoke(v) ?? v.Scope).Count(measure, key, alone: true);
        var (not, any) = Dims.Want(dim, d.Ask[key] ?? ""); var items = c.Items.Where(i => i.F.N > 0 || any.Contains(i.Key)).ToList(); foreach (var gone in any.Where(a => items.All(i => i.Key != a))) items.Insert(0, new(gone, dim.Label(d.Book, gone), new(0, 0), []));
        Ask Toggle(string x) => d.Ask.With(key, any.Contains(x) ? any.Length == 1 ? null : Dims.Join(dim, any.Where(a => a != x), not) : Dims.Join(dim, [.. any, x], not));
        return Markup.Of($"""
            <div class="pop-h"><button type="button" class="ib" data-menu="#m-filter" aria-label="All filters">{Draw.Icon("back")}</button><b>{dim.Name}</b>{(any.Length > 0 ? Markup.Of($"<a class=\"quiet\" role=\"menuitem\" href=\"{d.Ask.With(key, Dims.Join(dim, any, !not))}\" data-keep=\"part:values:{key}\">{(not ? "Only these" : "Not these")}</a>") : null)}</div>
            {(items.Count > 12 ? Markup.Raw("<input class=\"pop-q\" type=\"search\" placeholder=\"Find\" aria-label=\"Find a value\" data-pop-q autocomplete=\"off\">") : null)}
            <div class="pop-v">{items.Take(300).Select(i => Markup.Of($"<a role=\"menuitemcheckbox\" class=\"fval\" aria-checked=\"{(any.Contains(i.Key) ? "true" : "false")}\" href=\"{Toggle(i.Key)}\" data-keep=\"part:values:{key}\"><i class=\"box\">{Draw.Icon("check")}</i>{Glyphs.Of(d.Book, key, i.Key)}<span>{i.Label}</span><span class=\"n\">{Say.Num(i.F.N)}</span></a>"))}{(items.Count == 0 ? Markup.Raw("<p class=\"m\" style=\"padding:8px 10px\">Nothing to choose from.</p>") : null)}</div>
            """);
    }

    /// <summary>The top of the middle on a phone, where there is no side bar: a title and the search.</summary>
    public static Markup PhoneTop(string title, Markup? extra = null, string cls = "") => Markup.Of($"<div class=\"mid-top {cls}\"><div class=\"mid-head\"><h1>{title}</h1>{extra}{FindButton()}</div></div>");

    public static Markup Mid(Screen d, int rows)
    {
        var l = d.List; var v = d.View; if (d.Ask.Beside != null) return Compare.Middle(v);
        if (l.Middle != null) return l.Middle(v);
        var ask = d.Ask; var lists = Lists.In(ask.Place); var title = TitleOf(l, d); bool several = lists.Count > 1, can = Dims.List.Any(x => Dims.Fits(l.Kind, x.Key));
        // where the side bar has no room for them, all lists stand at the top, in plain view (desk.css decides)
        var tabs = several ? Markup.Of($"<nav class=\"lists\" aria-label=\"{NameOf(ask.Place)}\">{lists.Select(x => Markup.Of($"<a href=\"{Along(d, ask.Place, x.Key)}\" data-k=\"ls-{x.Key}\"{(x == l ? Markup.Raw(" aria-current=\"page\"") : null)}>{TitleOf(x, d)}<span class=\"n\">{Say.Num(d.CountOf(Along(d, ask.Place, x.Key)))}</span></a>"))}</nav>") : null;
        var pairs = Compare.Pairs(d) is { IsEmpty: false } p ? Markup.Of($"<button type=\"button\" class=\"quiet beside-btn\" data-menu=\"#m-pairs\" data-k=\"pairs\" aria-haspopup=\"menu\" aria-label=\"Side by side\">{Draw.Icon("beside")}<span>Side by side</span></button><template id=\"m-pairs\">{p}</template>") : null;
        var figures = l.Board != null || l.Figures != null ? Markup.Of($"<a class=\"quiet figs only-phone\" href=\"{ask with { Id = "figures" }}\" data-k=\"figs\">{Draw.Icon("explore")}<span>Figures</span></a>") : null;
        var chips = l.Timeless && !can ? null : Markup.Of($"<div class=\"chips\">{Chips(d)}{(can ? FilterButton(d) : null)}{Orders.Button(d)}{(l.Timeless || l.Fixed != null && !can ? null : SpanButton(d))}</div>");
        return Markup.Of($"""
            <div class="mid-top"><div class="mid-head"><h1>{(several ? Markup.Of($"<span class=\"not-narrow\">{title}</span><span class=\"only-narrow\">{NameOf(ask.Place)}</span>") : Markup.Of($"{title}"))}</h1>{pairs}{figures}{FindButton()}</div>{tabs}
            {(l.Hint.Length == 0 ? null : Markup.Of($"<form class=\"narrow\" role=\"search\">{Draw.Icon("search")}<input type=\"search\" id=\"q\" name=\"q\" data-k=\"q\" value=\"{ask.Q}\" placeholder=\"{l.Hint}\" aria-label=\"Narrow this list\" autocomplete=\"off\" spellcheck=\"false\" enterkeyhint=\"search\"></form>"))}
            <div class="offers" id="offers">{Offers(d)}</div>{chips}</div>{Listed(d, rows)}
            """);
    }

    /// <summary>The sentence and the rows, from the same things.</summary>
    static Markup Listed(Screen d, int rows)
    {
        var l = d.List; var g = d.View.Gather(); var say = g.Say.IsEmpty ? null : Markup.Of($"<div class=\"strip\"><p class=\"say\">{g.Say}</p></div>"); var above = l.Above?.Invoke(d.View);
        if (g.Items.Count == 0)
        {
            bool narrowed = d.Ask.Q.Length > 0 || d.Ask.F.Count > 0 || d.Ask.In != null && !l.Timeless && l.Fixed == null;
            return Markup.Of($"{say}{above}<div id=\"list\"><div class=\"none-here\">{(l.Calm && !narrowed ? Draw.Icon("check", "tick") : null)}{(g.Say.IsEmpty ? Markup.Of($"<h2>{(narrowed ? l.None?.Invoke(d.View) ?? Markup.Of($"{l.NoneAtAll}") : Markup.Of($"{l.Empty}"))}</h2>") : null)}{(narrowed ? Markup.Of($"<p><a class=\"lk\" href=\"{d.Ask with { Q = "", F = [], In = null, Id = null }}\">Show the whole list</a></p>") : null)}</div></div>");
        }
        return Markup.Of($"{say}{above}<div id=\"list\">{Rows(d, 0, Math.Max(First, rows))}</div>");
    }
    /// <summary>Some rows of the open list, under their headings.</summary>
    public static Markup Rows(Screen d, int from, int count = First)
    {
        var items = d.View.Gather().Items; var picked = Picked(d); if (picked != null && items.All(i => i.Id != picked)) picked = d.List.RowOf?.Invoke(d.View, picked).FirstOrDefault(x => items.Any(i => i.Id == x)) ?? (picked.IndexOfAny(['@', '+']) is > 0 and var part ? picked[..part] : picked); var s = new List<Markup>(); if (picked != null && from == 0) { int at = items.TakeWhile(i => i.Id != picked).Count(); if (at < items.Count) count = Math.Max(count, at + 10); }
        for (int i = from; i < Math.Min(items.Count, from + count); i++)
        {
            var it = items[i]; if (it.Head != null && (i == 0 || items[i - 1].Head != it.Head)) s.Add(Markup.Of($"<h2 class=\"gh\">{it.Head}</h2>"));
            s.Add(it.Plain || it.Own ? it.Inner() : Row(it, it.Href ?? d.Ask with { Id = it.Id, At = null }, it.Id == picked));
        }
        if (from + count < items.Count) s.Add(Markup.Of($"<div class=\"more-rows\" data-rows=\"{from + count}\"></div>")); else s.Add(Markup.Raw("<div style=\"height:24px\"></div>"));
        return Markup.Join(s);
    }
    public static Markup Row(Item it, Ask href, bool current) => Markup.Of($"<a class=\"row {it.Cls}\" id=\"r-{it.Id}\" data-id=\"{it.Id}\" data-k=\"r-{it.Id}\" href=\"{href}\"{(current ? Markup.Raw(" aria-current=\"true\"") : null)}>{it.Inner()}</a>");

    /// <summary>Values that fit what is being typed: "viet" offers Vietnam.</summary>
    static Markup Offers(Screen d)
    {
        var q = d.Ask.Q.Trim(); if (q.Length < 2 || d.List.Groups || d.List.Figures is not { } kind) return Markup.Empty;
        var scope = d.View.Wide; var out1 = new List<(string Key, Slot Slot)>();
        foreach (var dim in Dims.List.Where(x => x.Key is "where" or "city" or "came" or "model" or "system" or "app" or "track" or "racer" or "skill" or "language" or "kind" && Dims.Fits(d.List.Kind, x.Key) && d.Ask[x.Key] == null))
            foreach (var i in scope.Count(kind.Figures[0], dim.Key).Items) if (i.F.N > 0 && i.Label.Split(' ', ',', '’').Append(i.Label).Any(w => w.StartsWith(q, StringComparison.OrdinalIgnoreCase))) out1.Add((dim.Key, i));
        return Markup.Join(out1.OrderByDescending(x => x.Slot.F.N).Take(4).Select(x => Markup.Of($"<a href=\"{d.Ask.With(x.Key, x.Slot.Key) with { Q = "" }}\" data-k=\"o-{x.Key}-{x.Slot.Key}\">{Glyphs.Of(d.Book, x.Key, x.Slot.Key)}{x.Slot.Label}<span class=\"n\">{Say.Num(x.Slot.F.N)}</span></a>")));
    }

    // ---- the right side ----
    /// <summary>What is open on the right. In some lists the first thing opens by itself; a phone shows it only once it is chosen.</summary>
    public static string? Picked(Screen d) => d.Ask.Id == "figures" ? null : d.Ask.Id ?? (d.List.OpensFirst && d.List.Middle == null ? d.View.Gather().Items.FirstOrDefault(i => !i.Plain)?.Id : null);

    public static (string Title, Markup Body) Sheet(Screen d)
    {
        var l = d.List; var v = d.View; var place = NameOf(d.Ask.Place); var name = TitleOf(l, d); var here = l.Window != null ? $"{l.Window(v)}, {place}" : name == place ? place : $"{name}, {place}";
        if (d.Ask.Beside != null) return ("Side by side", Markup.Empty);
        var id = Picked(d); var home = d.Ask with { Id = null }; var back = home with { ListKey = d.Ask.Place is Place.Today or Place.Explore ? null : home.ListKey };
        // where the middle is no list, what is picked stands inside the board
        if (id == null || l is { Middle: not null, Board: not null, Sheet: null })
        {
            var board = l.Board != null ? l.Board(v) : l.Figures is { } kind ? Board.Of(v, kind) : Markup.Empty;
            return (here, board.IsEmpty ? board : Markup.Of($"<div class=\"sheet-top\"><a class=\"bk\" href=\"{back}\" data-back>{Draw.Icon("back")}Back</a></div>{OnlyPhone(v, name)}{board}"));
        }
        var page = l.Sheet?.Invoke(v, id) ?? Page.Gone();
        var x = d.Ask.Id == null || l.OpensFirst && d.Ask.Place is Place.Todo or Place.Settings ? null : Markup.Of($"<div class=\"sheet-x\"><a class=\"ib\" href=\"{back}\" data-k=\"close\" data-close aria-label=\"Close\" title=\"Close (Esc)\">{Draw.Icon("close")}</a></div>");
        return (d.Ask.Id != null ? $"{page.Title} · {here}" : here, Markup.Of($"<div class=\"sheet-top\"><a class=\"bk\" href=\"{back}\" data-back>{Draw.Icon("back")}{name}</a></div>{x}<article class=\"page\" data-title=\"{page.Title}\">{page.Body}</article>"));
    }
    /// <summary>What the figures are of, on a phone, where the list with its filters is not beside them: "Everyone, in the United States since Dec 15".</summary>
    static Markup OnlyPhone(View v, string name)
    {
        var did = v.List.Kind is Kind.People or Kind.Days ? PeoplePlace.DidOf(v) : null; bool fresh = v.List.Key == "all" && v.List.Kind == Kind.People && PeoplePlace.Began(v); if (fresh) name += " new" + v.Span.Tail(v.Book.Begins); var of = v.Phrase([.. did != null ? ["far"] : Array.Empty<string>(), .. fresh || v.NewTwice ? ["began"] : Array.Empty<string>()]);
        // a day has its heading already
        if (v.List.Kind == Kind.Days) return of.IsEmpty && did == null && v.Besides.Length == 0 ? Markup.Empty : Markup.Of($"<p class=\"only-phone fig-of\"><b>Everyone</b>{of}{v.Besides}{(did != null ? " who " + did : "")}</p>");
        // "Played today" and "New this week" say their period, "New" does not
        bool named = v.List.Fixed != null || v.List.Title != null && !v.Span.IsAll && Span.IsOne(v.Span.Key);
        var when = named || fresh ? v.Besides : v.Who(2) is { Length: > 0 } ? $", for people new{v.Span.Tail(v.Book.Begins)}{(v.Besides[0] == ',' ? "" : ",")}{v.Besides}" : v.When;
        return v.List.Middle != null ? Markup.Empty : Markup.Of($"<p class=\"only-phone fig-of\"><b>{name}</b>{(did != null ? " who " + did : "")}{(of.IsEmpty && (when.Length == 0 || when[0] == ',') ? "" : ",")}{of}{when}</p>");
    }
    /// <summary>On a phone one part is shown at a time. This one.</summary>
    public static string Part(Screen d) => d.Ask.Beside == null && (d.Ask.Id != null || d.Ask.Place == Place.Explore && d.Ask.ListKey != null) ? "sheet" : "mid";
}
