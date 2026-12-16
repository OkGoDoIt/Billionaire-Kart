using System.Globalization;
using System.Text.RegularExpressions;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Pages.Admin;

/// <summary>How the admin calls someone: their online name, or where they play from.</summary>
public static class Who
{
    public static string Name(Player? player, string? city, string? country) =>
        player != null ? Fmt.Handle(player.HandleTitle, player.HandleNumber) : city != null ? $"Someone in {city}" : country is { Length: 2 } ? $"Someone in {Countries.Name(country)}" : "Someone";

    /// <summary>Tells two people in one city apart: the first letters of the random id their browser keeps.</summary>
    public static string Code(Guid visitor) => visitor.ToString("N")[..5].ToUpperInvariant();
    public static string Link(Guid visitor) => "/admin/analytics/person?id=" + visitor;
}

/// <summary>The Analytics page's People, Journeys, and Devices sections.</summary>
public sealed partial class AnalyticsModel
{
    public const int PeoplePerPage = 50, MostSteps = 8;

    // ---- People ----

    public List<PersonRow> PeopleRows { get; private set; } = [];
    public Dictionary<Guid, Player> PlayersById { get; private set; } = [];
    public string Order { get; private set; } = "last";
    public int PageNumber { get; private set; } = 1;
    public int PeopleTotal => PeopleRows.Count > 0 ? PeopleRows[0].Total : 0;
    /// <summary>Set when the list is the people a funnel lost at one step.</summary>
    public int? Stopped { get; private set; }

    async Task LoadPeople()
    {
        ReadSteps();
        Order = Request.Query["order"].ToString() is { } o && Slice.PeopleOrders.ContainsKey(o) ? o : "last";
        PageNumber = int.TryParse(Request.Query["p"], out int n) ? Math.Clamp(n, 1, 10000) : 1;
        if (int.TryParse(Request.Query["stopped"], out int s) && s >= 0 && s < FunnelSteps.Count - 1) Stopped = s;
        PeopleRows = await Slice.People(db, Order, (PageNumber - 1) * PeoplePerPage, PeoplePerPage, Stopped is int at ? (FunnelSteps, ByPerson, at) : null);
        var ids = PeopleRows.Select(p => p.PlayerId).OfType<Guid>().ToList();
        PlayersById = await db.Players.AsNoTracking().Where(p => ids.Contains(p.Id)).ToDictionaryAsync(p => p.Id);
    }

    public string PeopleLink(string? order = null, int page = 1) => JourneyLink("people", steps: Stopped != null ? FunnelSteps.Select(m => m.Key) : null, more: [("order", order ?? Order), ("p", page > 1 ? page.ToString(CultureInfo.InvariantCulture) : null), ("stopped", Stopped?.ToString(CultureInfo.InvariantCulture))]);

    // ---- Journeys ----

    public List<Moment> FunnelSteps { get; private set; } = [];
    /// <summary>The funnel follows people over time; otherwise it looks within one visit.</summary>
    public bool ByPerson { get; private set; }
    public Dimension? Compare { get; private set; }
    /// <summary>A step's name in its funnel: the second time the same one comes, it says so.</summary>
    public string StepName(int i) => FunnelSteps[i].Label + (FunnelSteps.Take(i).Contains(FunnelSteps[i]) ? ", again" : "");
    public sealed record StepRow(Moment Step, int N, double? Seconds);
    public List<StepRow> FunnelRows { get; private set; } = [];
    public List<(string Value, int[] N)> CompareRows { get; private set; } = [];
    /// <summary>What a funnel can be compared by: things about the visit, where it makes sense to.</summary>
    public static readonly IReadOnlyList<Dimension> Comparable = new[] { "device", "system", "arrived", "from", "country", "visitor", "connection", "browser", "installed", "language" }.Select(k => Dimension.ByKey[k]).ToList();

    public string PathStart { get; private set; } = "";
    public List<string> Path { get; private set; } = [];
    public List<Cut> Next { get; private set; } = [];
    public List<Cut> Starts { get; private set; } = [];

    [GeneratedRegex("^[a-zA-Z:_-]{1,50}$")]
    private static partial Regex PathPart();

    void ReadSteps()
    {
        FunnelSteps = Request.Query["step"].Where(s => s != null && Moment.ByKey.ContainsKey(s)).Select(s => Moment.ByKey[s!]).Take(MostSteps).ToList();
        ByPerson = Request.Query["per"] == "person";
        if (FunnelSteps.Count < 2) { FunnelSteps = Moment.Ready[0].Steps.Split(',').Select(s => Moment.ByKey[s]).ToList(); ByPerson = Moment.Ready[0].People; }
        if (FunnelSteps.Any(m => m.Key == Moment.Returned)) ByPerson = true;   // another day is another visit
        Compare = Comparable.FirstOrDefault(d => d.Key == Request.Query["compare"] && !Filters.ContainsKey(d.Key));
    }

    async Task LoadJourneys()
    {
        ReadSteps();
        var rows = await Slice.FunnelSteps(db, FunnelSteps, ByPerson);
        FunnelRows = FunnelSteps.Select((m, i) => rows.FirstOrDefault(r => r.K == i.ToString(CultureInfo.InvariantCulture)) is { } r ? new StepRow(m, r.Count, i == 0 ? null : r.A) : new StepRow(m, 0, null)).ToList();
        if (Compare != null)
            CompareRows = (await Slice.FunnelSteps(db, FunnelSteps, ByPerson, Compare)).GroupBy(r => r.K2)
                .Select(g => (g.Key, N: Enumerable.Range(0, FunnelSteps.Count).Select(i => g.FirstOrDefault(r => r.K == i.ToString(CultureInfo.InvariantCulture))?.Count ?? 0).ToArray()))
                .OrderByDescending(r => r.N[0]).Take(12).ToList();

        Starts = await Slice.PathStarts(db);
        PathStart = Request.Query["start"].ToString() is { Length: > 0 } s && PathPart().IsMatch(s) ? s : "";
        Path = Request.Query["path"].Where(p => p != null && PathPart().IsMatch(p)).Select(p => p!).Take(12).ToList();
        if (PathStart.Length > 0 && (Path.Count == 0 || Path[0] != PathStart)) Path = [PathStart];
        Next = await Slice.NextSteps(db, PathStart, Path);
    }

    /// <summary>The widest loss between two steps, for marking it.</summary>
    public int WorstLoss => FunnelRows.Count < 2 ? 0 : Enumerable.Range(1, FunnelRows.Count - 1).MaxBy(i => FunnelRows[i - 1].N > 0 ? 1 - (double)FunnelRows[i].N / FunnelRows[i - 1].N : 0);

    public string JourneyLink(string view = "journeys", IEnumerable<string>? steps = null, bool? people = null, IEnumerable<string>? path = null, string? start = null, (string Key, string? Value)[]? more = null)
    {
        var q = new List<KeyValuePair<string, string?>> { new("days", Days.ToString(CultureInfo.InvariantCulture)), new("view", view) };
        foreach (var (k, v) in Filters.OrderBy(f => f.Key)) q.Add(new(k, v));
        if (steps != null) { foreach (var s in steps) q.Add(new("step", s)); if (people ?? ByPerson) q.Add(new("per", "person")); }
        if (view == "journeys" && Compare != null) q.Add(new("compare", Compare.Key));
        if (start is { Length: > 0 }) q.Add(new("start", start));
        foreach (var p in path ?? []) q.Add(new("path", p));
        foreach (var (k, v) in more ?? []) if (v != null) q.Add(new(k, v));
        return "/admin/analytics" + QueryString.Create(q);
    }

    public static string PathName(string key) => key switch
    {
        "" => "Left", "front" => "The front page", "race" => "A race", "end:quit" => "Quit the race", "end:restart" => "Restarted the race", "room" => "Got into a room", "share" => "Tapped Share",
        "invite" => "Sent a room link", "installed" => "Installed the game", _ when key.StartsWith("screen:", StringComparison.Ordinal) => Capital(Story.ScreenName(key[7..])), _ => Title(key),
    };
    static string Capital(string s) => s.Length == 0 ? s : char.ToUpperInvariant(s[0]) + s[1..];

    // ---- Devices ----

    public Dictionary<string, List<Figures>> DeviceCuts { get; } = [];
    public List<Cut> ModelSpeed { get; private set; } = [];
    public List<Cut> AppEnds { get; private set; } = [];
    public List<Cut> AppVersions { get; private set; } = [];

    async Task LoadDevices()
    {
        foreach (var key in new[] { "device", "model", "os", "connection", "provider", "browser", "app", "store" }) DeviceCuts[key] = await Slice.By(db, Dimension.ByKey[key]);
        ModelSpeed = await Slice.ModelSpeed(db);
        AppEnds = await Slice.AppEnds(db);
        AppVersions = await Slice.AppVersions(db);
    }
}

/// <summary>Everything one person has done: how they first arrived, every visit since, and how their racing goes. A person
/// is one browser, or every browser that carries the same online player.</summary>
public sealed class AnalyticsPersonModel(KartDb db, Settings.SettingsService settings) : PageModel
{
    public const int VisitsPerPage = 25;
    const int MostRaces = 2000;

    public sealed class RaceRow
    {
        public Guid VisitId { get; set; }
        public DateTimeOffset At { get; set; }
        public string? Track { get; set; }
        public string Mode { get; set; } = "";
        public string Online { get; set; } = "";
        public string? Cc { get; set; }
        public string? Level { get; set; }
        public string? Racer { get; set; }
        public string? Controls { get; set; }
        public string Outcome { get; set; } = "";
        public double? Place { get; set; }
        public double? Seconds { get; set; }
        public double? Fps { get; set; }
        public bool Placed => Outcome == "finished" && Mode != "timetrial" && Place is >= 1 and <= 8;
    }
    public sealed record VisitStory(AnalyticsVisit Visit, TimeSpan? Since, List<StoryLine> Lines, int Races, int Wins);
    public sealed record TrackRow(string Track, int Races, int Finished, int Wins, double? Place, double? Best, int Quit, DateTimeOffset Last);
    public sealed record Form(string Label, int Races, double? Finished, double? Won, double? Place);
    public sealed record Link(Guid Visitor, string Name, string How);

    public Guid Visitor { get; private set; }
    public int Browsers { get; private set; }
    public Player? Player { get; private set; }
    public List<AnalyticsVisit> Visits { get; private set; } = [];
    public List<VisitStory> Stories { get; private set; } = [];
    public List<RaceRow> Races { get; private set; } = [];
    public List<TrackRow> Tracks { get; private set; } = [];
    public List<Form> Forms { get; private set; } = [];
    public List<Share> Shares { get; private set; } = [];
    public Link? BroughtBy { get; private set; }
    public List<Link> Brought { get; private set; } = [];
    public int PageNumber { get; private set; } = 1;
    public int Pages => Math.Max(1, (int)Math.Ceiling(Visits.Count / (double)VisitsPerPage));

    public AnalyticsVisit First => Visits[^1];
    public AnalyticsVisit Latest => Visits[0];
    public AnalyticsVisit? Placed => Visits.FirstOrDefault(v => v.City != null) ?? Visits.FirstOrDefault(v => v.Country != null);
    public string Name => Who.Name(Player, Placed?.City, Placed?.Country);
    public int Seconds => Visits.Sum(v => v.ActiveSeconds);
    public int DaysPlayed => Visits.Where(v => v.Opened).Select(v => Local(v, v.StartedAt).Date).Distinct().Count();
    public IEnumerable<RaceRow> PlacedRaces => Races.Where(r => r.Placed);
    public long Valuation => Player is { } p ? settings.Current.Valuation(p.Mu, p.Sigma) : 0;
    public string? Favorite(Func<RaceRow, string?> what) => Races.Select(what).Where(x => !string.IsNullOrEmpty(x)).GroupBy(x => x).MaxBy(g => g.Count())?.Key;

    /// <summary>A time on the visitor's own clock, where their device said what it was.</summary>
    public static DateTime Local(AnalyticsVisit v, DateTimeOffset t)
    {
        using var doc = System.Text.Json.JsonDocument.Parse(v.Context);
        int minutes = doc.RootElement.TryGetProperty("tzo", out var o) && o.ValueKind == System.Text.Json.JsonValueKind.Number && o.TryGetInt32(out int m) && Math.Abs(m) <= 840 ? m : 0;
        return t.UtcDateTime.AddMinutes(minutes);
    }
    public static string Ago(TimeSpan gap) => gap.TotalMinutes < 60 ? $"{Math.Max(1, (int)gap.TotalMinutes)} min later" : gap.TotalHours < 24 ? $"{(int)gap.TotalHours} h later" : gap.TotalDays < 2 ? "1 day later" : $"{(int)gap.TotalDays} days later";

    /// <summary>Minutes played on each of the last <paramref name="days"/> days, oldest first.</summary>
    public List<(DateTime Day, int Minutes, int Visits)> Calendar(int days)
    {
        var by = Visits.Where(v => v.Opened).GroupBy(v => Local(v, v.StartedAt).Date).ToDictionary(g => g.Key, g => (Minutes: (int)Math.Ceiling(g.Sum(v => v.ActiveSeconds) / 60.0), Visits: g.Count()));
        var today = DateTime.UtcNow.Date;
        return Enumerable.Range(0, days).Select(i => today.AddDays(i - days + 1)).Select(d => (d, by.GetValueOrDefault(d).Minutes, by.GetValueOrDefault(d).Visits)).ToList();
    }

    public async Task<Microsoft.AspNetCore.Mvc.IActionResult> OnGetAsync(Guid? id, Guid? player, [Microsoft.AspNetCore.Mvc.FromQuery(Name = "p")] int pageNumber = 1)
    {
        // the player the browser carries now; then every browser that carries that player
        var pid = player ?? (id is Guid browser ? await db.AnalyticsVisits.Where(x => x.VisitorId == browser && x.PlayerId != null).OrderByDescending(x => x.StartedAt).Select(x => x.PlayerId).FirstOrDefaultAsync() : null);
        var visitors = pid is Guid p ? await db.AnalyticsVisits.Where(x => x.PlayerId == p).Select(x => x.VisitorId).Distinct().Take(50).ToListAsync() : [];
        if (id is Guid own && !visitors.Contains(own)) visitors.Add(own);
        Visits = await db.AnalyticsVisits.AsNoTracking().Where(x => visitors.Contains(x.VisitorId)).OrderByDescending(x => x.StartedAt).Take(1000).ToListAsync();
        if (Visits.Count == 0) return NotFound();
        Visitor = id ?? Visits[0].VisitorId;
        Browsers = visitors.Count;
        if (pid is Guid online) Player = await db.Players.AsNoTracking().FirstOrDefaultAsync(x => x.Id == online);

        var ids = visitors.ToArray();
        Races = await db.Database.SqlQuery<RaceRow>($"""
            SELECT r.visit_id AS "VisitId", r.at AS "At", r.track AS "Track", r.mode AS "Mode", r.online AS "Online", r.cc AS "Cc", r.level AS "Level", r.racer AS "Racer", r.controls AS "Controls",
                   r.outcome AS "Outcome", r.place AS "Place", r.seconds AS "Seconds", r.fps AS "Fps"
            FROM analytics_races r WHERE r.visitor_id = ANY({ids}) ORDER BY r.at DESC LIMIT {MostRaces}
            """).ToListAsync();
        Races.Reverse();   // oldest first
        Tracks = Races.Where(r => !string.IsNullOrEmpty(r.Track)).GroupBy(r => r.Track!).Select(g => new TrackRow(g.Key, g.Count(), g.Count(r => r.Outcome == "finished"), g.Count(r => r.Placed && r.Place == 1),
            g.Where(r => r.Placed).Average(r => r.Place), g.Where(r => r.Outcome == "finished").Min(r => r.Seconds), g.Count(r => r.Outcome == "quit"), g.Max(r => r.At))).OrderByDescending(t => t.Races).ThenByDescending(t => t.Last).ToList();
        // are they getting better: the first stretch of races beside the latest, once there are enough to say
        int part = Math.Min(20, Races.Count / 2);
        if (part >= 3) Forms = [FormOf($"First {part}", Races.Take(part).ToList()), FormOf($"Latest {part}", Races.TakeLast(part).ToList())];

        PageNumber = Math.Clamp(pageNumber, 1, Pages);
        var shown = Visits.Skip((PageNumber - 1) * VisitsPerPage).Take(VisitsPerPage).ToList();
        var shownIds = shown.Select(x => x.Id).ToList();
        var events = (await db.AnalyticsEvents.AsNoTracking().Where(e => shownIds.Contains(e.VisitId) && e.Name != "lap").OrderBy(e => e.Seq).ToListAsync()).ToLookup(e => e.VisitId);
        var raced = Races.ToLookup(r => r.VisitId);
        Stories = shown.Select(x =>
        {
            int at = Visits.IndexOf(x);
            TimeSpan? since = at + 1 < Visits.Count ? x.StartedAt - Visits[at + 1].LastSeenAt : null;
            return new VisitStory(x, since, Story.Tell(events[x.Id].ToList(), x.StartedAt), raced[x.Id].Count(), raced[x.Id].Count(r => r.Placed && r.Place == 1));
        }).ToList();

        if (Player != null) Shares = await db.Shares.AsNoTracking().Where(s => s.PlayerId == Player.Id).OrderByDescending(s => s.CreatedAt).Take(12)
            .Select(s => new Share { Id = s.Id, TrackId = s.TrackId, CupId = s.CupId, Title = s.Title, CreatedAt = s.CreatedAt, Rank = s.Rank }).ToListAsync();
        await LoadLinks(ids);
        return Page();
    }

    static Form FormOf(string label, List<RaceRow> races)
    {
        var placed = races.Where(r => r.Placed).ToList();
        return new(label, races.Count, races.Count(r => r.Outcome == "finished") / (double)races.Count, placed.Count > 0 ? placed.Count(r => r.Place == 1) / (double)placed.Count : null, placed.Count > 0 ? placed.Average(r => r.Place) : null);
    }

    sealed class Tie { public Guid Visitor { get; set; } public Guid? PlayerId { get; set; } public string? City { get; set; } public string? Country { get; set; } public string How { get; set; } = ""; }

    /// <summary>Who sent the link this person first came by, and who came by theirs: shared results by the link's id, rooms by their code around the same days.</summary>
    async Task LoadLinks(Guid[] ids)
    {
        var first = First.Id;
        var by = await db.Database.SqlQuery<Tie>($"""
            SELECT e.visitor_id AS "Visitor", s.player_id AS "PlayerId", s.city AS "City", s.country AS "Country", CASE WHEN e.name = 'share' THEN 'share' ELSE 'room' END AS "How"
            FROM analytics_visits v
            JOIN analytics_events e ON (e.name = 'share' AND v.context->>'share' <> '' AND e.props->>'id' = v.context->>'share')
                                    OR (e.name IN ('invite', 'room_enter') AND v.context->>'room' <> '' AND e.props->>'room' = v.context->>'room' AND e.at BETWEEN v.started_at - interval '3 days' AND v.started_at + interval '5 minutes')
            JOIN analytics_visits s ON s.id = e.visit_id
            WHERE v.id = {first} AND NOT (e.visitor_id = ANY({ids})) ORDER BY e.name, e.at LIMIT 1
            """).ToListAsync();
        var brought = await db.Database.SqlQuery<Tie>($"""
            WITH mine AS (SELECT DISTINCT e.name, CASE WHEN e.name = 'share' THEN e.props->>'id' ELSE e.props->>'room' END AS key, e.at FROM analytics_events e
                          WHERE e.visitor_id = ANY({ids}) AND e.name IN ('share', 'invite')),
                 f AS (SELECT DISTINCT ON (v.visitor_id) v.visitor_id, v.player_id, v.city, v.country, v.context, v.started_at FROM analytics_visits v
                       WHERE NOT v.automated AND (v.context->>'share' <> '' OR v.context->>'room' <> '') AND NOT (v.visitor_id = ANY({ids})) ORDER BY v.visitor_id, v.started_at)
            SELECT DISTINCT ON (f.visitor_id) f.visitor_id AS "Visitor", f.player_id AS "PlayerId", f.city AS "City", f.country AS "Country", CASE WHEN m.name = 'share' THEN 'share' ELSE 'room' END AS "How"
            FROM f JOIN mine m ON (m.name = 'share' AND m.key = f.context->>'share') OR (m.name = 'invite' AND m.key = f.context->>'room' AND f.started_at BETWEEN m.at - interval '5 minutes' AND m.at + interval '3 days')
            LIMIT 40
            """).ToListAsync();
        var players = by.Concat(brought).Select(t => t.PlayerId).OfType<Guid>().ToList();
        var known = await db.Players.AsNoTracking().Where(p => players.Contains(p.Id)).ToDictionaryAsync(p => p.Id);
        Link Of(Tie t) => new(t.Visitor, Who.Name(t.PlayerId is Guid g ? known.GetValueOrDefault(g) : null, t.City, t.Country), t.How);
        BroughtBy = by.Select(Of).FirstOrDefault();
        Brought = brought.Select(Of).ToList();
    }
}
