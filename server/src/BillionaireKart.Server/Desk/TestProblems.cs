using BillionaireKart.Server.Data;
using BillionaireKart.Server.Problems;
using BillionaireKart.Server.Settings;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Desk;

/// <summary>Problems that only test browsers, simulators, and emulators had. They are in no figure, so the book does not have them: they are asked for when a page of Problems opens, once for each book.</summary>
public static class TestProblems
{
    sealed class Box { public IReadOnlyList<Trouble>? All; }
    static Box Of1(DeskBook b) => b.Keep("only tests", () => new Box());
    public static IReadOnlyList<Trouble> Of(DeskBook b) => Of1(b).All ?? [];

    sealed class Row { public long Id { get; set; } public long Problem { get; set; } public DateTimeOffset At { get; set; } public string? Build { get; set; } public string? Version { get; set; } public string? Model { get; set; } public string? Device { get; set; } public string? System { get; set; } public string? On { get; set; } public string? Track { get; set; } public string? Sure { get; set; } public bool InRace { get; set; } public bool Tv { get; set; } }
    public static async Task ReadyAsync(Screen d)
    {
        var box = Of1(d.Book); if (box.All != null) return; var db = d.Get<KartDb>();
        var rows = await db.Database.SqlQuery<Row>($"""
            SELECT f.id AS "Id", f.problem_id AS "Problem", f.at AS "At", f.build AS "Build", f.app_version AS "Version", f.model AS "Model", f.device AS "Device", f.system AS "System", f.on_what AS "On", f.track AS "Track", f.sure AS "Sure", f.in_race AS "InRace", coalesce(f.props->>'tv', 'false') <> 'false' AS "Tv"
            FROM problem_facts f WHERE f.automated AND NOT EXISTS (SELECT 1 FROM problem_facts o WHERE o.problem_id = f.problem_id AND NOT o.automated) ORDER BY f.at DESC LIMIT 5000
            """).ToListAsync();
        var ids = rows.Select(r => r.Problem).Distinct().ToList(); var all = (await db.Problems.AsNoTracking().Where(p => ids.Contains(p.Id)).ToListAsync()).ToDictionary(p => p.Id, BookLoader.TroubleOf);
        var releases = d.Book.Releases.GroupBy(r => r.Sha).ToDictionary(g => g.Key, g => g.First());
        foreach (var r in rows.AsEnumerable().Reverse())
            if (all.TryGetValue(r.Problem, out var p))
                p.Reports.Add(new()
                {
                    Id = r.Id, Problem = p, At = r.At, Day = DeskClock.Day(r.At), Hour = OwnerTime.Of(r.At).Hour, Release = r.Build != null ? releases.GetValueOrDefault(r.Build) : null, Track = r.Track is { Length: > 0 } ? r.Track : null, OnTv = r.Tv, InRace = r.InRace, Sure = r.Sure,
                    Model = BookLoader.ModelOf(r.Model, r.Device, null, true), System = r.System, Version = r.Version != null && r.On?.EndsWith(" app", StringComparison.Ordinal) == true ? $"{r.On[..^4]} {r.Version}" : null, On = r.On,
                });
        box.All = [.. all.Values.Where(p => p.Reports.Count > 0).OrderByDescending(p => p.Last)];
    }
}
