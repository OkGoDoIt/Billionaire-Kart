using System.Text.Json;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Settings;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Problems;

/// <summary>The last so many days. <paramref name="Tests"/>: the test browsers, simulators, and emulators in place of people.</summary>
public sealed record ProblemSpan(int Days, bool Tests = false);

/// <summary>What the host's watch goes by, worst first.</summary>
public enum ProblemState { Crashing, Vanishing, New, Ok }

public sealed class ProblemRow
{
    public long Id { get; set; }
    public string Kind { get; set; } = "";
    public string Title { get; set; } = "";
    public string? Place { get; set; }
    public string Status { get; set; } = "";
    public DateTimeOffset? ReopenedAt { get; set; }
    public int Times { get; set; }
    public int People { get; set; }
    public DateTimeOffset Last { get; set; }
    /// <summary>When the first report of it arrived: a crash is told by the next start, which can be days later.</summary>
    public DateTimeOffset Arrived { get; set; }
}

/// <summary>Visits and races, and how many of them went wrong.</summary>
public sealed class Rates
{
    public int Visits { get; set; }
    public int CrashedVisits { get; set; }
    public int CrashedPeople { get; set; }
    public int Races { get; set; }
    public int CrashedRaces { get; set; }
    public int Vanished { get; set; }
    public int VanishedPeople { get; set; }
}

/// <summary>One report as it was sent, for <see cref="Trail"/>.</summary>
public sealed class ReportRow
{
    public string? Build { get; set; }
    public string? AppVersion { get; set; }
    public string? Edition { get; set; }
    public string? Sure { get; set; }
    public bool Online { get; set; }
    public string? Message { get; set; }
    public string? Stack { get; set; }
    public string Props { get; set; } = "{}";
    /// <summary>For a picture that was lost: whether the visit got it back.</summary>
    public bool CameBack { get; set; }
    /// <summary>For a broken race connection, the time in seconds reported at the next welcome.</summary>
    public string? ReconnectedAfter { get; set; }
}

/// <param name="Why">What is wrong right now, whatever span is looked at.</param>
public sealed record ProblemOverview(ProblemState State, string[] Why, Rates Now, List<ProblemRow> Problems);

/// <summary>What tools/problems.mjs, scheduled checks, and /healthz go by. People are counted in one place, the view problem_facts.</summary>
public sealed class ProblemBook(KartDb db, SettingsService settings)
{
    public async Task<ProblemOverview> OverviewAsync(ProblemSpan span, bool all = false, CancellationToken ct = default)
    {
        await Analytics.SamePerson.CatchUpAsync(db);   // an alarm asks how many people it was
        var rows = await RowsAsync(span, all, ct); var (state, why, _) = await StateAsync(span.Tests, ct);
        return new(state, [.. why], await RatesAsync(span, ct), rows);
    }

    async Task<List<ProblemRow>> RowsAsync(ProblemSpan span, bool all, CancellationToken ct)
    {
        var since = DateTimeOffset.UtcNow.AddDays(-span.Days);
        var rows = await db.Database.SqlQuery<ProblemRow>($"""
            SELECT p.id AS "Id", p.kind AS "Kind", p.title AS "Title", p.place AS "Place", p.status AS "Status", p.reopened_at AS "ReopenedAt", x.times AS "Times", x.people AS "People", x.last AS "Last", a.arrived AS "Arrived"
            FROM problems p
            JOIN LATERAL (SELECT count(*)::int AS times, count(DISTINCT coalesce(f.person::text, 'r' || f.id))::int AS people, max(f.at) AS last
                          FROM problem_facts f WHERE f.problem_id = p.id AND f.automated = {span.Tests} AND f.at >= {since}) x ON x.times > 0
            CROSS JOIN LATERAL (SELECT min(f.received_at) AS arrived FROM problem_facts f WHERE f.problem_id = p.id AND f.automated = {span.Tests}) a
            WHERE {all} OR p.status = 'Open'
            """).ToListAsync(ct);
        // what ends the game first, then whoever hits the most people
        return [.. rows.OrderBy(r => r.Status == nameof(ProblemStatus.Open) ? 0 : 1).ThenBy(r => Rank(Kind(r))).ThenByDescending(r => r.People).ThenByDescending(r => r.Last)];
    }

    static ProblemKind Kind(ProblemRow r) => Enum.Parse<ProblemKind>(r.Kind);
    /// <summary>How much it spoils for a player, from 0.</summary>
    static int Rank(ProblemKind k) => k switch
    {
        ProblemKind.Crash or ProblemKind.Start => 0,
        ProblemKind.Late or ProblemKind.Error or ProblemKind.Shader or ProblemKind.Picture => 1,
        ProblemKind.File or ProblemKind.Online or ProblemKind.Refused or ProblemKind.Freeze or ProblemKind.App or ProblemKind.Tv => 2,
        ProblemKind.Vanished => 3,
        _ => throw new ArgumentOutOfRangeException(nameof(k)),
    };

    /// <summary>Visits and races of the last days, and how many of them a crash ended. A race that died while it was being built never said it
    /// began, so it is added to the races here.</summary>
    async Task<Rates> RatesAsync(ProblemSpan span, CancellationToken ct)
    {
        var since = DateTimeOffset.UtcNow.AddDays(-span.Days);
        return await db.Database.SqlQuery<Rates>($"""
            WITH v AS (
              SELECT v.id, v.person_id,
                EXISTS (SELECT 1 FROM problem_reports r JOIN problems p ON p.id = r.problem_id WHERE r.visit_id = v.id AND p.kind = 'Crash' AND r.sure IN ('certain', 'likely')) AS crashed,
                EXISTS (SELECT 1 FROM problem_reports r JOIN problems p ON p.id = r.problem_id WHERE r.visit_id = v.id AND p.kind = 'Vanished') AS vanished,
                (SELECT count(*) FROM analytics_events e WHERE e.visit_id = v.id AND e.name = 'race_start')::int AS started,
                (SELECT count(*) FROM problem_reports r JOIN problems p ON p.id = r.problem_id WHERE r.visit_id = v.id AND p.kind = 'Crash' AND r.sure IN ('certain', 'likely') AND r.in_race)::int AS race_crashes,
                (SELECT count(*) FROM problem_reports r JOIN problems p ON p.id = r.problem_id WHERE r.visit_id = v.id AND p.kind = 'Crash' AND r.sure IN ('certain', 'likely') AND r.props->>'doing' = 'building')::int AS unborn
              FROM analytics_visits v WHERE v.opened AND v.automated = {span.Tests} AND v.started_at >= {since})
            SELECT count(*)::int AS "Visits", count(*) FILTER (WHERE v.crashed)::int AS "CrashedVisits", count(DISTINCT v.person_id) FILTER (WHERE v.crashed)::int AS "CrashedPeople",
              coalesce(sum(v.started + v.unborn), 0)::int AS "Races", coalesce(sum(v.race_crashes), 0)::int AS "CrashedRaces", count(*) FILTER (WHERE v.vanished)::int AS "Vanished", count(DISTINCT v.person_id) FILTER (WHERE v.vanished)::int AS "VanishedPeople"
            FROM v
            """).SingleAsync(ct);
    }

    /// <summary>Is anything wrong right now, by the limits in the settings: crashes and vanished visits by the last 24 hours, or by the
    /// last 7 days while a day has too few visits to judge. A rate alone is no alarm, since one crash in 20 visits is over any
    /// limit: it takes several visits, by more than one person.</summary>
    public async Task<(ProblemState State, IReadOnlyList<string> Why, int Judged)> StateAsync(bool tests = false, CancellationToken ct = default)
    {
        var s = settings.Current;
        var now = DateTimeOffset.UtcNow;
        var state = ProblemState.Ok;
        var why = new List<string>();
        void Say(ProblemState to, string alarm) { if (to < state) state = to; why.Add(alarm); }
        int judged = 1;
        var seen = await RatesAsync(new(judged, tests), ct);
        if (seen.Visits < s.ProblemMinVisits) seen = await RatesAsync(new(judged = 7, tests), ct);
        string P(double share) => (100 * share).ToString("0.#", System.Globalization.CultureInfo.InvariantCulture) + "%";
        string window = judged == 1 ? "24 hours" : $"{judged} days";
        double free = 1 - (double)seen.CrashedVisits / Math.Max(1, seen.Visits);
        bool Enough(int visits, int people) => seen.Visits >= s.ProblemMinVisits && visits >= s.ProblemMinHitVisits && people >= s.ProblemMinHitPeople;
        if (Enough(seen.CrashedVisits, seen.CrashedPeople) && free * 100 < s.ProblemCrashFreePercent)
            Say(ProblemState.Crashing, $"{seen.CrashedVisits} of {seen.Visits} visits in the last {window} crashed, for {People(seen.CrashedPeople)}. {P(free)} were free of crashes, and the limit is {P(s.ProblemCrashFreePercent / 100)}.");
        if (Enough(seen.Vanished, seen.VanishedPeople) && 100.0 * seen.Vanished / seen.Visits > s.ProblemVanishedPercent)
            Say(ProblemState.Vanishing, $"{seen.Vanished} of {seen.Visits} visits in the last {window} ended without a word, for {People(seen.VanishedPeople)}. That is {P((double)seen.Vanished / seen.Visits)}, and the limit is {P(s.ProblemVanishedPercent / 100)}.");
        foreach (var p in await RowsAsync(new(30, tests), false, ct))
        {
            // a crash that is counted in the alarm above needs no second one
            if (Kind(p) == ProblemKind.Vanished || Kind(p) == ProblemKind.Crash && state == ProblemState.Crashing || p.People < s.ProblemNewPeople) continue;
            var since = p.ReopenedAt ?? p.Arrived;
            if ((now - since).TotalHours > s.ProblemNewHours) continue;
            Say(ProblemState.New, (p.ReopenedAt != null ? "Back after it was fixed: " : "New: ") + p.Title + (p.Place is { Length: > 0 } place ? $" ({place})" : "") + $", {People(p.People)}, problem {p.Id}");
        }
        return (state, why, judged);
    }
    static string People(int n) => n == 1 ? "1 person" : $"{n} people";

    public async Task MarkAsync(long id, ProblemStatus status, string? fixedIn, CancellationToken ct = default)
    {
        var now = DateTimeOffset.UtcNow;
        DateTimeOffset? from = null;
        if (status == ProblemStatus.Fixed) from = fixedIn is { Length: > 0 } ? await db.SiteReleases.Where(r => r.Sha == fixedIn).Select(r => (DateTimeOffset?)r.SeenAt).FirstOrDefaultAsync(ct) ?? now : now;
        await db.Problems.Where(p => p.Id == id).ExecuteUpdateAsync(u => u.SetProperty(p => p.Status, status).SetProperty(p => p.FixedFrom, from)
            .SetProperty(p => p.FixedAt, status == ProblemStatus.Open ? null : now).SetProperty(p => p.ReopenedAt, (DateTimeOffset?)null), ct);
    }

    /// <summary>Old reports go, and problems that have none left.</summary>
    internal static async Task Prune(KartDb db, KartSettings s, DateTimeOffset now, CancellationToken ct)
    {
        var old = now.AddDays(-s.ProblemKeepDays);
        await db.ProblemReports.Where(r => r.ReceivedAt < old).ExecuteDeleteAsync(ct);
        await db.Problems.Where(p => p.CreatedAt < old && !db.ProblemReports.Any(r => r.ProblemId == p.Id)).ExecuteDeleteAsync(ct);
    }

    /// <summary>The state as one word for /healthz, at most a minute old.</summary>
    public sealed class Word(IServiceScopeFactory scopes)
    {
        ProblemState? _state;
        long _at;
        public async Task<string?> GetAsync()
        {
            long now = Environment.TickCount64;
            if (_state == null || now - _at > 60_000)
            {
                _at = now;
                try { using var scope = scopes.CreateScope(); _state = (await scope.ServiceProvider.GetRequiredService<ProblemBook>().StateAsync()).State; }
                catch (Exception e) when (e is Npgsql.NpgsqlException or InvalidOperationException or TimeoutException) { _state = null; }
            }
            return _state is { } s ? JsonNamingPolicy.CamelCase.ConvertName(s.ToString()) : null;
        }
    }
}
