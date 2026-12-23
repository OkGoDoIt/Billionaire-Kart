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

    /// <summary>"a", "a and b", "a, b, and c".</summary>
    public static string List(IEnumerable<string> items) => items.ToList() switch { [] => "", [var a] => a, [var a, var b] => $"{a} and {b}", [.. var most, var last] => $"{string.Join(", ", most)}, and {last}" };
}

/// <summary>The Analytics page's People, Journeys, and Devices sections.</summary>
public sealed partial class AnalyticsModel
{
    public const int PeoplePerPage = 50, MostSteps = 8;

    // ---- People ----

    public List<PersonRow> PeopleRows { get; private set; } = [];
    public Dictionary<Guid, Player> PlayersById { get; private set; } = [];
    public NameBook Book { get; private set; } = new();
    /// <summary>Pairs that may be one person, for the admin to say.</summary>
    public List<Likeness> Alike { get; private set; } = [];

    public async Task<Microsoft.AspNetCore.Mvc.IActionResult> OnPostCombineAsync(Guid[] who) { await SamePerson.CombineAsync(db, who.Distinct().Take(100).ToList()); networks.Forget(); return Redirect(Back); }
    public async Task<Microsoft.AspNetCore.Mvc.IActionResult> OnPostApartAsync(Guid a, Guid b) { await SamePerson.ApartAsync(db, a, b); networks.Forget(); return Redirect(Back); }
    /// <summary>The same view again, without the handler's name.</summary>
    string Back => Request.Path + QueryString.Create(Here.Select(q => KeyValuePair.Create(q.Key, (string?)q.Value)));
    /// <summary>The address's own values, so that a button comes back to the same view.</summary>
    public Dictionary<string, string> Here => Request.Query.Where(q => q.Key != "handler" && q.Value.Count > 0).ToDictionary(q => q.Key, q => q.Key is "step" or "path" ? string.Join(',', q.Value.ToArray()) : q.Value[0] ?? "");

    public sealed record LeftOut(Guid Visitor, string What, string? City, DateTimeOffset Last);
    /// <summary>Everybody left out for one reason, with the latest of them: here to see what they are, and that nobody real is among them.</summary>
    public sealed record LeftGroup(string Name, string Known, int People, int Visits, int Raced, IReadOnlyList<LeftOut> Latest);
    public List<LeftGroup> Tests { get; private set; } = [];
    sealed record LeftRow(string Why, int People, int Visits, int Raced, Guid Visitor, string? Model, string? Device, string? Browser, string? City, DateTimeOffset Last);
    async Task<List<LeftGroup>> LoadLeftOut() => (await db.Database.SqlQuery<LeftRow>($"""
        WITH p AS (
          SELECT person_id, count(*) AS visits, (array_agg(id ORDER BY last_seen_at DESC))[1] AS latest,
                 CASE WHEN EXISTS (SELECT 1 FROM person_links l WHERE l.a = ANY(array_agg(v.visitor_id)) AND l.b = {Testing.Word} AND l.same) THEN {Testing.You} ELSE coalesce(max(left_out), '') END AS why,
                 bool_or(EXISTS (SELECT 1 FROM analytics_events e WHERE e.visit_id = v.id AND e.name = 'race_start')) AS raced
          FROM analytics_visits v WHERE automated AND started_at >= {Slice.From} AND started_at < {Slice.To} GROUP BY person_id),
        r AS (SELECT p.*, v.visitor_id, v.model, v.device, v.browser, v.city, v.last_seen_at, row_number() OVER (PARTITION BY why ORDER BY v.last_seen_at DESC) AS n,
                     count(*) OVER w AS people, sum(p.visits) OVER w AS all_visits, count(*) FILTER (WHERE p.raced) OVER w AS all_raced
              FROM p JOIN analytics_visits v ON v.id = p.latest WINDOW w AS (PARTITION BY why))
        SELECT why AS "Why", people::int AS "People", all_visits::int AS "Visits", all_raced::int AS "Raced", visitor_id AS "Visitor", model AS "Model", device AS "Device", browser AS "Browser", city AS "City", last_seen_at AS "Last"
        FROM r WHERE n <= 20 ORDER BY people DESC, why, n
        """).ToListAsync()).GroupBy(r => r.Why).Select(g =>
        {
            var (name, known) = Testing.Reasons.GetValueOrDefault(g.Key, Testing.Reasons[""]);
            var first = g.First();
            return new LeftGroup(name, known, first.People, first.Visits, first.Raced, g.Select(r => new LeftOut(r.Visitor, $"{r.Model ?? Dimension.ByKey["device"].NameOf(r.Device ?? "")}, {Dimension.ByKey["browser"].NameOf(r.Browser ?? "")}", r.City, r.Last)).ToList());
        }).ToList();

    /// <summary>Named people seen in this slice.</summary>
    public List<Node> Known { get; private set; } = [];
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
        Net = await Network.Load(db, Slice);
        PeopleRows = await Slice.People(db, Order, (PageNumber - 1) * PeoplePerPage, PeoplePerPage, Stopped is int at ? (FunnelSteps, ByPerson, at) : null);
        var ids = PeopleRows.Select(p => p.PlayerId).OfType<Guid>().ToList();
        PlayersById = await db.Players.AsNoTracking().Where(p => ids.Contains(p.Id)).ToDictionaryAsync(p => p.Id);
        Book = await NameBook.Load(db);
        if (Stopped == null && PageNumber == 1) Alike = await Likeness.Best(db, Net, 6);
        if (Stopped == null && PageNumber == 1 && Filters.Count == 0)
            Tests = await LoadLeftOut();
        Known = Net.People.Where(p => p.Shown.Mine).OrderByDescending(p => p.Last).ToList();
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
    public static readonly IReadOnlyList<Dimension> Comparable = Dimension.All.Where(d => !d.OfRace).OrderBy(d => d.Label).ToList();

    public string PathStart { get; private set; } = "";
    public List<string> Path { get; private set; } = [];
    public List<Cut> Next { get; private set; } = [];
    public List<Cut> Starts { get; private set; } = [];

    [GeneratedRegex("^[a-zA-Z:_-]{1,50}$")]
    private static partial Regex PathPart();

    void ReadSteps()
    {
        FunnelSteps = Request.Query["step"].Where(s => s != null && Moment.ByKey.ContainsKey(s)).Select(s => Moment.ByKey[s!]).Take(MostSteps).ToList();
        ByPerson = Request.Query["per"] != "visit";
        if (FunnelSteps.Count < 2) { FunnelSteps = Moment.Ready[0].Steps.Split(',').Select(s => Moment.ByKey[s]).ToList(); }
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
        Next = await Slice.NextSteps(db, PathStart, Path, ByPerson);
    }

    /// <summary>The widest loss between two steps, for marking it.</summary>
    public int WorstLoss => FunnelRows.Count < 2 ? 0 : Enumerable.Range(1, FunnelRows.Count - 1).MaxBy(i => FunnelRows[i - 1].N > 0 ? 1 - (double)FunnelRows[i].N / FunnelRows[i - 1].N : 0);

    public string JourneyLink(string view = "journeys", IEnumerable<string>? steps = null, bool? people = null, IEnumerable<string>? path = null, string? start = null, (string Key, string? Value)[]? more = null)
    {
        var q = new List<KeyValuePair<string, string?>> { new("days", Days.ToString(CultureInfo.InvariantCulture)), new("view", view) };
        foreach (var (k, v) in Filters.OrderBy(f => f.Key)) q.Add(new(k, v));
        q.AddRange(PivotState());
        if (view == "journeys") steps ??= FunnelSteps.Select(m => m.Key);
        if (steps != null)
        {
            foreach (var s in steps) q.Add(new("step", s));
            q.Add(new("per", (people ?? ByPerson) ? "person" : "visit"));
        }
        if (view == "journeys" && Compare != null) q.Add(new("compare", Compare.Key));
        if (start is { Length: > 0 }) q.Add(new("start", start));
        foreach (var p in path ?? []) q.Add(new("path", p));
        foreach (var (k, v) in more ?? []) if (v != null) q.Add(new(k, v));
        return "/admin/analytics" + QueryString.Create(q);
    }

    public static string PathName(string key) => key switch
    {
        "" => "No further step recorded", "front" => "The front page", "guide" => "A track guide", "game" => "Opened the game", "play" => "Pressed Play", "preview" => "Watched a track preview",
        "part:racers" => "Racer cards", "part:tracks" => "Track cards", "part:chaos" => "Items", "part:together" => "Multiplayer", "part:rich" => "Rich List", "part:end" => "Bottom of the front page",
        "directory" or "quiz" or "license" or "support" or "bench" or "tvguide" or "download" or "pad" => Entrance.Name(key), "race" => "A race", "end:quit" => "Quit the race", "end:restart" => "Restarted the race", "room" => "Got into a room", "share" => "Tapped Share",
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
/// is every browser and app known to be the same one's (SamePerson.cs).</summary>
public sealed class AnalyticsPersonModel(KartDb db, Settings.SettingsService settings, Networks networks, Rooms.RoomManager rooms, Web.PlayerEraser eraser) : PageModel
{
    public const int VisitsPerPage = 25;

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

    public Guid Visitor { get; private set; }
    public Player? Player { get; private set; }
    /// <summary>Names their other devices got when they went online on their own.</summary>
    public List<Player> OtherPlayers { get; private set; } = [];
    /// <summary>A ban is the person's, whichever record it was made on.</summary>
    public bool Banned => Player?.BannedAt != null || OtherPlayers.Any(p => p.BannedAt != null);
    public bool OnRichList => OtherPlayers.Prepend(Player).Any(p => p is { Races: > 0, BannedAt: null });
    /// <summary>What "Delete data" would take.</summary>
    public Web.PlayerEraser.Everything? All { get; private set; }
    public sealed record Place(Guid Visitor, AnalyticsVisit Latest, int Visits, int Races, string Why);
    /// <summary>Each browser and app they play in, and why it is taken for theirs.</summary>
    public List<Place> Places { get; private set; } = [];
    public List<Likeness> Alike { get; private set; } = [];
    /// <summary>Everyone they could be combined with, the likeliest first.</summary>
    public List<(Node Who, string Label)> Others { get; private set; } = [];
    public List<AnalyticsVisit> Visits { get; private set; } = [];
    public List<VisitStory> Stories { get; private set; } = [];
    public List<RaceRow> Races { get; private set; } = [];
    public List<TrackRow> Tracks { get; private set; } = [];
    public List<Form> Forms { get; private set; } = [];
    public List<Share> Shares { get; private set; } = [];
    /// <summary>Their place among everyone, and everyone.</summary>
    public Node? Node { get; private set; }
    public Network? Net { get; private set; }
    public int PageNumber { get; private set; } = 1;
    public int Pages => Math.Max(1, (int)Math.Ceiling(Visits.Count / (double)VisitsPerPage));

    public AnalyticsVisit First => Visits[^1];
    public AnalyticsVisit Latest => Visits[0];
    /// <summary>The visit that says best where they are: a phone carrier's address can be placed cities away.</summary>
    public AnalyticsVisit? Placed => Visits.FirstOrDefault(v => v.City != null && v.Connection?.StartsWith("cellular") != true) ?? Visits.FirstOrDefault(v => v.City != null) ?? Visits.FirstOrDefault(v => v.Country != null);
    public Shown Shown { get; private set; }
    /// <summary>The names they typed in friends' rooms, the usual one first.</summary>
    public IReadOnlyList<TypedName> Typed { get; private set; } = [];
    public string Name => Shown.Text;
    /// <summary>They are in a room this minute: its code, and in a friends' room the name they typed.</summary>
    public (string Code, bool Public, string? Typed)? Now { get; private set; }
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
        // their today: east of UTC it can be tomorrow already
        var today = Local(Latest, DateTimeOffset.UtcNow).Date;
        return Enumerable.Range(0, days).Select(i => today.AddDays(i - days + 1)).Select(d => (d, by.GetValueOrDefault(d).Minutes, by.GetValueOrDefault(d).Visits)).ToList();
    }

    /// <summary>The person behind this browser or app (or this online player), and the player they were last.</summary>
    async Task<(Guid? Person, Guid? Player)> WhoIs(Guid? id, Guid? player)
    {
        await SamePerson.RefreshAsync(db);
        if (await Whole.PersonAsync(db, id, player) is not { } person) return (null, player);
        return (person, await db.AnalyticsVisits.Where(x => x.PersonId == person && x.PlayerId != null).OrderByDescending(x => x.StartedAt).Select(x => x.PlayerId).FirstOrDefaultAsync());
    }

    /// <summary>The admin's own name for this person; an empty one takes it away.</summary>
    public async Task<Microsoft.AspNetCore.Mvc.IActionResult> OnPostNameAsync(Guid id, string? name)
    {
        var (person, pid) = await WhoIs(id, null);
        if (person == null) return NotFound();
        await NameBook.Set(db, id, pid, await db.AnalyticsVisits.Where(v => v.PersonId == person).Select(v => v.VisitorId).Distinct().ToListAsync(), name);
        networks.Forget();
        return Redirect(Who.Link(id));
    }

    public async Task<Microsoft.AspNetCore.Mvc.IActionResult> OnGetAsync(Guid? id, Guid? player, [Microsoft.AspNetCore.Mvc.FromQuery(Name = "p")] int pageNumber = 1)
    {
        var (person, pid) = await WhoIs(id, player);
        // The whole record, however long it is: every total here counts it. Of what each visit said of itself, only what this page reads.
        Visits = person == null ? [] : await db.AnalyticsVisits.FromSql($"""
            SELECT x.* FROM analytics_visits v CROSS JOIN LATERAL jsonb_populate_record(v, jsonb_build_object('context', jsonb_build_object('tzo', v.context->'tzo', 'webdriver', v.context->'webdriver',
              'app_store', v.context->'app_store', 'hw', jsonb_build_object('account', v.context->'hw'->'account', 'emulator', v.context->'hw'->'emulator')))) x WHERE v.person_id = {person}
            """).AsNoTracking().OrderByDescending(x => x.StartedAt).ToListAsync();
        if (Visits.Count == 0)
        {
            // A new player or one with diagnostics off can have an online record but no visits.
            if (id == null && player is Guid known && await db.Players.AnyAsync(p => p.Id == known))
                return RedirectToPage("/Admin/Players", new { playerId = known });
            return NotFound();
        }
        // A test-only profile remains accessible for review and undo.
        if (Visits.Any(v => !v.Automated)) Visits.RemoveAll(v => v.Automated);
        Visitor = id ?? Visits[0].VisitorId;
        All = await eraser.CountAsync((await Whole.OfAsync(db, Visitor))!);
        if (pid is Guid online) Player = await db.Players.AsNoTracking().FirstOrDefaultAsync(x => x.Id == online);
        var played = Visits.Select(v => v.PlayerId).OfType<Guid>().Distinct().ToList();
        OtherPlayers = await db.Players.AsNoTracking().Where(x => played.Contains(x.Id) && x.Id != pid).OrderByDescending(x => x.LastSeenAt).ToListAsync();

        var ids = Visits.Select(v => v.Id).ToArray();
        Races = await db.Database.SqlQuery<RaceRow>($"""
            SELECT r.visit_id AS "VisitId", r.at AS "At", r.track AS "Track", r.mode AS "Mode", r.online AS "Online", r.cc AS "Cc",
                   CASE WHEN r.mode <> 'timetrial' AND coalesce(r.field > r.humans, true) THEN r.level END AS "Level", r.racer AS "Racer", r.controls AS "Controls",
                   r.outcome AS "Outcome", r.place AS "Place", r.seconds AS "Seconds", r.fps AS "Fps"
            FROM analytics_races r WHERE r.visit_id = ANY({ids}) ORDER BY r.at
            """).ToListAsync();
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

        if (Player != null) Shares = await db.Shares.AsNoTracking().Where(s => played.Contains(s.PlayerId)).OrderByDescending(s => s.CreatedAt).Take(12)
            .Select(s => new Share { Id = s.Id, TrackId = s.TrackId, CupId = s.CupId, Title = s.Title, CreatedAt = s.CreatedAt, Rank = s.Rank }).ToListAsync();
        Net = await networks.GetAsync();
        Node = Net.Of(Visitor);
        Places = Why();
        if (Node != null) (Alike, Others) = (await Likeness.For(db, Net, Node), Likeness.Choices(Net, Node));
        var book = await NameBook.Load(db);
        Shown = book.Of(Player, Visitor, Placed?.City, Placed?.Country);
        Typed = book.Typed(Player?.Id);
        foreach (var each in played) if (rooms.MemberOf.TryGetValue(each, out var room))
            await Rooms.RoomManager.WithRoom(room, r => { if (r.Find(each) is { } m) Now = (r.Code, r.IsPublic, r.IsPublic ? null : m.Name); return Task.CompletedTask; });
        return Page();
    }

    List<Place> Why()
    {
        static string? Account(AnalyticsVisit v) { using var doc = System.Text.Json.JsonDocument.Parse(v.Context); return doc.RootElement.TryGetProperty("hw", out var hw) && hw.ValueKind == System.Text.Json.JsonValueKind.Object && hw.TryGetProperty("account", out var a) && a.ValueKind == System.Text.Json.JsonValueKind.String ? a.GetString() : null; }
        var each = Visits.GroupBy(v => v.VisitorId).Select(g => (Visitor: g.Key, All: g.ToList(), Players: g.Select(v => v.PlayerId).OfType<Guid>().ToHashSet(), Browsers: g.Select(v => v.BrowserId).OfType<Guid>().ToHashSet(), Accounts: g.Select(Account).OfType<string>().ToHashSet())).ToList();
        var raced = Races.ToLookup(r => r.VisitId);
        return each.Select(e =>
        {
            var rest = each.Where(x => x.Visitor != e.Visitor).ToList();
            string why = rest.Count == 0 ? "" : rest.Any(x => x.Players.Overlaps(e.Players)) ? "The same online player" : rest.Any(x => x.Browsers.Overlaps(e.Browsers)) ? (e.All.Any(v => v.Standalone) ? "Added to the Home Screen from their browser" : "The same browser")
                : rest.Any(x => x.Accounts.Overlaps(e.Accounts)) ? "The same iCloud account" : "You combined them";
            return new Place(e.Visitor, e.All[0], e.All.Count, e.All.Sum(v => raced[v.Id].Count()), why);
        }).OrderByDescending(p => p.Latest.LastSeenAt).ToList();
    }

    /// <summary>All of it is testing: in no figure, until it is counted again.</summary>
    public bool Testing => Visits.All(v => v.Automated);
    /// <summary>There is something among it that the admin's word can count: a driven browser, a simulator, and a development build stay out.</summary>
    public bool Countable => Visits.Any(v => { using var said = System.Text.Json.JsonDocument.Parse(v.Context); return !Analytics.Testing.Surely(said.RootElement, v.UserAgent ?? ""); });
    public async Task<Microsoft.AspNetCore.Mvc.IActionResult> OnPostTestingAsync(Guid id, bool on)
    {
        await SamePerson.LeaveOutAsync(db, id, on);
        networks.Forget();
        return Redirect(Who.Link(id));
    }

    /// <summary>For someone who asks to have their data deleted, on whatever and under whatever names they played.</summary>
    public async Task<Microsoft.AspNetCore.Mvc.IActionResult> OnPostDeleteAsync(Guid id)
    {
        var (_, pid) = await WhoIs(id, null);
        var name = (await NameBook.Load(db)).Of(pid is Guid p ? await db.Players.AsNoTracking().FirstOrDefaultAsync(x => x.Id == p) : null, id).Text;
        if (await eraser.ErasePersonAsync(id, null) is not { } gone) return NotFound();
        TempData["Notice"] = name == "Someone" ? $"Deleted {gone}." : $"Deleted {name}: {gone}.";
        return Redirect("/admin/analytics?view=people");
    }

    /// <summary>The admin says who is whom. Each can be taken back: combining by separating, and the other way round.</summary>
    public async Task<Microsoft.AspNetCore.Mvc.IActionResult> OnPostSameAsync(Guid id, Guid other) { await SamePerson.CombineAsync(db, [id, other]); networks.Forget(); return Redirect(Who.Link(id)); }
    public async Task<Microsoft.AspNetCore.Mvc.IActionResult> OnPostApartAsync(Guid id, Guid other) { await SamePerson.ApartAsync(db, id, other); networks.Forget(); return Redirect(Who.Link(id) + "#same"); }
    public async Task<Microsoft.AspNetCore.Mvc.IActionResult> OnPostSeparateAsync(Guid id, Guid other)
    {
        await SamePerson.SeparateAsync(db, other); networks.Forget();
        return Redirect(Who.Link(id));
    }

    static Form FormOf(string label, List<RaceRow> races)
    {
        var placed = races.Where(r => r.Placed).ToList();
        return new(label, races.Count, races.Count(r => r.Outcome == "finished") / (double)races.Count, placed.Count > 0 ? placed.Count(r => r.Place == 1) / (double)placed.Count : null, placed.Count > 0 ? placed.Average(r => r.Place) : null);
    }
}
