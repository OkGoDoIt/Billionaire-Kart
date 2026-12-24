using System.Globalization;
using System.Text;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;
using Row = BillionaireKart.Server.Data.PostedLink;

namespace BillionaireKart.Server.Desk;

/// <summary>What can be changed in Growth: links are made, named, and deleted, and a shared picture is taken down.</summary>
public static class GrowthActs
{
    public static void Add()
    {
        AppPage.Prepare();
        Acts.Add("post-link", Post); Acts.Add("unpost-link", Unpost); Acts.Add("repost-link", Repost); Acts.Add("name-link", Name); Acts.Add("unname-link", Unname);
        Acts.Add("delete-share", DeleteShare, final: true);
    }

    static string? Words(string? s, int most) => s == null ? null : string.Join(' ', s.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)) is { Length: > 0 } w && !w.Any(char.IsControl) ? w.Length > most ? w[..most].TrimEnd() : w : null;
    /// <summary>"r/WebGames" as "r-webgames": short, and good to read in an address. The page makes one too (admin/link.js), and that one is taken, as it is copied by then.</summary>
    public static string Tag(string text)
    {
        var s = new StringBuilder(); foreach (var c in Plain.Of(text)) if (char.IsAsciiLetterOrDigit(c)) s.Append(c); else if (s.Length > 0 && s[^1] != '-') s.Append('-');
        var t = s.ToString().Trim('-'); return t.Length > 40 ? t[..40].TrimEnd('-') : t;
    }
    static bool IsTag(string? s, int most) => s is { Length: > 0 } && s.Length <= most && s.All(c => c is '-' or >= 'a' and <= 'z' or >= '0' and <= '9');
    static string PathOf(string? opens, string? track) => opens switch { "game" => "/play", "race" when track != null && Names.IsTrack(track) => $"/t/{track}/", "track" when track != null && Names.IsTrack(track) => $"/tracks/{track}/", _ => "/" };
    static bool IsPath(string? p) => p is "/" or "/play" || p?.Split('/') is ["", "t" or "tracks", var t, ""] && Names.IsTrack(t);
    static string Page(string tag) => new Ask { Place = Place.Growth, ListKey = "links", Id = tag }.ToString();

    /// <summary>A visit remembers 80 letters of the tag it came with, and a number may follow. admin/link.js has the same.</summary>
    const int LongestTag = 76, Remembered = 80;

    static async Task<Done> Post(Act a)
    {
        var site = Words(a["other"], 40) ?? Words(a["site"], 40); if (site == null) return Done.No("Choose where you will post it.");
        var note = Words(a["note"], 40); var shown = IsTag(a["source"], 40) && IsTag(a["tag"], Remembered); var source = shown ? a["source"]! : Tag(site.Replace(" ", "").Replace(".", "")); if (source.Length == 0) source = "link";
        var tags = a.Book.Links.Select(l => l.Tag).ToHashSet(StringComparer.OrdinalIgnoreCase); var names = a.Book.Links.Select(l => l.Name).ToHashSet(StringComparer.OrdinalIgnoreCase); var day = Say.Date(DeskClock.Today);
        // without a note, the day tells two of them apart
        var called = $"{site}, {note ?? day}"; var name = called; for (int n = 2; names.Contains(name); n++) name = $"{called} ({n})";
        var tag = note != null ? Tag(note) : ""; if (tag.Length == 0 || tags.Contains(tag)) tag = $"{source}-{(tag.Length > 0 ? tag : Tag(day))}"; if (tag.Length > LongestTag) tag = tag[..LongestTag].TrimEnd('-'); var free = tag; for (int n = 2; tags.Contains(free); n++) free = $"{tag}-{n}";
        // made in another tab meanwhile, the address that was copied is another link's
        bool taken = shown && tags.Contains(a["tag"]!); if (shown && !taken) free = a["tag"]!;
        var link = new Row { Name = name, Tag = free, Source = source, Path = PathOf(a["opens"], a["track"]), MadeAt = DeskClock.Now };
        if (!await SaveAsync(a.Db, link)) return Done.No("That did not work. Try again.");
        return new(a["copied"] == null ? $"Made: {name}" : taken ? $"Made: {name}. Copy its address here, as the one you copied is another link’s." : $"Made and copied: {name}", new Undo("unpost-link", new() { ["id"] = free }), Page(free));
    }
    static async Task<bool> SaveAsync(KartDb db, Row link)
    {
        db.PostedLinks.Add(link); try { await db.SaveChangesAsync(); return true; } catch (DbUpdateException) { db.Entry(link).State = EntityState.Detached; return false; }
    }

    static async Task<Done> Unpost(Act a)
    {
        var tag = a["id"]; var l = await a.Db.PostedLinks.FirstOrDefaultAsync(x => x.Tag == tag); if (l == null) return new("This link was deleted already.", GoTo: "/admin/growth/links");
        a.Db.PostedLinks.Remove(l); await a.Db.SaveChangesAsync();
        return new($"Deleted: {l.Name}", new Undo("repost-link", new() { ["id"] = l.Tag, ["name"] = l.Name, ["source"] = l.Source, ["path"] = l.Path, ["at"] = l.MadeAt.ToString("O", CultureInfo.InvariantCulture) }), "/admin/growth/links");
    }
    static async Task<Done> Repost(Act a)
    {
        if (a["id"] is not { Length: <= 80 } tag || Words(a["name"], Row.Longest) is not { } name || a["source"] is not { Length: <= 80 } source || !IsPath(a["path"]) || !DateTimeOffset.TryParse(a["at"], CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var at)) return Done.No("This link cannot be brought back.");
        return await SaveAsync(a.Db, new Row { Tag = tag, Name = name, Source = source, Path = a["path"]!, MadeAt = at.ToUniversalTime() }) ? new($"Back again: {name}", GoTo: Page(tag)) : Done.No("There is another link with this address now.");
    }

    static async Task<Done> Name(Act a)
    {
        if (LinkPage.Find(a.Book, a["id"]) is not { } l) return Done.No("This link is not here any more."); if (Words(a["name"], Row.Longest) is not { } name) return Done.No("A link needs a name.");
        if (a.Book.Links.Any(x => x.Tag != l.Tag && x.Name.Equals(name, StringComparison.OrdinalIgnoreCase))) return Done.No($"Another link is called {name} already.");
        if (name == l.Name && l.Made) return Done.No($"It is called {name}.");
        if (await a.Db.PostedLinks.FirstOrDefaultAsync(x => x.Tag == l.Tag) is { } made) { made.Name = name; await a.Db.SaveChangesAsync(); return new($"Renamed: {name}", new Undo("name-link", new() { ["id"] = l.Tag, ["name"] = l.Name })); }
        // seen in visits until now: it becomes one of the owner's own, from the day it was first used
        var source = System.Web.HttpUtility.ParseQueryString(new Uri(l.Url).Query)["utm_source"] ?? l.Tag;
        return await SaveAsync(a.Db, new Row { Tag = l.Tag, Name = name, Source = source, Path = l.Path, MadeAt = l.At }) ? new($"Named: {name}", new Undo("unname-link", new() { ["id"] = l.Tag })) : Done.No("That did not work. Try again.");
    }
    static async Task<Done> Unname(Act a)
    {
        var tag = a["id"]; await a.Db.PostedLinks.Where(x => x.Tag == tag).ExecuteDeleteAsync(); return new("The name was taken back.");
    }

    static async Task<Done> DeleteShare(Act a)
    {
        var id = a["id"]; int n = await a.Db.Shares.Where(s => s.Id == id).ExecuteDeleteAsync();
        return new(n > 0 ? "Deleted the shared result. Its link opens the front page now." : "This shared result was deleted already.", GoTo: "/admin/growth/shared");
    }
}
