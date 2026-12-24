using System.Text.Json;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Desk;

/// <summary>What is in no figure: tests, simulators, crawlers, build machines, and those the owner said are no players. By the reason, so that one can see that nobody real is among them.
/// An id here is a reason ("crawler"), and one of its things is "crawler@ID".</summary>
public static class NotPlayers
{
    const int AtOnce = 40;
    public static readonly DeskList List = new(Place.People, "not", "Not players", Kind.Settings /* nothing to filter by */) { Timeless = true, Groups = true, Hint = "Device, city, or country", Empty = "Nothing is left out.", Gather = Gather, Sheet = Sheet, Board = Board };

    /// <summary>A reason in the admin's words, and how such a thing is known.</summary>
    public static (string Name, string Known) Reason(string why) => why switch
    {
        Testing.You => ("Left out by you", "You said on their page that they are no player."), Testing.Claude => ("The browser in Claude", "Where the game is built and tried."), Testing.GitHub => ("GitHub’s machines", "Our apps, tried after a change."),
        _ => Testing.Reasons.TryGetValue(why, out var r) ? (r.Name, r.Known + ".") : ("Other", "Left out before reasons were kept."),
    };
    static string KeyOf(string why) => why.Length > 0 ? why : "other";
    /// <summary>What they are together: people where the owner said it, and otherwise browsers and apps.</summary>
    static string Many(string why, int n) => why == Testing.You ? Say.People(n) : Say.Many(n, why == Testing.Simulator ? "simulator" : why == Testing.GitHub ? "machine" : "browser or app", why is Testing.Simulator or Testing.GitHub ? null : "browsers and apps");
    public static Ask To(Screen d, LeftOut l) => d.Ask.Go(Place.People, List.Key, id: $"{KeyOf(l.Why)}@{l.Key}");

    static IEnumerable<LeftOut> All(View v) => v.Book.LeftOut.Where(l => v.Says([l.Name, l.Model, l.App, l.City, l.Country is { } c ? Countries.Name(c) : null, Reason(l.Why).Name]));
    static List<(string Why, List<LeftOut> All)> ByReason(View v) => [.. All(v).GroupBy(l => l.Why).Select(g => (g.Key, All: g.ToList())).OrderByDescending(g => g.Key == Testing.You).ThenByDescending(g => g.All.Count)];

    static Gathered Gather(View v)
    {
        var groups = ByReason(v); int n = groups.Sum(g => g.All.Count);
        var say = n == 0 ? Markup.Empty : Markup.Of($"<b>{Say.Num(n)} {(n == 1 ? "is" : "are")} in no figure{v.Phrase()}{(v.Q.Length > 0 ? $" matching “{v.Q}”" : "")}.</b> {Say.Cap(Say.Many(groups.Sum(g => g.All.Sum(l => l.Visits)), "visit"))}, the last one {Say.Said(groups.Max(g => g.All[0].Last))}.");
        return new(say, [.. groups.Select(g => new Item(KeyOf(g.Why), null, () => Markup.Of($"<span><span class=\"nm\">{Reason(g.Why).Name}</span><br><span class=\"sb\">{Reason(g.Why).Known}</span></span><span class=\"tm\"><b class=\"n\">{Say.Num(g.All.Count)}</b><br>{Say.Brief(g.All[0].Last)}</span>"), "none-face"))], n);
    }
    static Markup Board(View v)
    {
        var groups = ByReason(v); if (groups.Count == 0) return Markup.Empty; int top = groups.Max(g => g.All.Count);
        return Markup.Of($"<div class=\"page\"><h1 class=\"nt\">Why they are left out</h1><div class=\"br\">{groups.Select(g => Markup.Of($"<a class=\"br-r\" href=\"{v.Ask with { Id = KeyOf(g.Why) }}\"><i class=\"bar\" style=\"width:{100.0 * g.All.Count / top}%\"></i><span class=\"nm\">{Reason(g.Why).Name}</span><span class=\"pc n\">{Say.Share(g.All.Count, groups.Sum(x => x.All.Count))}</span><span class=\"q n\">{Say.Num(g.All.Count)}</span></a>"))}</div></div>");
    }

    // ---- one reason, and one of its things ----
    static Page? Sheet(View v, string id)
    {
        if (id.Contains(VisitPage.Mark, StringComparison.Ordinal)) return VisitPage.Of(v, id); var at = id.Split('@');
        if (Guid.TryParse(at[^1], out var one)) return v.Book.LeftOut.FirstOrDefault(l => l.Id == one || l.Visitor == one) is { } l ? One(v.Screen, l) : v.Book.Find(at[^1]) is { } p ? new("Counted", Markup.Of($"<div class=\"gone\"><h1>{Draw.Name(p)} counts as a player.</h1><p class=\"acts\"><a class=\"btn\" href=\"{v.Screen.To(p)}\">Open their page</a></p></div>")) : Page.Gone();
        var group = ByReason(v).FirstOrDefault(g => KeyOf(g.Why) == at[0]); if (group.All == null) return Page.Gone("Nothing is left out for this."); var (name, known) = Reason(group.Why); var all = group.All; int visits = all.Sum(l => l.Visits);
        var what = all.GroupBy(l => l.What).Select(g => (g.Key, Kind: g.First(), N: g.Count())).OrderByDescending(x => x.N).ToList();
        return new(name, Markup.Of($"""
            <div class="hd do-top"><div style="grid-column:span 2"><p class="kind">Not players</p><h1>{name}</h1></div></div>
            <p class="lead"><b>{Say.Cap(Many(group.Why, all.Count))}</b> with {Say.Many(visits, "visit")}, {(all.Count == 1 && visits == 1 ? "" : "the last one ")}{Say.Said(all[0].Last)}. <span class="m">{known}</span></p>
            <div class="secs">{(what.Count > 1 ? PersonPage.Sec("What they are", Markup.Of($"<div class=\"br flush\">{what.Take(6).Select(x => Markup.Of($"<div class=\"br-r\"><i class=\"bar\" style=\"width:{100.0 * x.N / what[0].N}%\"></i>{Glyphs.Of(v.Book, "on", x.Kind.Kind)}<span class=\"nm\">{x.Key}</span><span class=\"q n\">{Say.Num(x.N)}</span></div>"))}{(what.Count > 6 ? Markup.Of($"<p class=\"m s\" style=\"padding:6px 8px 0\">and {Say.Many(what.Count - 6, "other kind")}</p>") : null)}</div>")) : null)}
            {PersonPage.Sec("Latest", Markup.Of($"<div class=\"fkl\">{Rows(v.Screen, all, 0)}</div>"))}</div>
            """));
    }
    public static Markup More(Screen d, int from) => d.Ask.Id is { } id && ByReason(d.View).FirstOrDefault(g => KeyOf(g.Why) == id).All is { } all ? Rows(d, all, from) : Markup.Empty;
    static Markup Rows(Screen d, List<LeftOut> all, int from) => Markup.Of($"{all.Skip(from).Take(AtOnce).Select(l => Markup.Of($"<a class=\"fk\" href=\"{d.Ask with { Id = $"{KeyOf(l.Why)}@{l.Key}" }}\">{Glyphs.Of(d.Book, "on", l.Kind)}<span><span class=\"nm\">{l.Name ?? l.What}</span>{(l.Star ? Draw.Icon("star", "star") : null)} <span class=\"m\">{string.Join(", ", new[] { l.Name != null ? l.What : null, l.City ?? (l.Country is { } c ? Countries.Name(c) : null), l.Visits > 1 ? Say.Many(l.Visits, "visit") : null }.OfType<string>())}</span></span><span class=\"r m n\">{Say.When(l.Last)}</span></a>"))}{(from + AtOnce < all.Count ? Markup.Of($"<div class=\"more-rows\" data-part=\"left\" data-rows=\"{from + AtOnce}\"></div>") : null)}");

    sealed record Own(Guid Id, List<AnalyticsVisit> Visits, bool Countable);
    public static void Prepare() => Preparations.Add(async d =>
    {
        if (d.Ask is not { Place: Place.People, ListKey: "not", Id: { } id } || !Guid.TryParse(id.Split('@')[^1], out var one) || d.Book.LeftOut.FirstOrDefault(l => l.Id == one || l.Visitor == one) is not { } left) return;
        var all = await d.Get<KartDb>().AnalyticsVisits.AsNoTracking().Where(v => v.PersonId == left.Id && v.Automated).OrderByDescending(v => v.StartedAt).Take(400).ToListAsync();
        // a browser that says it is driven, a simulator, and a development build stay out whatever is said of them
        d.Put(new Own(left.Id, all, all.Any(v => { using var said = JsonDocument.Parse(v.Context); return !Testing.Surely(said.RootElement, v.UserAgent ?? ""); })));
    });

    static Page One(Screen d, LeftOut l)
    {
        var own = d.Ready<Own>(); var visits = own?.Visits ?? []; var (name, known) = Reason(l.Why); var with = new Dictionary<string, string> { ["id"] = l.Visitor.ToString() }; var title = l.Name ?? l.What; var place = string.Join(", ", new[] { l.City, l.Country is { } c ? Countries.Name(c) : null }.OfType<string>());
        var devices = visits.GroupBy(v => v.VisitorId).Select(g => g.First()).ToList();
        Markup Row(AnalyticsVisit v) => Markup.Of($"<a class=\"rr pl\" href=\"{d.Ask with { Id = $"{KeyOf(l.Why)}{VisitPage.Mark}{v.Id}" }}\"><span><span class=\"nm\">{Say.Cap(Say.WhenFull(v.StartedAt))}</span> <span class=\"m s\">{string.Join(", ", new[] { l.Devices > 1 ? $"{BookLoader.ModelOf(v.Model, v.Device, v.Platform, v.Browser == "app")}, {BookLoader.AppOf(v.Browser, v.Standalone)}" : null, v.Opened ? null : "only the website" }.OfType<string>())}</span></span><span class=\"r m s\">{(v.Opened ? Say.Cap(Say.Minutes(v.ActiveSeconds / 60.0)) : "")}</span></a>");
        return new(title, Markup.Of($"""
            <div class="hd"><span class="face" style="--f:76px"><span class="none">{Draw.Icon(l.Kind)}</span></span><div><h1>{title}{(l.Star ? Draw.Icon("star", "star") : null)}</h1><p class="un">In no figure: <a class="lk" href="{d.Ask with { Id = KeyOf(l.Why) }}">{Say.Low(name)}</a></p>{(place.Length > 0 ? Markup.Of($"<p class=\"un\">{place} {Draw.Flag(l.Country)}</p>") : null)}</div>
            <div class="do">{(own?.Countable == true ? Acts.Button(d, "count", "Count them", with) : null)}<button type="button" class="ib" data-menu="#m-left" data-k="menu" aria-label="More actions" aria-haspopup="menu" aria-expanded="false">{Draw.Icon("more")}</button><template id="m-left">{Acts.Form(d, "remove", with, Markup.Raw("<button role=\"menuitem\" class=\"bad\">Delete everything…</button>"), new($"Delete everything about {title}?", $"This deletes {Say.List([Say.Many(l.Devices, "device"), Say.Many(l.Visits, "visit")])}. It cannot be brought back.", "Delete everything"))}</template></div></div>
            <p class="lead"><b>{(l.Visits == 1 ? "One visit" : $"{Say.Num(l.Visits)} visits")}</b>{(l.Devices > 1 ? $" on {Say.Many(l.Devices, "device")}" : "")}, {(l.Visits == 1 ? "" : "the last ")}{Say.Said(l.Last)}. <span class="m">{known}</span></p>
            <div class="secs">{PersonPage.Sec(devices.Count == 1 ? "Device" : "Devices", Markup.Of($"{devices.Take(20).Select(v => Markup.Of($"<p class=\"big\"><b>{BookLoader.ModelOf(v.Model, v.Device, v.Platform, v.Browser == "app")}</b> {PersonPage.InApp(BookLoader.AppOf(v.Browser, v.Standalone))}{(v.System != null ? $", {v.System}" : "")}</p>"))}{(devices.Count > 20 ? Markup.Of($"<p class=\"m s\">and {Say.Num(devices.Count - 20)} more</p>") : null)}{(visits.Count > 0 && visits[0].UserAgent is { Length: > 0 } agent ? Markup.Of($"<p class=\"m s url\">{agent}</p>") : null)}{(visits.Count > 0 && visits[0].Provider is { } net ? Markup.Of($"<p class=\"m s\">Through {net}</p>") : null)}"))}
            {PersonPage.Sec("Visits", Markup.Of($"<div class=\"fkl\">{visits.Take(12).Select(Row)}</div>{(visits.Count > 12 ? Markup.Of($"<details class=\"in-sec\" data-k=\"f-left\"><summary>{Say.Num(l.Visits - 12)} more{Draw.Icon("down")}</summary><div class=\"fkl\">{visits.Skip(12).Select(Row)}</div>{(l.Visits > visits.Count ? Markup.Of($"<p class=\"m s\">These are the latest {Say.Num(visits.Count)}.</p>") : null)}</details>") : null)}"))}</div>
            """));
    }
}
