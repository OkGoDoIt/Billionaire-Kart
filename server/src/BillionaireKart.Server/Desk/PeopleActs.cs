using System.Text.RegularExpressions;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Rating;
using BillionaireKart.Server.Rooms;
using BillionaireKart.Server.Web;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;

namespace BillionaireKart.Server.Desk;

/// <summary>What can be done with a person. All of it is about the whole person, every device and online name of theirs, and whatever joins them later.</summary>
public static partial class PeopleActs
{
    static readonly Done Nobody = Done.No("This person is not here any more.");
    static Guid[] Visitors(Person p) => [.. p.Devices.Select(d => d.Visitor)];
    static Guid[] Ids(string? all) => [.. (all ?? "").Split(',').Select(x => Guid.TryParse(x, out var g) ? g : Guid.Empty).Where(g => g != Guid.Empty)];
    /// <summary>Who knows whom, and who may be one person, is worked out again.</summary>
    static void Fresh(Act a) => a.Get<Twins>().Forget();

    [GeneratedRegex(@"^(/admin/(?:people|today)/[a-z]+/(?:[a-z]+(?:@|%40))?)([0-9a-f-]{36})(?=[@?]|%40|$)", RegexOptions.IgnoreCase)]
    private static partial Regex OnPerson();
    /// <summary>The page that the button was on, for the id that a person has now. A page that is not somebody's stays as it is.</summary>
    static string? Moved(Act a, Guid? to) => to is Guid id && a["back"] is { } back && OnPerson().IsMatch(back) ? OnPerson().Replace(back, m => m.Groups[1].Value + id) : null;
    /// <summary>The same for whoever has this browser or app now.</summary>
    static async Task<string?> At(Act a, Guid visitor) => Moved(a, await Whole.PersonAsync(a.Db, visitor, null));
    /// <summary>Another page, with the period and "Include" of the one that the button was on.</summary>
    static string Kept(Act a, string to)
    {
        var q = a["back"] is { } back && back.IndexOf('?') is >= 0 and var at ? Microsoft.AspNetCore.WebUtilities.QueryHelpers.ParseQuery(back[at..]) : []; string?[] keep = [.. new[] { "in", "you" }.Where(q.ContainsKey).Select(k => $"{k}={Uri.EscapeDataString(q[k].ToString())}")];
        return keep.Length > 0 ? $"{to}?{string.Join('&', keep)}" : to;
    }

    /// <summary>What a press changed, for ten minutes. It holds nothing of the book, which would stay in memory as long.</summary>
    /// <param name="Say">What is said once it was taken back.</param>
    /// <param name="Of">Whose page to be on then, by a browser or app of theirs.</param>
    /// <param name="Page">The page's address before their id, if it is another one than now.</param>
    /// <param name="Touched">What was changed, and so what is changed again.</param>
    sealed record Taken(Change Change, string Say, Guid? Of, string? Page, Touched Touched);
    /// <summary>Does something to people so that it can be taken back. Whoever is banned by it is out of the room they are in.</summary>
    static async Task<(Change Change, Undo Undo)> Press(Act a, Func<Task> press, string undone, Guid? of, string? page = null, Touched touched = Touched.Everything)
    {
        var change = await Change.InTurnAsync(() => Change.OfAsync(a.Db, press)); Kick(a, change.Banned); if (touched == Touched.Everything) Fresh(a); return (change, new("take-back", new() { ["key"] = Acts.Keep(a.Http, new Taken(change, undone, of, page, touched), TimeSpan.FromMinutes(10)) }));
    }
    static void Kick(Act a, IEnumerable<Guid> players) { foreach (var p in players) a.Get<RoomManager>().Kick(p); }
    static Task<Done> TakeBack(Act a) => Change.InTurnAsync(async () =>
    {
        var kept = a.Get<IMemoryCache>(); var was = a["key"] is { } key ? kept.Get(key) : null; if (was is Done done) return done;   // pressed twice: it is taken back, and the browser shows only the second answer
        if (was is not Taken t) return Done.No("This cannot be taken back any more.");
        Kick(a, await t.Change.TakeBackAsync(a.Db)); if (t.Touched == Touched.Everything) Fresh(a); var id = t.Of is { } v ? await Whole.PersonAsync(a.Db, v, null) : null; return kept.Set(a["key"]!, new Done(t.Say, GoTo: t.Page != null ? Kept(a, t.Page + id) : Moved(a, id)) { Touched = t.Touched }, TimeSpan.FromMinutes(10));
    });

    /// <summary>Who would be banned as well, if these two were one person: a ban holds for what somebody plays under later (SamePerson.cs).</summary>
    static string? AlsoBanned(DeskBook book, Person a, Person b)
    {
        if (a.You || b.You || !a.Banned && !b.Banned) return null;
        // an online name that somebody else has used as well neither bans anybody nor is banned
        var users = book.Keep("names-by", () => book.People.SelectMany(p => p.Online.Select(o => (o.Id, Who: p))).ToLookup(x => x.Id, x => x.Who)); IEnumerable<OnlineName> Own(Person p) => p.Online.Where(o => users[o.Id].All(u => u == a || u == b));
        if (Own(a).Concat(Own(b)).Min(o => o.BannedAt) is not { } since) return null; var who = new[] { a, b }.Where(p => Own(p).Any(o => !o.Banned && o.Made > since)).Select(p => Draw.Name(p)).ToList(); return who.Count == 0 ? null : $"{Say.List(who)} will be banned as well.";
    }
    /// <summary>What "Same person" asks first. Without <paramref name="always"/>, only where it would ban somebody.</summary>
    public static Sure? SureSame(DeskBook book, Person a, Person b, string? always = null) => AlsoBanned(book, a, b) is { } ban ? new("Is this the same person?", $"{always}{(always != null ? " " : "")}{ban}", "Same person") : always != null ? new("Is this the same person?", always, "Same person", Harmless: true) : null;

    public static void Add()
    {
        PersonPage.Prepare(); VisitPage.Prepare(); NotPlayers.Prepare();
        Pieces.Add("visits", (d, from) => d.Book.Find(d.Ask.Id?.Split('@')[0]) is { } p ? PersonPage.Older(d, p, from) : Markup.Empty); Pieces.Add("sent", VisitPage.MoreSent); Pieces.Add("left", NotPlayers.More);

        Acts.Add("name", async a =>
        {
            if (a.Person() is not { } p) return Nobody; var old = p.Star ? p.Name : ""; var name = a["clear"] != null ? "" : NameBook.Clean(a["name"]); if (name == old) return Done.No(name.Length > 0 ? $"The name is {name} already." : "They have no name of yours.");
            var (_, undo) = await Press(a, () => NameBook.Set(a.Db, p.Visitor, p.Online.FirstOrDefault()?.Id, Visitors(p), name), old.Length > 0 ? $"The name is {old} again." : "Took the name away again.", p.Visitor, touched: Touched.Names);
            return new(name.Length > 0 ? $"Named {name}." : $"Removed the name {old}.", undo) { Touched = Touched.Names };
        });
        Acts.Add("home", async a =>
        {
            if (a.Person() is not { } p) return Nobody; string? city = null, country = null;
            if (a["clear"] == null)
            {
                if (a["place"] is { } place && place != "other" && place.LastIndexOf('|') is >= 0 and var at) (city, country) = (place[..at], place[(at + 1)..]); else (city, country) = (a["city"], a["country"]);
                city = string.Join(' ', (city ?? "").Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)) is { Length: > 0 } c ? c.Length > 80 ? c[..80].TrimEnd() : c : null; country = country?.ToUpperInvariant() is { Length: 2 } cc && Countries.All.Any(x => x.Code == cc) ? cc : null;
                if (city == null && country == null) return Done.No("Choose a country, or type a city.");
            }
            var (_, undo) = await Press(a, () => NameBook.SetHome(a.Db, p.Visitor, p.Online.FirstOrDefault()?.Id, Visitors(p), city, country), p.You ? "Where you live is as it was." : "Where they live is as it was.", p.Visitor, touched: Touched.Names);
            var where = city ?? (country != null ? PersonPage.InCountry(a.Book, country)[3..] : ""); var who = Draw.Name(p);
            return new(where.Length > 0 ? $"{who} {(p.You ? "live" : "lives")} in {where}." : p.You ? "Removed where you live." : $"Removed where {who} lives.", undo) { Touched = Touched.Names };
        });

        Acts.Add("ban", a => Ban(a, true)); Acts.Add("unban", a => Ban(a, false));
        Acts.Add("reset", async a =>
        {
            if (a.Person() is not { } p || await Whole.OfAsync(a.Db, p.Visitor) is not { } whole) return Nobody;
            await a.Db.Players.Where(x => whole.Own.Contains(x.Id)).ExecuteUpdateAsync(u => u.SetProperty(x => x.Mu, OpenSkill.Mu).SetProperty(x => x.Sigma, OpenSkill.Sigma).SetProperty(x => x.ResetAt, DateTimeOffset.UtcNow));
            return new($"Reset the valuation of {Draw.Name(p)}.");
        }, final: true);
        Acts.Add("remove", async a =>
        {
            Guid? id = a.Person()?.Visitor ?? Left(a)?.Visitor; var name = a.Person() is { } p ? Draw.Name(p) : Left(a) is { } l ? l.Name ?? l.What : ""; if (id == null || await a.Get<PlayerEraser>().ErasePersonAsync(id, null) is not { } gone) return Nobody;
            var list = a["back"] is { } back && OnPerson().Match(back) is { Success: true } m ? m.Groups[1].Value.TrimEnd('/') + (back.IndexOf('?') is >= 0 and var q ? back[q..] : "") : "/admin/people/all"; return new($"Deleted everything about {name}: {gone}.", GoTo: Left(a) != null ? Kept(a, "/admin/people/not") : list);
        }, final: true);

        // ---- who is one person ----
        Acts.Add("same", async a =>
        {
            if (a.Book.Find(a["a"]) is not { } x || a.Book.Find(a["b"]) is not { } y) return Done.No("One of them is not here any more."); if (x == y) return Done.No("They are one person already.");
            var (one, other) = x.You ? (x, y) : (y, x);   // with the owner it is "This is me", so that all of theirs can be let go again at once
            var (_, undo) = await Press(a, () => one.You ? a.Get<You>().MarkAsync(a.Db, other.Visitor) : SamePerson.CombineAsync(a.Db, [x.Visitor, y.Visitor]), one.You ? "This is somebody else again." : "They are two people again.", x.Visitor);
            return new(one.You ? $"{other.Name} is you as well." : $"{Draw.Name(x)} and {Draw.Name(y, false)} are one person now.", undo, await At(a, x.Visitor));
        });
        Acts.Add("apart", async a =>
        {
            if (a.Book.Find(a["a"]) is not { } x || a.Book.Find(a["b"]) is not { } y) return Done.No("One of them is not here any more."); if (x == y) return Done.No("They are one person already.");
            var (_, undo) = await Press(a, () => SamePerson.ApartAsync(a.Db, x.Visitor, y.Visitor), "It is open again whether they are one person.", null); return new($"{Draw.Name(x)} and {Draw.Name(y, false)} stay two people.", undo);
        });
        // says nothing of them: To do only stops asking
        Acts.Add("unsure", async a =>
        {
            if (a.Book.Find(a["a"]) is not { } x || a.Book.Find(a["b"]) is not { } y) return Done.No("One of them is not here any more."); if (x == y) return Done.No("They are one person already.");
            a.Db.UnsurePairs.Add(new() { A = x.Visitor, B = y.Visitor, At = DateTimeOffset.UtcNow }); await a.Db.SaveChangesAsync();
            return new("You will not be asked this again.", new("ask-again", new() { ["a"] = x.Visitor.ToString(), ["b"] = y.Visitor.ToString() })) { Touched = Touched.Questions };
        });
        Acts.Add("ask-again", async a =>
        {
            if (!Guid.TryParse(a["a"], out var x) || !Guid.TryParse(a["b"], out var y)) return Nobody;
            await a.Db.UnsurePairs.Where(l => l.A == x && l.B == y).ExecuteDeleteAsync(); return new("The question is back in To do.") { Touched = Touched.Questions };
        });
        // one device of somebody's, also of somebody who is left out
        Acts.Add("separate", async a =>
        {
            if (Ids(a["id"]) is not [var id] || await Labels(a, [id]) is not [var label]) return Nobody; var rest = (await SamePerson.PeopleOf(a.Db, [id])).SelectMany(v => v).Where(v => v != id).ToArray(); if (rest.Length == 0) return Done.No("It is the only one they have.");
            var (_, undo) = await Press(a, () => SamePerson.SeparateAsync(a.Db, id), "It is theirs again.", id); return new($"{label} is somebody else’s now.", undo, await At(a, rest[0]));
        });

        // ---- the owner, and who is no player ----
        Acts.Add("me", async a =>
        {
            if (a.Person() is not { } p) return Nobody; if (p.You) return Done.No("This is you already.");
            var (_, undo) = await Press(a, () => a.Get<You>().MarkAsync(a.Db, p.Visitor), "This is somebody else again.", p.Visitor); return new($"{p.Name} is you.", undo, await At(a, p.Visitor));
        });
        // one of the owner's, or all that "This is me" was said of at once
        Acts.Add("notmine", async a =>
        {
            if (a.Book.You is not { } you || Ids(a["ids"] ?? a["id"]) is not { Length: > 0 } ids || await Labels(a, ids) is not { Count: > 0 } labels || ids.Any(id => a.Book.Find(id.ToString()) is { You: false })) return Nobody; if ((await You.HereAsync(a.Db, a.Http)).Overlaps(ids)) return Done.No("The admin is open in this browser, so it is yours.");
            var rest = Visitors(you).Except(ids).ToArray();
            var (_, undo) = await Press(a, () => a.Get<You>().LetGoAsync(a.Db, ids), ids.Length == 1 ? "It is yours again." : "They are yours again.", ids[0]);
            return new(ids.Length == 1 ? $"{labels[0]} is somebody else’s now." : $"{Say.List(labels)} are somebody else’s now.", undo, await At(a, rest.Length > 0 ? rest[0] : ids[0]));
        });
        Acts.Add("leaveout", async a =>
        {
            if (a.Person() is not { } p) return Nobody; if (p.You) return Done.No("This is you."); var name = Draw.Name(p);
            var (_, undo) = await Press(a, () => SamePerson.LeaveOutAsync(a.Db, p.Visitor, true), $"{name} counts as a player again.", p.Visitor, "/admin/people/all/");
            return new($"{name} is not counted as a player.", undo, Kept(a, $"/admin/people/not/{Testing.You}@{await Whole.PersonAsync(a.Db, p.Visitor, null)}"));
        });
        Acts.Add("count", async a =>
        {
            if (Left(a) is not { } l) return Nobody; var name = l.Name ?? l.What; var (change, undo) = await Press(a, () => SamePerson.LeaveOutAsync(a.Db, l.Visitor, false), $"{name} is left out again.", l.Visitor, $"/admin/people/not/{(l.Why.Length > 0 ? l.Why : "other")}@");
            if (change.Counted == 0) { await Change.InTurnAsync(() => change.TakeBackAsync(a.Db)); return Done.No("This one says itself that nobody is playing, so it stays out."); }
            return new($"{name} counts as a player.", undo, Kept(a, $"/admin/people/all/{await Whole.PersonAsync(a.Db, l.Visitor, null)}"));
        });
        Acts.Add("take-back", TakeBack);
    }
    /// <summary>What these browsers and apps are called, as far as they are on record: "iPhone 16".</summary>
    static async Task<IReadOnlyList<string>> Labels(Act a, Guid[] ids)
    {
        var all = await a.Db.AnalyticsVisits.Where(v => ids.Contains(v.VisitorId)).OrderByDescending(v => v.StartedAt).Select(v => new { v.VisitorId, v.Model, v.Device, v.Platform, App = v.Browser == "app" }).ToListAsync();
        return [.. ids.Select(id => all.FirstOrDefault(v => v.VisitorId == id)).Where(v => v != null).Select(v => BookLoader.ModelOf(v!.Model, v.Device, v.Platform, v.App))];
    }
    static LeftOut? Left(Act a) => Ids(a["id"]) is [var id] ? a.Book.LeftOut.FirstOrDefault(l => l.Id == id || l.Visitor == id) : null;

    /// <summary>Every online name of theirs, and out of the room they are in. A name they make later follows (SamePerson.cs).</summary>
    static async Task<Done> Ban(Act a, bool on)
    {
        if (a.Person() is not { } p || await Whole.OfAsync(a.Db, p.Visitor) is not { } whole) return Nobody; string name = Draw.Name(p), they = p.You ? "You are" : $"{name} is"; DateTimeOffset? now = on ? DateTimeOffset.UtcNow : null;
        if (whole.Players.Length == 0) return Done.No($"{(p.You ? "You have" : $"{name} has")} never been online."); if (!await a.Db.Players.AnyAsync(x => whole.Players.Contains(x.Id) && (x.BannedAt == null) == on)) return Done.No(on ? $"{they} banned already." : $"{they} not banned.");
        var (_, undo) = await Press(a, () => a.Db.Players.Where(x => whole.Players.Contains(x.Id) && (x.BannedAt == null) == on).ExecuteUpdateAsync(u => u.SetProperty(x => x.BannedAt, now)), on ? $"{they} not banned any more." : $"{they} banned again.", p.Visitor, touched: Touched.Names);
        return new(on ? $"Banned {Draw.Name(p, false)}." : $"{they} not banned any more.", undo) { Touched = Touched.Names };
    }
}
