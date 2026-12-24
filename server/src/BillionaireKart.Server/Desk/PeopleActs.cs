using System.Text.RegularExpressions;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Rating;
using BillionaireKart.Server.Rooms;
using BillionaireKart.Server.Web;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Desk;

/// <summary>What can be done with a person. All of it is about the whole person, every device and online name of theirs, and whatever joins them later.</summary>
public static partial class PeopleActs
{
    static readonly Done Nobody = Done.No("This person is not here any more.");
    static Guid[] Visitors(Person p) => [.. p.Devices.Select(d => d.Visitor)];
    static Guid[] Ids(string? all) => [.. (all ?? "").Split(',').Select(x => Guid.TryParse(x, out var g) ? g : Guid.Empty).Where(g => g != Guid.Empty)];
    /// <summary>Who knows whom, and who may be one person, is worked out again.</summary>
    static void Fresh(Act a) { a.Get<Networks>().Forget(); a.Get<Twins>().Forget(); }
    static string Join(IEnumerable<Guid> ids) => string.Join(',', ids);
    static string Label(string name) => name.Length > 0 ? name : "They";

    [GeneratedRegex(@"^(/admin/(?:people|today)/[a-z]+/)([0-9a-f-]{36})(?=[@?]|%40|$)", RegexOptions.IgnoreCase)]
    private static partial Regex OnPerson();
    /// <summary>The page that the button was on, for the id that a person has now. A page that is not somebody's stays as it is.</summary>
    static string? Moved(Act a, Guid? to) => to is Guid id && a["back"] is { } back && OnPerson().IsMatch(back) ? OnPerson().Replace(back, m => m.Groups[1].Value + id) : null;
    /// <summary>Another page, with the period and "Include" of the one that the button was on.</summary>
    static string Kept(Act a, string to)
    {
        var q = a["back"] is { } back && back.IndexOf('?') is >= 0 and var at ? Microsoft.AspNetCore.WebUtilities.QueryHelpers.ParseQuery(back[at..]) : []; string?[] keep = [.. new[] { "in", "you" }.Where(q.ContainsKey).Select(k => $"{k}={Uri.EscapeDataString(q[k].ToString())}")];
        return keep.Length > 0 ? $"{to}?{string.Join('&', keep)}" : to;
    }

    public static void Add()
    {
        PersonPage.Prepare(); VisitPage.Prepare(); NotPlayers.Prepare();
        Pieces.Add("visits", (d, from) => d.Book.Find(d.Ask.Id?.Split('@')[0]) is { } p ? PersonPage.Older(d, p, from) : Markup.Empty); Pieces.Add("sent", VisitPage.MoreSent); Pieces.Add("left", NotPlayers.More);

        Acts.Add("name", async a =>
        {
            if (a.Person() is not { } p) return Nobody; var old = p.Star ? p.Name : ""; var name = a["clear"] != null ? "" : NameBook.Clean(a["name"]); if (name == old) return Done.No(name.Length > 0 ? $"The name is {name} already." : "They have no name of yours.");
            await NameBook.Set(a.Db, p.Visitor, p.Online.FirstOrDefault()?.Id, Visitors(p), name); Fresh(a);
            return new(name.Length > 0 ? $"Named {name}." : $"Removed the name {old}.", new("name", old.Length > 0 ? new() { ["id"] = p.Key, ["name"] = old } : new() { ["id"] = p.Key, ["clear"] = "yes" }));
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
            await NameBook.SetHome(a.Db, p.Visitor, p.Online.FirstOrDefault()?.Id, Visitors(p), city, country);
            var where = city ?? (country != null ? PersonPage.InCountry(a.Book, country)[3..] : ""); var who = Draw.Name(p);
            return new(where.Length > 0 ? $"{who} {(p.You ? "live" : "lives")} in {where}." : p.You ? "Removed where you live." : $"Removed where {who} lives.", new("home", p.Home is { } h ? new() { ["id"] = p.Key, ["place"] = "other", ["city"] = h.City ?? "", ["country"] = h.Country ?? "" } : new() { ["id"] = p.Key, ["clear"] = "yes" }));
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
        // Whether two are one is asked before (Sure, harmless). The way back takes exactly this answer out again, so whatever else is known of both stays.
        Acts.Add("same", async a =>
        {
            if (a.Book.Find(a["a"]) is not { } x || a.Book.Find(a["b"]) is not { } y) return Done.No("One of them is not here any more."); if (x == y) return Done.No("They are one person already.");
            var all = Visitors(x).Concat(Visitors(y)).ToArray(); long last = await a.Db.PersonLinks.MaxAsync(l => (long?)l.Id) ?? 0; var apart = await a.Db.PersonLinks.AsNoTracking().Where(l => !l.Same && all.Contains(l.A) && all.Contains(l.B)).ToListAsync();
            await SamePerson.CombineAsync(a.Db, [x.Visitor, y.Visitor]); Fresh(a); var made = await a.Db.PersonLinks.Where(l => l.Id > last && l.Same && l.B != You.Visitor && l.B != You.Browser && all.Contains(l.A) && all.Contains(l.B)).Select(l => l.Id).ToListAsync();
            var (one, other) = x.You ? (x, y) : y.You ? (y, x) : (y, x);
            return new(one.You ? $"{other.Name} is you as well." : $"{Draw.Name(x)} and {Draw.Name(y, false)} are one person now.", new("unsame", new() { ["links"] = string.Join(',', made), ["apart"] = string.Join(',', apart.Select(l => $"{l.A}:{l.B}")), ["id"] = x.Key }), Moved(a, await Whole.PersonAsync(a.Db, x.Visitor, null)));
        });
        Acts.Add("unsame", async a =>
        {
            var ids = (a["links"] ?? "").Split(',').Select(s => long.TryParse(s, out long n) ? n : 0).Where(n => n > 0).ToArray(); await a.Db.PersonLinks.Where(l => ids.Contains(l.Id)).ExecuteDeleteAsync();
            foreach (var pair in (a["apart"] ?? "").Split(',').Select(s => Ids(s.Replace(':', ','))).Where(p => p.Length == 2)) a.Db.PersonLinks.Add(new PersonLink { A = pair[0], B = pair[1], Same = false, At = DateTimeOffset.UtcNow });
            await a.Db.SaveChangesAsync(); await SamePerson.RefreshAsync(a.Db); Fresh(a); return new("They are two people again.", GoTo: Guid.TryParse(a["id"], out var id) ? Moved(a, id) : null);
        });
        Acts.Add("apart", async a =>
        {
            if (a.Book.Find(a["a"]) is not { } x || a.Book.Find(a["b"]) is not { } y) return Done.No("One of them is not here any more."); await SamePerson.ApartAsync(a.Db, x.Visitor, y.Visitor); Fresh(a);
            return new($"{Draw.Name(x)} and {Draw.Name(y, false)} stay two people.", new("unapart", new() { ["a"] = x.Visitor.ToString(), ["b"] = y.Visitor.ToString() }));
        });
        Acts.Add("unapart", async a =>
        {
            if (Ids(a["a"]) is not [var x] || Ids(a["b"]) is not [var y]) return Nobody; await a.Db.PersonLinks.Where(l => !l.Same && (l.A == x && l.B == y || l.A == y && l.B == x)).ExecuteDeleteAsync();
            await SamePerson.RefreshAsync(a.Db); Fresh(a); return new("It is open again whether they are one person.");
        });
        Acts.Add("separate", async a =>
        {
            if (Ids(a["id"]) is not [var id] || a.Book.Find(a["id"]) is not { } p || p.Devices.FirstOrDefault(d => d.Visitor == id) is not { } x) return Nobody; var rest = Visitors(p).Where(v => v != id).ToArray(); if (rest.Length == 0) return Done.No("It is the only one they have.");
            await SamePerson.SeparateAsync(a.Db, id); Fresh(a); return new($"{x.Label} is somebody else’s now.", new("same", new() { ["a"] = rest[0].ToString(), ["b"] = id.ToString() }), Moved(a, await Whole.PersonAsync(a.Db, rest[0], null)));
        });

        // ---- the owner, and who is no player ----
        Acts.Add("me", async a =>
        {
            if (a.Person() is not { } p) return Nobody; if (p.You) return Done.No("This is you already."); var them = Visitors(p); await a.Get<You>().MarkAsync(a.Db, p.Visitor, true); Fresh(a);
            return new($"{p.Name} is you.", new("notme", new() { ["ids"] = Join(them) }), Moved(a, await Whole.PersonAsync(a.Db, p.Visitor, null)));
        });
        Acts.Add("notme", async a =>
        {
            if (Ids(a["ids"]) is not [var first, ..] ids) return Nobody; await a.Db.PersonLinks.Where(l => l.B == You.Visitor && ids.Contains(l.A)).ExecuteDeleteAsync(); await SamePerson.RefreshAsync(a.Db); Fresh(a);
            return new("This is somebody else again.", GoTo: Moved(a, await Whole.PersonAsync(a.Db, first, null)));
        });
        Acts.Add("notmine", async a =>
        {
            if (Ids(a["id"]) is not [var id] || a.Book.You is not { } you || you.Devices.FirstOrDefault(d => d.Visitor == id) is not { } x) return Nobody; var rest = Visitors(you).Where(v => v != id).ToArray(); if (rest.Length == 0) return Done.No("It is the only one you have.");
            await a.Get<You>().LetGoAsync(a.Db, id); Fresh(a); return new($"{x.Label} is somebody else’s now.", new("mine", new() { ["id"] = id.ToString(), ["you"] = rest[0].ToString() }), Moved(a, await Whole.PersonAsync(a.Db, rest[0], null)));
        });
        Acts.Add("mine", async a =>
        {
            if (Ids(a["id"]) is not [var id] || Ids(a["you"]) is not [var you]) return Nobody; await a.Db.PersonLinks.Where(l => l.B == You.Visitor && l.A == id).ExecuteDeleteAsync(); a.Db.PersonLinks.Add(new PersonLink { A = id, B = You.Visitor, Same = true, At = DateTimeOffset.UtcNow }); await a.Db.SaveChangesAsync();
            await SamePerson.CombineAsync(a.Db, [you, id]); Fresh(a); return new("It is yours again.", GoTo: Moved(a, await Whole.PersonAsync(a.Db, you, null)));
        });
        Acts.Add("leaveout", async a =>
        {
            if (Ids(a["id"]) is not [var id] || await a.Db.AnalyticsVisits.Where(v => v.PersonId == id || v.VisitorId == id).Select(v => (Guid?)v.VisitorId).FirstOrDefaultAsync() is not { } visitor) return Nobody;
            var name = a.Person() is { } p ? Draw.Name(p) : ""; bool byRule = a["rule"] != null; if (a.Person()?.You == true) return Done.No("This is you.");
            if (byRule)
            {
                // "Count them" taken back: the rules that had marked it hold again
                var all = (await SamePerson.PeopleOf(a.Db, [visitor])).SelectMany(v => v).ToArray(); await a.Db.PersonLinks.Where(l => l.B == Testing.Word && all.Contains(l.A)).ExecuteDeleteAsync();
                await a.Db.AnalyticsVisits.Where(v => all.Contains(v.VisitorId) && v.LeftOut != null).ExecuteUpdateAsync(u => u.SetProperty(v => v.Automated, true)); await SamePerson.RefreshAsync(a.Db);
            }
            else await SamePerson.LeaveOutAsync(a.Db, visitor, true);
            Fresh(a); var now = await Whole.PersonAsync(a.Db, visitor, null); var why = byRule ? await a.Db.AnalyticsVisits.Where(v => v.PersonId == now && v.LeftOut != null).MaxAsync(v => v.LeftOut) : Testing.You;
            return new($"{Label(name)} {(name.Length > 0 ? "is" : "are")} not counted as a player.", new("count", new() { ["id"] = visitor.ToString() }), Kept(a, $"/admin/people/not/{why ?? "other"}@{now}"));
        });
        Acts.Add("count", async a =>
        {
            if (Left(a) is not { } l) return Nobody; await SamePerson.LeaveOutAsync(a.Db, l.Visitor, false); Fresh(a); var id = await Whole.PersonAsync(a.Db, l.Visitor, null);
            if (id == null || !await a.Db.AnalyticsVisits.AnyAsync(v => v.PersonId == id && !v.Automated)) return Done.No("This one says itself that nobody is playing, so it stays out.");
            var with = new Dictionary<string, string> { ["id"] = l.Visitor.ToString() }; if (l.Why != Testing.You) with["rule"] = "yes"; return new($"{l.Name ?? l.What} counts as a player.", new("leaveout", with), Kept(a, $"/admin/people/all/{id}"));
        });
    }
    static LeftOut? Left(Act a) => Ids(a["id"]) is [var id] ? a.Book.LeftOut.FirstOrDefault(l => l.Id == id || l.Visitor == id) : null;

    /// <summary>Every online name of theirs, and out of the room they are in. A name they make later follows (SamePerson.cs).</summary>
    static async Task<Done> Ban(Act a, bool on)
    {
        if (a.Person() is not { } p || await Whole.OfAsync(a.Db, p.Visitor) is not { } whole) return Nobody; var only = Ids(a["names"]);
        var all = await a.Db.Players.Where(x => whole.Players.Contains(x.Id) && (only.Length == 0 || only.Contains(x.Id)) && (x.BannedAt == null) == on).ToListAsync(); if (all.Count == 0) return Done.No(whole.Players.Length == 0 ? $"{Draw.Name(p)} has never been online." : on ? $"{Draw.Name(p)} is banned already." : $"{Draw.Name(p)} is not banned.");
        foreach (var x in all) x.BannedAt = on ? DateTimeOffset.UtcNow : null; await a.Db.SaveChangesAsync(); if (on) foreach (var x in all) a.Get<RoomManager>().Kick(x.Id);
        return new(on ? $"Banned {Draw.Name(p)}." : $"{Draw.Name(p)} is not banned any more.", new(on ? "unban" : "ban", new() { ["id"] = p.Key, ["names"] = Join(all.Select(x => x.Id)) }));
    }
}
