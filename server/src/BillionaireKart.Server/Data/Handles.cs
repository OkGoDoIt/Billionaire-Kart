using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace BillionaireKart.Server.Data;

/// <summary>Persistent IDs shared with src/content/handles.js. An authored title wins over an identical word pair.</summary>
public static class Handles
{
    static readonly Dictionary<int, string> Names = [];
    public static readonly int TitleCount;

    static Handles()
    {
        using var reader = new StreamReader(typeof(Handles).Assembly.GetManifestResourceStream("handles.js")!);
        var text = reader.ReadToEnd();
        string[] Bank(string name)
        {
            int start = text.IndexOf("HANDLE_" + name + " = [", StringComparison.Ordinal);
            int end = text.IndexOf("];", start, StringComparison.Ordinal);
            return Regex.Matches(text[start..end], "'([^']+)'").Select(m => m.Groups[1].Value).ToArray();
        }
        var titles = Bank("TITLES");
        var first = Bank("FIRST");
        var last = Bank("LAST");
        TitleCount = titles.Length;
        var seen = new HashSet<string>(titles, StringComparer.OrdinalIgnoreCase);
        if (seen.Count != TitleCount || TitleCount > 1000 || last.Length != 100 || first.Length != 100)
            throw new InvalidDataException("Invalid handle banks");
        for (int i = 0; i < TitleCount; i++) Names.Add(i, titles[i]);
        for (int a = 0; a < first.Length; a++)
            for (int b = 0; b < last.Length; b++)
            {
                var name = first[a] + " " + last[b];
                if (seen.Add(name)) Names.Add(1000 + a * 100 + b, name);
            }
    }

    public static string? Title(int id) => Names.GetValueOrDefault(id);
    /// <summary>"Seed Sultan #12": what a player is called online.</summary>
    public static string Name(int title, int number) => $"{Title(title) ?? "Racer"} #{number}";

    public static Task<int[]> Taken(KartDb db, Guid owner, int title) =>
        db.Players.Where(p => p.HandleTitle == title && p.Id != owner).Select(p => p.HandleNumber).ToArrayAsync();

    static int Free(HashSet<int> taken, int? avoid)
    {
        foreach (var (start, end) in new[] { (1, 99), (100, 999), (1000, 9999) })
        {
            int offset = Random.Shared.Next(end - start + 1);
            for (int i = 0; i <= end - start; i++)
            {
                int n = start + (offset + i) % (end - start + 1);
                if (n != avoid && !taken.Contains(n)) return n;
            }
        }
        return avoid is int last && !taken.Contains(last) ? last : 0;
    }

    // A preview is never a reservation. A lost race for the unique index rolls only the suffix.
    public static async Task<bool> Claim(KartDb db, Player p, int title, int? number, int? avoid = null)
    {
        bool creating = db.Entry(p).State == EntityState.Added;
        if (!creating)
        {
            // Even a change to one component writes the pair together (two tabs can edit the same player).
            db.Entry(p).Property(x => x.HandleTitle).IsModified = true;
            db.Entry(p).Property(x => x.HandleNumber).IsModified = true;
        }
        for (int tried = 0; tried < TitleCount;)
        {
            var taken = (await Taken(db, p.Id, title)).ToHashSet();
            p.HandleTitle = title;
            p.HandleNumber = number is int n && !taken.Contains(n) ? n : Free(taken, avoid);
            if (p.HandleNumber == 0)
            {
                if (!creating) return false;
                title = (title + 1) % TitleCount;
                tried++;
                continue;
            }
            try
            {
                await db.SaveChangesAsync();
                return true;
            }
            catch (DbUpdateException e) when (e.InnerException is PostgresException
                { SqlState: PostgresErrorCodes.UniqueViolation, ConstraintName: "ix_players_handle_title_handle_number" }) { }
        }
        return false;
    }
}
