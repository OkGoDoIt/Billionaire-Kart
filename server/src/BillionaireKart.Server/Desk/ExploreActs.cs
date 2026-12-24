using System.Globalization;
using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Desk;

/// <summary>Keeping a picture under a name, calling it something else, and letting go of it. The book has none of them, so it stays as it is.</summary>
public static class ExploreActs
{
    const int Longest = 160;
    static string Name(string? typed, string address) => (typed?.Trim() is { Length: > 0 } n ? n : ExplorePlace.Lists.First(l => address.Split('?')[0].EndsWith("/" + l.Key, StringComparison.Ordinal)).Name) is var s && s.Length > Longest ? s[..(char.IsHighSurrogate(s[Longest - 1]) ? Longest - 1 : Longest)] : s;
    /// <summary>The pictures the owner kept, for Explore and for the search.</summary>
    public static async Task KeptAsync(Screen d) => d.Put(new Kept(await d.Get<KartDb>().KeptPictures.AsNoTracking().OrderBy(k => k.At).ThenBy(k => k.Id).ToListAsync()));
    static Task<KeptPicture?> Find(Act a) => long.TryParse(a["id"], NumberStyles.None, CultureInfo.InvariantCulture, out long id) ? a.Db.KeptPictures.FirstOrDefaultAsync(k => k.Id == id) : Task.FromResult<KeptPicture?>(null);
    static readonly Done Gone = Done.No("That picture is not kept any more.");

    public static void Add()
    {
        Preparations.Add(d => d.Ask.Place == Place.Explore ? KeptAsync(d) : Task.CompletedTask);

        Acts.Add("keep-picture", async a =>
        {
            if (ExplorePlace.Checked(a["address"]) is not { } address) return Done.No("That is not a picture."); if (address.Length > 1500) return Done.No("There are too many filters on it to keep it.");
            var name = Name(a["name"], address); var was = await a.Db.KeptPictures.FirstOrDefaultAsync(k => k.Address == address);
            if (was != null) { var before = was.Name; was.Name = name; await a.Db.SaveChangesAsync(); return Renamed(was, before); }
            // taken back after it was let go: it stands where it stood
            var at = DateTimeOffset.TryParseExact(a["at"], "O", CultureInfo.InvariantCulture, DateTimeStyles.None, out var t) ? t.ToUniversalTime() : DateTimeOffset.UtcNow;
            var kept = new KeptPicture { Name = name, Address = address, At = at }; a.Db.KeptPictures.Add(kept); await a.Db.SaveChangesAsync();
            return new($"Kept: {name}.", new("drop-picture", new() { ["id"] = Id(kept) })) { Light = true };
        });
        Acts.Add("rename-picture", async a =>
        {
            if (await Find(a) is not { } k) return Gone; var before = k.Name; k.Name = Name(a["name"], k.Address); await a.Db.SaveChangesAsync(); return Renamed(k, before);
        });
        Acts.Add("drop-picture", async a =>
        {
            if (await Find(a) is not { } k) return Gone; a.Db.KeptPictures.Remove(k); await a.Db.SaveChangesAsync();
            return new($"No longer kept: {k.Name}.", new("keep-picture", new() { ["address"] = k.Address, ["name"] = k.Name, ["at"] = k.At.ToString("O", CultureInfo.InvariantCulture) })) { Light = true };
        });
    }
    static string Id(KeptPicture k) => k.Id.ToString(CultureInfo.InvariantCulture);
    static Done Renamed(KeptPicture k, string before) => new(k.Name == before ? $"Still called {k.Name}." : $"Now called {k.Name}.", k.Name == before ? null : new("rename-picture", new() { ["id"] = Id(k), ["name"] = before })) { Light = true };
}
