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
    public DateTimeOffset? FixedFrom { get; set; }
    public DateTimeOffset? FixedAt { get; set; }
    public DateTimeOffset? ReopenedAt { get; set; }
    public int Times { get; set; }
    public int People { get; set; }
    public int Visits { get; set; }
    public int InRace { get; set; }
    /// <summary>How often the game was on a TV when it happened.</summary>
    public int OnTv { get; set; }
    /// <summary>Since it was first seen at all, and not only in the span.</summary>
    public DateTimeOffset First { get; set; }
    public DateTimeOffset Last { get; set; }
    /// <summary>When the first report of it arrived: a crash is told by the next start, which can be days later.</summary>
    public DateTimeOffset Arrived { get; set; }
    public string[] Builds { get; set; } = [];
    public string[] Devices { get; set; } = [];
    public string[] Systems { get; set; } = [];
    public string[] On { get; set; } = [];
    public string[] Tracks { get; set; } = [];
    public string[] Editions { get; set; } = [];
    /// <summary>How often on each of the span's last twelve stretches.</summary>
    public int[] Trend { get; set; } = [];
}

public sealed class VersionRow
{
    public string Build { get; set; } = "";
    public DateTimeOffset? Live { get; set; }
    public int Visits { get; set; }
    public int CrashedVisits { get; set; }
    public int CrashedPeople { get; set; }
    public int Races { get; set; }
    public int CrashedRaces { get; set; }
    public int Vanished { get; set; }
    public int VanishedPeople { get; set; }
    public double? CrashFreeVisits => Visits == 0 ? null : Math.Max(0, 1 - (double)CrashedVisits / Visits);
    public double? CrashFreeRaces => Races == 0 ? null : Math.Max(0, 1 - (double)CrashedRaces / Races);
}

public sealed class ReportRow
{
    public long Id { get; set; }
    public Guid? VisitId { get; set; }
    public Guid? Person { get; set; }
    public Guid? PlayerId { get; set; }
    public DateTimeOffset At { get; set; }
    public DateTimeOffset ReceivedAt { get; set; }
    public string? Build { get; set; }
    public string? AppVersion { get; set; }
    public string? Edition { get; set; }
    public string? On { get; set; }
    public string? Device { get; set; }
    public string? Model { get; set; }
    public string? System { get; set; }
    public string? City { get; set; }
    public string? Country { get; set; }
    public string? Sure { get; set; }
    public string? Track { get; set; }
    public bool Online { get; set; }
    public bool InRace { get; set; }
    public string? Message { get; set; }
    public string? Stack { get; set; }
    public string Props { get; set; } = "{}";
    /// <summary>For a picture that was lost: whether the visit got it back.</summary>
    public bool CameBack { get; set; }
    /// <summary>For a broken race connection, the time in seconds reported at the next welcome.</summary>
    public string? ReconnectedAfter { get; set; }
}

/// <summary>Something the host's watch would say, and the problem it is about where it is about one.</summary>
public sealed record Alarm(string Text, long? Problem = null)
{
    /// <summary>With the problem's number, for where there is nothing to click.</summary>
    public override string ToString() => Problem is long id ? $"{Text}, problem {id}" : Text;
}

/// <param name="Alarms">What is wrong right now, whatever span is looked at. Why says the same as text, for the command.</param>
/// <param name="Judged">The last so many days that the two rates were taken from: 1, or 7 while a day has too few visits.</param>
public sealed record ProblemOverview(ProblemState State, string[] Why, [property: System.Text.Json.Serialization.JsonIgnore] IReadOnlyList<Alarm> Alarms, int Judged, VersionRow Now, VersionRow Before, List<VersionRow> Versions, List<ProblemRow> Problems, string? Live);
public sealed record ProblemDetail(ProblemRow Problem, List<ReportRow> Reports);

/// <summary>Everything that is asked of the problems, for the admin's pages, the command, and the host's watch: the same
/// figures in all of them. People are counted in one place, the view problem_facts.</summary>
public sealed class ProblemBook(KartDb db, SettingsService settings, ReleaseWatch releases)
{
    public async Task<ProblemOverview> OverviewAsync(ProblemSpan span, bool all = false, CancellationToken ct = default)
    {
        await Analytics.SamePerson.CatchUpAsync(db);   // an alarm asks how many people it was
        var now = await RatesAsync(span, 0, ct);
        var rows = await RowsAsync(span, all, null, ct);
        var (state, alarms, judged) = await StateAsync(span.Tests, ct);
        // nothing to compare with while the span before began before anything was recorded
        var first = await db.AnalyticsVisits.Where(v => v.Automated == span.Tests).MinAsync(v => (DateTimeOffset?)v.StartedAt, ct);
        var before = first <= DateTimeOffset.UtcNow.AddDays(-2 * span.Days) ? await RatesAsync(span, 1, ct) : new();
        return new(state, [.. alarms.Select(a => a.ToString())], alarms, judged, now, before, await VersionsAsync(span, ct), rows, releases.Current);
    }

    public async Task<ProblemDetail?> OneAsync(long id, ProblemSpan span, int most = 50, CancellationToken ct = default)
    {
        // however long ago: the page of one problem is about all of it
        var row = (await RowsAsync(span with { Days = 3650 }, true, id, ct)).FirstOrDefault();
        if (row == null) return null;
        // Only the next matching event can close a gap. Another loss starts a new one.
        var kind = Kind(row);
        var reports = await db.Database.SqlQuery<ReportRow>($"""
            SELECT f.id AS "Id", f.visit_id AS "VisitId", f.person AS "Person", f.player_id AS "PlayerId", f.at AS "At", f.received_at AS "ReceivedAt", f.build AS "Build", f.app_version || coalesce(' (' || (SELECT v.context->>'app_build' FROM analytics_visits v WHERE v.id = f.visit_id) || ')', '') AS "AppVersion", f.edition AS "Edition",
                   f.on_what AS "On", f.device AS "Device", f.model AS "Model", f.system AS "System", f.city AS "City", f.country AS "Country", f.sure AS "Sure", f.track AS "Track", f.online AS "Online", f.in_race AS "InRace", f.message AS "Message", f.stack AS "Stack", f.props::text AS "Props",
                   (SELECT e.name = 'gl_back' FROM analytics_events e
                    WHERE {kind == ProblemKind.Picture} AND e.visit_id = f.visit_id AND e.seq > f.seq
                      AND e.name IN ('gl_back', 'gl_lost') ORDER BY e.seq LIMIT 1) IS TRUE AS "CameBack",
                   (SELECT CASE WHEN e.name = 'online_back' THEN e.props->>'after' END FROM analytics_events e
                    WHERE {kind == ProblemKind.Online} AND e.visit_id = f.visit_id AND e.seq > f.seq
                      AND e.name IN ('online_back', 'online_lost', 'online_connect') ORDER BY e.seq LIMIT 1) AS "ReconnectedAfter"
            FROM problem_facts f WHERE f.problem_id = {id} AND f.automated = {span.Tests} ORDER BY f.at DESC LIMIT {most}
            """).ToListAsync(ct);
        return new(row, reports);
    }

    async Task<List<ProblemRow>> RowsAsync(ProblemSpan span, bool all, long? id, CancellationToken ct)
    {
        var until = DateTimeOffset.UtcNow;
        var since = until.AddDays(-span.Days);
        double stretch = span.Days * 86400.0 / 12;
        var rows = await db.Database.SqlQuery<ProblemRow>($"""
            SELECT p.id AS "Id", p.kind AS "Kind", p.title AS "Title", p.place AS "Place", p.status AS "Status", p.fixed_from AS "FixedFrom", p.fixed_at AS "FixedAt", p.reopened_at AS "ReopenedAt",
              x.times AS "Times", x.people AS "People", x.visits AS "Visits", x.in_race AS "InRace", x.on_tv AS "OnTv", a.first AS "First", x.last AS "Last", a.arrived AS "Arrived",
              x.builds AS "Builds", x.devices AS "Devices", x.systems AS "Systems", x.on_what AS "On", x.tracks AS "Tracks", x.editions AS "Editions",
              ARRAY(SELECT count(f.id)::int FROM generate_series(0, 11) AS g(n) LEFT JOIN problem_facts f ON f.problem_id = p.id AND f.automated = {span.Tests} AND f.at >= {since} AND least(11, floor(extract(epoch FROM f.at - {since}) / {stretch}))::int = g.n GROUP BY g.n ORDER BY g.n) AS "Trend"
            FROM problems p
            JOIN LATERAL (
              SELECT count(*)::int AS times, count(DISTINCT coalesce(f.person::text, 'r' || f.id))::int AS people, count(DISTINCT f.visit_id)::int AS visits, count(*) FILTER (WHERE f.in_race)::int AS in_race, count(*) FILTER (WHERE coalesce(f.props->>'tv', 'false') <> 'false')::int AS on_tv, max(f.at) AS last,
                problem_most(array_agg(left(f.build, 7)), 6) AS builds, problem_most(array_agg(f.model), 6) AS devices, problem_most(array_agg(f.system), 6) AS systems, problem_most(array_agg(f.on_what), 6) AS on_what,
                problem_most(array_agg(f.track), 6) AS tracks, problem_most(array_agg(f.edition), 3) AS editions
              FROM problem_facts f WHERE f.problem_id = p.id AND f.automated = {span.Tests} AND f.at >= {since}
            ) x ON x.times > 0
            CROSS JOIN LATERAL (SELECT min(f.at) AS first, min(f.received_at) AS arrived FROM problem_facts f WHERE f.problem_id = p.id AND f.automated = {span.Tests}) a
            WHERE ({id}::bigint IS NULL OR p.id = {id}) AND ({all} OR p.status = 'Open')
            """).ToListAsync(ct);
        // what ends the game first, then whoever hits the most people
        return [.. rows.OrderBy(r => r.Status == nameof(ProblemStatus.Open) ? 0 : 1).ThenBy(r => Rank(Kind(r))).ThenByDescending(r => r.People).ThenByDescending(r => r.Last)];
    }

    public static ProblemKind Kind(ProblemRow r) => Enum.Parse<ProblemKind>(r.Kind);
    /// <summary>How much it spoils for a player, from 0.</summary>
    static int Rank(ProblemKind k) => k switch
    {
        ProblemKind.Crash or ProblemKind.Start => 0,
        ProblemKind.Late or ProblemKind.Error or ProblemKind.Shader or ProblemKind.Picture => 1,
        ProblemKind.File or ProblemKind.Online or ProblemKind.Refused or ProblemKind.Freeze or ProblemKind.App or ProblemKind.Tv => 2,
        ProblemKind.Vanished => 3,
        _ => throw new ArgumentOutOfRangeException(nameof(k)),
    };

    sealed class Counted { public string? Build { get; set; } public DateTimeOffset? Live { get; set; } public int Visits { get; set; } public int Crashed { get; set; } public int CrashedPeople { get; set; } public int Races { get; set; } public int CrashedRaces { get; set; } public int Vanished { get; set; } public int VanishedPeople { get; set; } }

    /// <summary>Visits and races, and how many of them a crash ended. A race that died while it was being built never said it
    /// began, so it is added to the races here.</summary>
    Task<List<Counted>> CountAsync(DateTimeOffset since, DateTimeOffset until, bool tests, bool byBuild, CancellationToken ct) => db.Database.SqlQuery<Counted>($"""
        WITH v AS (
          SELECT v.id, v.person_id, CASE WHEN {byBuild} THEN v.build END AS build,
            EXISTS (SELECT 1 FROM problem_reports r JOIN problems p ON p.id = r.problem_id WHERE r.visit_id = v.id AND p.kind = 'Crash' AND r.sure IN ('certain', 'likely')) AS crashed,
            EXISTS (SELECT 1 FROM problem_reports r JOIN problems p ON p.id = r.problem_id WHERE r.visit_id = v.id AND p.kind = 'Vanished') AS vanished,
            (SELECT count(*) FROM analytics_events e WHERE e.visit_id = v.id AND e.name = 'race_start')::int AS started,
            (SELECT count(*) FROM problem_reports r JOIN problems p ON p.id = r.problem_id WHERE r.visit_id = v.id AND p.kind = 'Crash' AND r.sure IN ('certain', 'likely') AND r.in_race)::int AS race_crashes,
            (SELECT count(*) FROM problem_reports r JOIN problems p ON p.id = r.problem_id WHERE r.visit_id = v.id AND p.kind = 'Crash' AND r.sure IN ('certain', 'likely') AND r.props->>'doing' = 'building')::int AS unborn
          FROM analytics_visits v WHERE v.opened AND v.automated = {tests} AND v.started_at >= {since} AND v.started_at < {until})
        SELECT v.build AS "Build", (SELECT s.seen_at FROM site_releases s WHERE s.sha = v.build) AS "Live", count(*)::int AS "Visits", count(*) FILTER (WHERE v.crashed)::int AS "Crashed", count(DISTINCT v.person_id) FILTER (WHERE v.crashed)::int AS "CrashedPeople",
          coalesce(sum(v.started + v.unborn), 0)::int AS "Races", coalesce(sum(v.race_crashes), 0)::int AS "CrashedRaces", count(*) FILTER (WHERE v.vanished)::int AS "Vanished", count(DISTINCT v.person_id) FILTER (WHERE v.vanished)::int AS "VanishedPeople"
        FROM v GROUP BY v.build
        """).ToListAsync(ct);

    static VersionRow Row(Counted c) => new() { Build = c.Build ?? "", Live = c.Live, Visits = c.Visits, CrashedVisits = c.Crashed, CrashedPeople = c.CrashedPeople, Races = c.Races, CrashedRaces = c.CrashedRaces, Vanished = c.Vanished, VanishedPeople = c.VanishedPeople };

    /// <param name="ago">0 for the span itself, 1 for the one before it.</param>
    async Task<VersionRow> RatesAsync(ProblemSpan span, int ago, CancellationToken ct)
    {
        var until = DateTimeOffset.UtcNow.AddDays(-span.Days * ago);
        return (await CountAsync(until.AddDays(-span.Days), until, span.Tests, false, ct)).Select(Row).FirstOrDefault() ?? new();
    }

    async Task<List<VersionRow>> VersionsAsync(ProblemSpan span, CancellationToken ct) =>
        [.. (await CountAsync(DateTimeOffset.UtcNow.AddDays(-span.Days), DateTimeOffset.UtcNow, span.Tests, true, ct)).Select(Row).OrderByDescending(v => v.Live ?? DateTimeOffset.MinValue).ThenByDescending(v => v.Visits).Take(12)];

    /// <summary>Is anything wrong right now, by the limits in the settings: crashes and vanished visits by the last 24 hours, or by the
    /// last 7 days while a day has too few visits to judge. A rate alone is no alarm, since one crash in 20 visits is over any
    /// limit: it takes several visits, by more than one person.</summary>
    public async Task<(ProblemState State, IReadOnlyList<Alarm> Why, int Judged)> StateAsync(bool tests = false, CancellationToken ct = default)
    {
        var s = settings.Current;
        var now = DateTimeOffset.UtcNow;
        var state = ProblemState.Ok;
        var why = new List<Alarm>();
        void Say(ProblemState to, Alarm alarm) { if (to < state) state = to; why.Add(alarm); }
        async Task<VersionRow> Last(int days) => (await CountAsync(now.AddDays(-days), now, tests, false, ct)).Select(Row).FirstOrDefault() ?? new();
        int judged = 1;
        var seen = await Last(judged);
        if (seen.Visits < s.ProblemMinVisits) seen = await Last(judged = 7);
        string P(double share) => (100 * share).ToString("0.#", System.Globalization.CultureInfo.InvariantCulture) + "%";
        string window = judged == 1 ? "24 hours" : $"{judged} days";
        bool Enough(int visits, int people) => seen.Visits >= s.ProblemMinVisits && visits >= s.ProblemMinHitVisits && people >= s.ProblemMinHitPeople;
        if (Enough(seen.CrashedVisits, seen.CrashedPeople) && seen.CrashFreeVisits * 100 < s.ProblemCrashFreePercent)
            Say(ProblemState.Crashing, new($"{seen.CrashedVisits} of {seen.Visits} visits in the last {window} crashed, for {People(seen.CrashedPeople)}. {P(seen.CrashFreeVisits!.Value)} were free of crashes, and the limit is {P(s.ProblemCrashFreePercent / 100)}."));
        if (Enough(seen.Vanished, seen.VanishedPeople) && 100.0 * seen.Vanished / seen.Visits > s.ProblemVanishedPercent)
            Say(ProblemState.Vanishing, new($"{seen.Vanished} of {seen.Visits} visits in the last {window} ended without a word, for {People(seen.VanishedPeople)}. That is {P((double)seen.Vanished / seen.Visits)}, and the limit is {P(s.ProblemVanishedPercent / 100)}."));
        foreach (var p in await RowsAsync(new(30, tests), false, null, ct))
        {
            // a crash that is counted in the alarm above needs no second one
            if (Kind(p) == ProblemKind.Vanished || Kind(p) == ProblemKind.Crash && state == ProblemState.Crashing || p.People < s.ProblemNewPeople) continue;
            var since = p.ReopenedAt ?? p.Arrived;
            if ((now - since).TotalHours > s.ProblemNewHours) continue;
            Say(ProblemState.New, new((p.ReopenedAt != null ? "Back after it was fixed: " : "New: ") + p.Title + (p.Place is { Length: > 0 } place ? $" ({place})" : "") + $", {People(p.People)}", p.Id));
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
    public Task<List<SiteRelease>> ReleasesAsync(int most = 8) => db.SiteReleases.AsNoTracking().OrderByDescending(r => r.SeenAt).Take(most).ToListAsync();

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
