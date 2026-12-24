using System.Data;
using System.Data.Common;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Problems;
using BillionaireKart.Server.Settings;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Desk;

/// <summary>Reads everything on record into a <see cref="DeskBook"/>. What an app or a browser says is put into the admin's words here, once,
/// so no page has to know that "desktop" is a computer or what a phone's maker calls it.</summary>
public sealed class BookLoader(KartDb db, Networks networks, ReleaseWatch watch, Twins twins)
{
    public const string Site = "https://billionaire-kart.okgodoit.com";
    public async Task<DeskBook> LoadAsync(long revision, CancellationToken ct = default)
    {
        await SamePerson.CatchUpAsync(db);
        var book = new DeskBook { Made = DeskClock.Now, Revision = revision };
        await Releases(book, ct);
        var visits = await Visits(book, ct);
        await Races(book, visits, ct);
        await Problems(book, visits, ct);
        await Tvs(visits, ct);
        await Names(book, ct);
        await Rooms(book, ct);
        await Ties(book);
        await Shares(book, ct);
        await Links(book, ct);
        book.Beta = await db.TestFlightSnapshots.AsNoTracking().OrderByDescending(s => s.CheckedAt).FirstOrDefaultAsync(ct);
        return book;
    }

    /// <summary>Rows of a query without values from outside, one by one.</summary>
    async Task Read(string sql, Action<Row> each, CancellationToken ct)
    {
        var conn = db.Database.GetDbConnection();
        if (conn.State != ConnectionState.Open) await db.Database.OpenConnectionAsync(ct);
        await using var cmd = conn.CreateCommand(); cmd.CommandText = sql; cmd.CommandTimeout = 60;
        await using var r = await cmd.ExecuteReaderAsync(ct);
        var row = new Row(r);
        while (await r.ReadAsync(ct)) { row.At = 0; each(row); }
    }
    /// <summary>The columns of one row, taken in their order.</summary>
    sealed class Row(DbDataReader r)
    {
        public int At;
        T? Next<T>() { int i = At++; return r.IsDBNull(i) ? default : r.GetFieldValue<T>(i); }
        public Guid Id() => Next<Guid>();
        public Guid? MaybeId() { int i = At++; return r.IsDBNull(i) ? null : r.GetFieldValue<Guid>(i); }
        public string? Text() => Next<string>();
        public DateTimeOffset Time() => Next<DateTimeOffset>();
        public DateTimeOffset? MaybeTime() { int i = At++; return r.IsDBNull(i) ? null : r.GetFieldValue<DateTimeOffset>(i); }
        public bool Flag() => Next<bool>();
        public long Long() => Next<long>();
        public int Int() => Next<int>();
        public double? Number() { int i = At++; return r.IsDBNull(i) ? null : r.GetFieldValue<double>(i); }
    }

    async Task Releases(DeskBook book, CancellationToken ct)
    {
        var all = await db.SiteReleases.AsNoTracking().OrderByDescending(r => r.SeenAt).ToListAsync(ct);
        // a version that only an app was made from is on record too, from the first time it was seen, and never was the site
        var used = new HashSet<string>(); int live = Math.Max(0, all.FindIndex(r => r.Sha == watch.Current));
        for (int i = 0; i < all.Count; i++)
        {
            var name = $"{Say.Date(all[i].SeenAt)}, {Say.Time(all[i].SeenAt)}";
            for (int n = 2; !used.Add(name); n++) name = $"{Say.Date(all[i].SeenAt)}, {Say.Time(all[i].SeenAt)} ({n})";
            book.Releases.Add(new(all[i].Sha, all[i].SeenAt, i == live, name));
        }
    }

    // ---- what things are called ----
    static readonly System.Text.RegularExpressions.Regex Chip = new(@" \(M\d+\w*\)$");
    static string Clean(string model) => Chip.Replace(CleanName(model), "");
    static string CleanName(string model) => model.StartsWith("Apple Mac", StringComparison.Ordinal) ? "Mac" : model.Replace("Samsung ", "").Replace("Google ", "").Replace("Valve Jupiter", "Steam Deck").Replace(" or iPad", "") switch { var m when m.EndsWith(" 5G", StringComparison.Ordinal) => m[..^3], var m => m };
    internal static string ModelOf(string? model, string? device, string? platform, bool app) =>
        platform == "ios" && !app ? device == "tablet" ? "iPad" : "iPhone" : model is { Length: > 0 } ? Clean(model) : device switch { "tablet" => "Tablet", "phone" => "Phone", "tv" => "TV", _ => "Computer" };
    internal static string KindOf(string? device) => device switch { "phone" => "phone", "tablet" => "tablet", "tv" => "tv", _ => "computer" };
    internal static string AppOf(string? browser, bool standalone) => browser == "app" ? "our app" : standalone ? "Home Screen" : browser switch { "chrome" => "Chrome", "safari" => "Safari", "firefox" => "Firefox", "edge" => "Edge", "inapp" => "Inside another app", _ => "Another browser" };
    public static string EditionName(string? app) => app switch { "ios" => "iPhone", "ipados" => "iPad", "macos" => "Mac", "android" => "Android", "windows" => "Windows", "linux" => "Linux", "tvos" => "Apple TV", null => "", _ => Say.Cap(app) };
    /// <summary>What a new person is labeled by: "iPhone", and not which one, since it stays with them.</summary>
    static string Plain(string model) => model.StartsWith("iPhone", StringComparison.Ordinal) ? "iPhone" : model.StartsWith("iPad", StringComparison.Ordinal) ? "iPad" : model;

    internal static Came CameBy(string? channel, string? source, string? medium, string? campaign, bool app) => channel switch
    {
        // a campaign is one link that was posted. A source alone is what ChatGPT and newsletters add to every link they show.
        "campaign" when campaign != null => new(Plainly(LinkName(campaign, source)), "link", campaign),
        "campaign" => new(source != null ? Plainly(SiteName(source)) : "Another website", "website"),
        "invite" => new("A friend’s room", "room"), "share" => new("A friend’s shared result", "shared"), "friend" => new("A friend’s link", "friend"), "pad" => new("A friend’s screen", "screen"),
        "app" => Came.App, "search" => new(source ?? "A search engine", "search"), "social" => new(source ?? "Social media", "social"),
        "chat" or "assistant" or "portal" or "site" => new(source ?? "Another website", "website"),
        _ => app ? Came.App : Came.Unknown,
    };
    /// <summary>"chatgpt.com" as ChatGPT, and "newsletter" as Newsletter.</summary>
    static string SiteName(string source) => Sources.Is(source) ? Sources.Name(source) : source.LastIndexOf('.') is > 0 and var dot && Sources.Is(source[..dot].Replace("www.", "")) ? Sources.Name(source[..dot].Replace("www.", "")) : source.Contains('.') ? source : Say.Cap(source);
    /// <summary>Without what means something in an address of the admin (<see cref="Dims.Want(string)"/>).</summary>
    static string Plainly(string label) => label.Replace('|', '/').TrimStart('!', ' ') is { Length: > 0 } s ? s : "A tagged link";
    /// <summary>What a tagged link says of itself, by its tag.</summary>
    readonly Dictionary<string, (string? Site, string? Source, string? Medium)> _tagged = new(StringComparer.OrdinalIgnoreCase);
    /// <summary>"show-hn" from Hacker News as "Hacker News, show hn", until the owner names the link.</summary>
    internal static string LinkName(string? campaign, string? source)
    {
        var words = (campaign ?? "").Replace('-', ' ').Replace('_', ' ').Trim(); if (words.StartsWith("r ", StringComparison.Ordinal)) words = "r/" + words[2..];
        return source is { Length: > 0 } s && words.Length > 0 && !words.Contains(s, StringComparison.OrdinalIgnoreCase) ? $"{Say.Cap(s)}, {words}" : words.Length > 0 ? Say.Cap(words) : Say.Cap(source ?? "A tagged link");
    }

    /// <summary>"1.0.0 (3090)". The number in brackets tells one build of an app from the next. An app whose game does not say it has the version alone.</summary>
    const string AppVersion = "left(v.context->>'app_version' || coalesce(' (' || (v.context->>'app_build') || ')', ''), 24)";

    async Task<Dictionary<Guid, Visit>> Visits(DeskBook book, CancellationToken ct)
    {
        var load = new Dictionary<Guid, double>(); var did = new Dictionary<Guid, List<Note>>(); var moments = new Dictionary<Guid, List<(string, DateTimeOffset)>>(); var words = new Dictionary<string, string>();
        // What was done, told by the events that say something about a person. Laps, heartbeats, and menus in passing do not.
        // What starts with "~" is only a moment (Deeds.cs), as it says little by itself.
        await Read("""
            SELECT e.visit_id, CASE e.name WHEN 'page' THEN 'page:' || coalesce(e.props->>'name', '') || coalesce(':' || (e.props->>'track'), ':' || (e.props->>'guide'), '')
                     WHEN 'section' THEN 'section:' || coalesce(e.props->>'part', '') WHEN 'preview' THEN 'preview:' || coalesce(e.props->>'track', '') WHEN 'screen' THEN CASE WHEN e.props->>'name' = 'main' THEN '~menu' ELSE 'screen:' || coalesce(e.props->>'name', '') END
                     WHEN 'press' THEN '~play' WHEN 'race_end' THEN '~end' WHEN 'cup_start' THEN '~cup' WHEN 'installed' THEN '~installed' WHEN 'track_share' THEN CASE WHEN e.props->>'how' IN ('shared', 'copied') THEN '~trackshare' END
                     WHEN 'share' THEN CASE WHEN e.props->>'how' IN ('cancelled', 'failed', 'preparing') THEN NULL ELSE 'share:' || coalesce(e.props->>'via', '') END
                     WHEN 'invite' THEN CASE WHEN e.props->>'how' IN ('cancelled', 'menu') THEN NULL ELSE 'invite' END
                     WHEN 'guide_choice' THEN CASE WHEN e.props->>'step' IN ('apkFile', 'universal', 'download', 'x64', 'arm64') THEN 'download' END ELSE e.name END,
                   CASE WHEN e.name = 'boot' THEN analytics_num(e.props->'ms')::float8 END, e.at,
                   CASE e.name WHEN 'share' THEN e.props->>'how' WHEN 'invite' THEN concat_ws(' ', e.props->>'how', e.props->>'via') WHEN 'challenge_open' THEN e.props->>'id' WHEN 'cup_end' THEN concat_ws(' ', e.props->>'cup', e.props->>'rank') WHEN 'page' THEN e.props->>'racer' END
            FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id AND NOT v.automated
            WHERE e.name IN ('page', 'section', 'preview', 'screen', 'share', 'invite', 'guide_choice', 'boot', 'challenge_open', 'cup_end', 'tv_on', 'tv_fail', 'tv_drops', 'install_open', 'pad_join', 'online_lost', 'press', 'race_end', 'cup_start', 'installed', 'track_share')
              AND (e.name <> 'press' OR e.props->>'play' = 'true')
              AND (e.name <> 'screen' OR e.props->>'name' IN ('main', 'options', 'howto', 'items', 'records', 'tracks', 'racers', 'cups', 'online'))
            ORDER BY e.visit_id, e.seq
            """, r =>
        {
            var visit = r.Id(); var what = r.Text(); var ms = r.Number(); var at = r.Time(); var about = r.Text();
            if (ms is double m) load.TryAdd(visit, m / 1000);
            if (what == null) return; if (!words.TryGetValue(what, out var word)) words[what] = word = what.TrimStart('~');
            if (!moments.TryGetValue(visit, out var then)) moments[visit] = then = []; then.Add((word, at));
            if (what[0] == '~') return;
            if (!did.TryGetValue(visit, out var list)) did[visit] = list = [];
            if (!list.Exists(x => x.Key == what && x.About == about)) list.Add(new(what, at, about));
        }, ct);

        var releases = book.Releases.GroupBy(r => r.Sha).ToDictionary(g => g.Key, g => g.First());
        var all = new Dictionary<Guid, Visit>();
        await Read($"""
            SELECT v.id, v.visitor_id, v.person_id, v.player_id, v.started_at, v.last_seen_at, v.active_seconds, v.opened, v.standalone, v.build, v.platform, v.browser, v.device, v.landing,
                   v.channel, {Sources.Sql}, v.utm_medium, v.utm_campaign, v.country, v.region, v.city, v.connection, v.provider, v.language, v.model, v.system,
                   v.context->>'app', {AppVersion}, v.context->'hw'->>'installer', v.context->>'app_store', v.context->>'quality', {Entrance.FirstStop}, v.utm_source
            FROM analytics_visits v WHERE NOT v.automated ORDER BY v.started_at, v.id
            """, r =>
        {
            Guid id = r.Id(), visitor = r.Id(), who = r.Id(); var player = r.MaybeId();
            DateTimeOffset at = r.Time(), last = r.Time(); int seconds = r.Int(); bool opened = r.Flag(), standalone = r.Flag();
            string? build = r.Text(), platform = r.Text(), browser = r.Text(), device = r.Text(), landing = r.Text(), channel = r.Text(), source = r.Text(), medium = r.Text(), campaign = r.Text(),
                country = r.Text(), region = r.Text(), city = r.Text(), connection = r.Text(), provider = r.Text(), language = r.Text(), model = r.Text(), system = r.Text(), app = r.Text(), version = r.Text(), installer = r.Text(), store = r.Text(), quality = r.Text(), landed = r.Text(), tag = r.Text();
            if (!book.ById.TryGetValue(who, out var p)) { book.ById[who] = p = new Person { Id = who }; book.People.Add(p); }
            bool ours = browser == "app"; var name = ModelOf(model, device, platform, ours); did.TryGetValue(id, out var d);
            if (channel == "campaign" && campaign != null) _tagged.TryAdd(campaign, (source, tag, medium));
            var v = new Visit
            {
                Id = id, Visitor = visitor, Player = player, P = p, At = at, Last = last, Day = DeskClock.Day(at), Hour = OwnerTime.Of(at).Hour, Minutes = seconds / 60.0, Opened = opened, Resumed = landing == "resume",
                Model = name, Kind = KindOf(device), App = AppOf(browser, standalone), System = system, Edition = app, Version = ours && version is { Length: > 0 } ? $"{EditionName(app)} {version}" : null, Beta = installer == "testflight", Quality = quality is { Length: > 0 } ? quality : null,
                Release = build != null ? releases.GetValueOrDefault(build) : null, Country = country, Region = region, City = city, Roams = connection?.StartsWith("cellular", StringComparison.Ordinal) == true, Connection = connection, Provider = provider,
                Language = language?.Split('-')[0].ToLowerInvariant(), Landed = landed is { Length: > 0 } ? landed : null, Began = Began(landed, d?.Select(x => x.Key)), Got = ours ? installer == "testflight" ? "testflight" : store switch { "appstore" => "apple", "play" or "amazon" or "steam" or "direct" or "dev" => store, _ => "other" } : null, CameBy = CameBy(channel, source, medium, campaign, ours),
                Load = load.TryGetValue(id, out var s) ? s : null, Notes = d != null ? [.. d] : [], Did = d == null ? [] : [.. d.Select(x => x.Key).Where(k => k != Note.Loaded).Distinct()], Moments = moments.TryGetValue(id, out var mo) ? [.. mo] : [],
            };
            all[id] = v; book.Visits.Add(v); p.Visits.Add(v); if (opened) { p.Days.Add(v.Day); p.FirstPlayed ??= v.Day; }
            if (city != null && country != null) book.CityCountry.TryAdd(Dims.CityKey(v)!, country);
        }, ct);
        foreach (var v in book.Visits) v.Back = v.Day > v.P!.FirstDay;
        book.Begins = book.Visits.Count > 0 ? book.Visits[0].Day : DeskClock.Today;
        return all;
    }

    /// <summary>Which guide, where it was one: the first page of its kind that was read.</summary>
    static string? Began(string? landed, IEnumerable<string>? did) => landed is "guide" or "download" ? did?.FirstOrDefault(x => x.StartsWith($"page:{landed}:", StringComparison.Ordinal))?[5..] ?? landed : string.IsNullOrEmpty(landed) ? null : landed;

    /// <summary>Older games did not say how many were in a race. Only one that is known to have had no AI racers is said to have had none.</summary>
    const string WithAi = "r.mode <> 'timetrial' AND coalesce(r.field > r.humans, true)";

    async Task Races(DeskBook book, Dictionary<Guid, Visit> visits, CancellationToken ct)
    {
        // how far a race got that nobody heard the end of, and whether it went to a TV or came from one while it was driven
        var far = new Dictionary<(Guid, double), double>(); var onTv = new HashSet<(Guid, double)>();
        await Read("""
            SELECT e.visit_id, analytics_num(e.props->'race')::float8, max(CASE WHEN e.name = 'away' THEN analytics_num(e.props->'progress') ELSE analytics_num(e.props->'percent') / 100 END)::float8,
                   bool_or(coalesce(e.props->>'tv', '') = 'true')
            FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id AND NOT v.automated WHERE e.name IN ('race_progress', 'away', 'lap', 'race_end') AND e.props->'race' IS NOT NULL GROUP BY 1, 2
            """, r => { var v = r.Id(); double? n = r.Number(), p = r.Number(); if (n is not double race) return; if (p is double got) far[(v, race)] = got; if (r.Flag()) onTv.Add((v, race)); }, ct);
        await Read($"""
            SELECT r.id, r.visit_id, r.at, r.track, r.racer, r.mode, r.online, r.cc, CASE WHEN {WithAi} THEN r.level END, r.room, r.controls, r.humans::float8, r.field::float8, r.laps::float8, r.outcome, r.place::float8, r.seconds::float8,
                   r.progress::float8, r.fps::float8, r.slow::float8, r.rescues::float8, r.walls::float8, r.race_no::float8, s.props->>'tv' = 'true', r.ended_at
            FROM analytics_races r JOIN analytics_visits v ON v.id = r.visit_id AND NOT v.automated JOIN analytics_events s ON s.id = r.id ORDER BY r.at, r.id
            """, r =>
        {
            long id = r.Long(); if (!visits.TryGetValue(r.Id(), out var v)) return; var at = r.Time();
            string? track = r.Text(), racer = r.Text(); string mode = r.Text() ?? "race"; bool online = r.Text() == "yes"; string? cc = r.Text(), level = r.Text(), room = r.Text(), controls = r.Text();
            double? humans = r.Number(), field = r.Number(), laps = r.Number(); var end = r.Text() switch { "restart" => "restarted", var o => o ?? "closed" };
            double? place = r.Number(), seconds = r.Number(), progress = r.Number(), fps = r.Number(), slow = r.Number(), rescues = r.Number(), walls = r.Number(), no = r.Number(); bool tv = r.Flag(), trial = mode == "timetrial"; var over = r.MaybeTime();
            var got = end == "finished" ? 1 : Math.Clamp(Math.Max(progress ?? 0, no is double n && far.TryGetValue((v.Id, n), out var f) ? f : 0), 0, 1);
            var run = new RaceRun
            {
                Id = id, V = v, P = v.P, At = at, Day = DeskClock.Day(at), Hour = OwnerTime.Of(at).Hour, Track = track, Racer = racer, Mode = mode, Online = online, Cc = cc, Skill = trial ? null : level, Room = room, Controls = controls, OnTv = tv || no is double race && onTv.Contains((v.Id, race)),
                Humans = (int)(humans ?? 1), Field = (int)(field ?? 8), Laps = Math.Clamp((int)(laps ?? 3), 1, 20), End = end, Place = end == "finished" && !trial && place is >= 1 and <= 8 ? (int)place : null, Seconds = end == "finished" ? seconds : null, Progress = got, Fps = fps, Slow = slow, Rescues = rescues, Walls = walls, Ended = over,
            };
            book.Races.Add(run); v.Races.Add(run); v.P!.Races.Add(run);
        }, ct);
        foreach (var r in book.Races)
        {
            book.RaceById[r.Id] = r;
            // the latest race of somebody who is still here has not ended yet
            if (r.End == "closed" && r.V!.Races[^1] == r && (DeskClock.Now - r.V.Last).TotalMinutes < 5) r.End = "going";
        }
        foreach (var v in book.Visits) v.Days = DaysOf(v);
        foreach (var p in book.People)
            for (int i = 0; i < p.Races.Count; i++) { var r = p.Races[i]; r.First = i == 0; if (i + 1 < p.Races.Count && p.Races[i + 1].Day == r.Day) r.Next = p.Races[i + 1]; }

        // Who drove against each other: the same room and track, off the grid within a minute.
        foreach (var same in book.Races.Where(r => r.Online).GroupBy(r => (r.Room, r.Track)))
        {
            Meet? m = null;
            foreach (var r in same)
            {
                if (m == null || (r.At - m.At).TotalSeconds > 60) book.Meets.Add(m = new Meet { At = r.At, Day = r.Day, Room = r.Room ?? "", Track = r.Track });
                m.Runs.Add(r); r.Meet = m;
            }
        }
        var rated = await db.Races.AsNoTracking().Include(r => r.Results).ToListAsync(ct);
        foreach (var x in rated)
        {
            var m = book.Meets.FirstOrDefault(m => m.Room == x.RoomCode && m.Track == x.TrackId && m.At >= x.StartedAt.AddSeconds(-15) && m.At <= x.EndedAt);
            var r = new Rated(x.Id, x.VoidedAt != null, x.Results) { Cc = x.Cc, Level = x.Level, Ended = x.EndedAt };
            if (m != null) { m.Rated = r; m.Public = true; }
            else book.Unseen.Add(new Meet { At = x.StartedAt, Day = DeskClock.Day(x.StartedAt), Room = x.RoomCode, Track = x.TrackId, Public = true, Rated = r });
        }
        foreach (var p in book.People) p.Raced = RaceRun.Races(p.Races);
        book.Meets.Sort((a, b) => b.At.CompareTo(a.At)); book.Unseen.Sort((a, b) => b.At.CompareTo(a.At));
    }
    /// <summary>From the day it began to the last one on which it was heard of or a race was started. Somebody who is here now is here today.</summary>
    internal static DateOnly[] DaysOf(Visit v)
    {
        var last = v.Here ? DeskClock.Today : DeskClock.Day(v.Last); if (v.Races.Count > 0 && v.Races[^1].Day > last) last = v.Races[^1].Day;
        return last > v.Day ? [.. Enumerable.Range(0, last.DayNumber - v.Day.DayNumber + 1).Select(v.Day.AddDays)] : [v.Day];
    }

    async Task Problems(DeskBook book, Dictionary<Guid, Visit> visits, CancellationToken ct)
    {
        var all = (await db.Problems.AsNoTracking().ToListAsync(ct)).ToDictionary(p => p.Id, TroubleOf);
        var releases = book.Releases.GroupBy(r => r.Sha).ToDictionary(g => g.Key, g => g.First());
        await Read("""
            SELECT f.id, f.problem_id, f.visit_id, f.at, f.received_at, f.build, f.app_version, f.model, f.device, f.system, f.on_what, f.track, f.sure, f.in_race, coalesce(f.props->>'tv', 'false') <> 'false'
            FROM problem_facts f WHERE NOT f.automated ORDER BY f.at, f.id
            """, r =>
        {
            long id = r.Long(); if (!all.TryGetValue(r.Long(), out var p)) return; var vid = r.MaybeId(); DateTimeOffset at = r.Time(), got = r.Time();
            string? build = r.Text(), version = r.Text(), model = r.Text(), device = r.Text(), system = r.Text(), on = r.Text(), track = r.Text(), sure = r.Text(); bool racing = r.Flag(), tv = r.Flag();
            var v = vid is Guid g ? visits.GetValueOrDefault(g) : null;
            var x = new Report
            {
                Id = id, Problem = p, V = v, P = v?.P, At = at, Day = DeskClock.Day(at), Hour = OwnerTime.Of(at).Hour, Release = build != null ? releases.GetValueOrDefault(build) : null, Track = track is { Length: > 0 } ? track : null, OnTv = tv, InRace = racing, Sure = sure,
                Model = v?.Model ?? ModelOf(model, device, null, true), System = v?.System ?? system, Version = v?.Version ?? (version != null && on?.EndsWith(" app", StringComparison.Ordinal) == true ? $"{on[..^4]} {version}" : null), On = on,
            };
            book.Reports.Add(x); p.Reports.Add(x); v?.Reports.Add(x); if (got < p.Arrived) p.Arrived = got;
        }, ct);
        var live = book.Live;
        foreach (var p in all.Values.Where(p => p.Reports.Count > 0))
        {
            p.Born = p.Reports[0].Release ?? book.Releases.Find(r => r.At <= p.First);
            p.IsBack = live != null && p.Open && p.ReopenedAt >= live.At; p.IsNew = live != null && p.Born == live && !p.IsBack; book.Problems.Add(p);
        }
        // a race that nobody heard the end of, and a crash while it was driven: that was its end
        foreach (var r in book.Races) if (r.End == "closed" && RacePage.Trouble(r).Any(x => x.Crash)) r.End = "crashed";
        book.Problems.Sort((a, b) => b.Last.CompareTo(a.Last));
    }
    internal static Trouble TroubleOf(Problem p) => new() { Id = p.Id, Kind = p.Kind, Title = Title(p), Where = p.Place, Status = p.Status, FixedFrom = p.FixedFrom, FixedAt = p.FixedAt, ReopenedAt = p.ReopenedAt };

    /// <summary>Tries to get onto a TV, each counted once: a game that is loaded again while it is there is no try, and one whose controller never came up is one try that failed.</summary>
    async Task Tvs(Dictionary<Guid, Visit> visits, CancellationToken ct) => await Read($"""
        SELECT e.visit_id, e.at, e.name = 'tv_on', e.props->>'why', coalesce(e.props->>'link', (SELECT o.props->>'link' FROM analytics_events o WHERE o.visit_id = e.visit_id AND o.name = 'tv_off' AND o.seq > e.seq ORDER BY o.seq LIMIT 1))
        FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id AND NOT v.automated
        WHERE e.name = 'tv_fail' AND NOT {Broke("e")} OR e.name = 'tv_on' AND coalesce(e.props->>'again', 'false') <> 'true'
          AND NOT EXISTS (SELECT 1 FROM analytics_events f WHERE f.visit_id = e.visit_id AND f.name = 'tv_fail' AND f.props->'nth' = e.props->'nth' AND NOT {Broke("f")})
        ORDER BY e.visit_id, e.seq
        """, r => { if (visits.TryGetValue(r.Id(), out var v)) v.TvTries.Add(new(r.Time(), r.Flag(), r.Text(), r.Text())); }, ct);
    static string Broke(string e) => $"(coalesce({e}.props->>'why', '') = 'controller' AND coalesce(analytics_num({e}.props->'ms'), 0) > {TvWords.ControllerMs})";

    /// <summary>What happened, without what only the code says of it. That stands on the problem's page.</summary>
    static string Title(Problem p) => p.Kind switch
    {
        ProblemKind.Error => $"Something broke in the game: {p.Title}",
        ProblemKind.File when p.Title.EndsWith(" did not load", StringComparison.Ordinal) => p.Title[(p.Title.LastIndexOf('/') + 1)..],
        _ => Codes.Replace(p.Kind == ProblemKind.Crash ? Ended.Replace(p.Title, "$1 crashed") : p.Kind == ProblemKind.Vanished ? p.Title.Replace(" was gone", " disappeared") : p.Title, "").Replace("because WebGL 2 was unavailable", "because the browser has no 3D graphics"),
    };
    /// <summary>A crash is on record as an end: "The game ended during a race".</summary>
    static readonly System.Text.RegularExpressions.Regex Ended = new("^(The game|The front page|The phone controller) ended");
    static readonly System.Text.RegularExpressions.Regex Codes = new(@": (no app\.boot in \d+ s|session \d+|EXC_\w.*|SIG[A-Z]+.*|ERROR: \d+:\d+.*)$");

    /// <summary>What people are called, and which of them is the owner.</summary>
    async Task Names(DeskBook book, CancellationToken ct)
    {
        var names = await NameBook.Load(db); var players = await db.Players.AsNoTracking().ToDictionaryAsync(p => p.Id, ct); var you = await You.OfAsync(db, ct);
        var homes = (await db.KnownPeople.AsNoTracking().Where(k => k.HomeCountry != null || k.HomeCity != null).OrderBy(k => k.SetAt).ToListAsync(ct)).Where(k => k.VisitorId != null).GroupBy(k => k.VisitorId!.Value).ToDictionary(g => g.Key, g => (g.Last().HomeCity, g.Last().HomeCountry, g.Last().SetAt));
        foreach (var x in players.Values) if (x.ResetAt is { } reset) book.Resets[x.Id] = reset;
        var taken = new Dictionary<string, int>();
        foreach (var p in book.People.OrderBy(p => p.First).ThenBy(p => p.Id))
        {
            var last = p.Visits.MaxBy(v => v.At)!; p.Visitor = last.Visitor; p.Last = p.Visits.Max(v => v.Last); p.Minutes = p.Visits.Sum(v => v.Minutes); p.Here = p.Visits.Any(v => v.Here);
            // where and on what they first came: it stays with them, wherever they go
            var first = p.Visits.FirstOrDefault(v => v.City != null && !v.Roams) ?? p.Visits.FirstOrDefault(v => v.City != null) ?? p.Visits.FirstOrDefault(v => v.Country != null) ?? p.Visits[0];
            var where = first.City ?? (first.Country is { } c ? Countries.Name(c) : null); var label = where != null ? $"{where}, {Plain(p.Visits[0].Model)}" : Plain(p.Visits[0].Model);
            int n = taken[label] = taken.GetValueOrDefault(label) + 1; p.Label = n > 1 ? $"{label} ({n})" : label;

            var own = p.Visits.Where(v => v.Player != null).GroupBy(v => v.Player!.Value).Where(g => players.ContainsKey(g.Key)).OrderByDescending(g => g.Max(v => v.Last)).Select(g => players[g.Key]).ToList();
            p.Online = [.. own.Select(x => new OnlineName(x.Id, Handles.Name(x.HandleTitle, x.HandleNumber), x.Mu, x.Sigma, x.Races, x.CreatedAt, x.BannedAt, x.LastSeenAt))];
            p.Typed = [.. own.SelectMany(x => names.Typed(x.Id)).GroupBy(t => t.Name, StringComparer.OrdinalIgnoreCase).OrderByDescending(g => g.Sum(t => t.Rooms)).Select(g => g.First().Name)];
            var mine = p.Visits.Select(v => v.Visitor).Distinct().Select(names.Mine).FirstOrDefault(n => n != null);
            (p.Name, p.NameIs) = mine != null ? (mine, NameKind.Mine) : p.Typed.Count > 0 ? (p.Typed[0], NameKind.Typed) : p.Online.Count > 0 ? (p.Online[0].Name, NameKind.Online) : (p.Label, NameKind.Label);

            p.Face = p.Races.Where(r => r.Racer != null).GroupBy(r => r.Racer!).OrderByDescending(g => g.Count()).ThenByDescending(g => g.Max(r => r.At)).FirstOrDefault()?.Key;
            foreach (var v in p.Visits.Where(v => v.City != null || v.Country != null))
            {
                // a phone carrier's address can be placed cities away, but not in another country
                if (v.Roams && p.Places.Count > 0 && p.Places[^1].Country == v.Country) { p.Places[^1] = p.Places[^1] with { To = v.Last }; continue; }
                if (p.Places.Count > 0 && p.Places[^1] is var here && here.City == v.City && here.Country == v.Country) p.Places[^1] = here with { To = v.Last }; else p.Places.Add(new(v.City, v.Country, v.At, v.Last));
            }
            p.Now = p.Places.Count > 0 ? p.Places[^1] : null;
            foreach (var home in p.Visits.Select(v => v.Visitor).Distinct().Where(homes.ContainsKey).Select(v => homes[v]).OrderBy(h => h.SetAt)) p.Home = (home.HomeCity, home.HomeCountry);   // the latest word
            p.Devices = [.. p.Visits.GroupBy(v => v.Visitor).Select(g => { var l = g.MaxBy(v => v.At)!; return new Device(g.Key, l.Model, l.Kind, l.App, l.System, g.Any(v => v.Beta), g.Max(v => v.Last), g.Count()); }).OrderByDescending(d => d.Last)];
            p.Came = p.Visits[0].Came; p.You = p.Visits.Any(v => you.Contains(v.Visitor)); if (p.You) book.You ??= p;
            book.ByAny[p.Id] = p; foreach (var v in p.Visits) { book.ByAny[v.Visitor] = p; if (v.Player is Guid pl) book.ByAny[pl] = p; }
        }
        await Strangers(book, players, ct);
        await LeftOut(book, names, players, ct);
    }

    /// <summary>Rated races also have players without a visit here, and our own tests. A race of tests alone is nobody's.</summary>
    async Task Strangers(DeskBook book, Dictionary<Guid, Player> players, CancellationToken ct)
    {
        var unknown = book.Meets.Concat(book.Unseen).Where(m => m.Rated != null).SelectMany(m => m.Rated!.Results).Select(r => r.PlayerId).OfType<Guid>().Where(id => !book.ByAny.ContainsKey(id)).ToHashSet();
        if (unknown.Count == 0) return;
        var tests = (await db.AnalyticsVisits.Where(v => v.Automated && v.PlayerId != null && unknown.Contains(v.PlayerId.Value)).Select(v => v.PlayerId!.Value).Distinct().ToListAsync(ct)).ToHashSet();
        foreach (var id in unknown) if (players.TryGetValue(id, out var x)) book.Strangers[id] = (Handles.Name(x.HandleTitle, x.HandleNumber), tests.Contains(id));
        book.Unseen.RemoveAll(m => m.Rated!.Results.Where(r => r.CpuLevel == null).All(r => r.PlayerId is Guid id && tests.Contains(id)));
    }

    /// <summary>"Googlebot": the word in a crawler's own description that says whose it is.</summary>
    static string? BotOf(string? agent) => agent == null ? null : agent.Contains("facebookexternalhit", StringComparison.OrdinalIgnoreCase) ? "Facebook’s link preview" : Bot.Match(agent) is { Success: true } m ? m.Value : null;
    static readonly System.Text.RegularExpressions.Regex Bot = new(@"\b[A-Za-z][\w-]*(?:bot|crawler|spider|preview)\b(?!\.)", System.Text.RegularExpressions.RegexOptions.IgnoreCase);

    /// <summary>Tests, crawlers, and whoever the owner said is no player: one row for each, by the visit it made last. Somebody who also has visits that count is a person, and not here.</summary>
    async Task LeftOut(DeskBook book, NameBook names, Dictionary<Guid, Player> players, CancellationToken ct)
    {
        await Read($"""
            WITH g AS (SELECT person_id, count(*)::int AS visits, count(DISTINCT visitor_id)::int AS devices, max(last_seen_at) AS last, (array_agg(id ORDER BY last_seen_at DESC))[1] AS latest, coalesce(max(left_out), '') AS why
                       FROM analytics_visits WHERE automated GROUP BY person_id),
                 said AS (SELECT DISTINCT v.person_id FROM person_links l JOIN analytics_visits v ON v.visitor_id = l.a WHERE l.b = '{Testing.Word}' AND l.same)
            SELECT g.person_id, v.visitor_id, v.player_id, CASE WHEN said.person_id IS NOT NULL THEN '{Testing.You}' ELSE g.why END, g.visits, g.devices, g.last, v.model, v.device, v.platform, v.browser, v.standalone, v.city, v.country, v.user_agent
            FROM g JOIN analytics_visits v ON v.id = g.latest LEFT JOIN said ON said.person_id = g.person_id ORDER BY g.last DESC, g.person_id
            """, r =>
        {
            Guid id = r.Id(), visitor = r.Id(); var player = r.MaybeId(); var why = r.Text() ?? ""; int visits = r.Int(), devices = r.Int(); var last = r.Time();
            string? model = r.Text(), device = r.Text(), platform = r.Text(), browser = r.Text(); bool standalone = r.Flag(); string? city = r.Text(), country = r.Text(), agent = r.Text(); if (book.ById.ContainsKey(id)) return;
            var mine = names.Mine(visitor); var x = player is Guid p ? players.GetValueOrDefault(p) : null; var called = mine ?? (x == null ? null : names.Typed(x.Id) is [var usual, ..] ? usual.Name : Handles.Name(x.HandleTitle, x.HandleNumber));
            book.LeftOut.Add(new(id, visitor, why, visits, devices, last, ModelOf(model, device, platform, browser == "app"), KindOf(device), AppOf(browser, standalone), city, country, called, mine != null, why == Testing.Crawler ? BotOf(agent) : null));
        }, ct);
    }

    /// <summary>Who was in a room with whom, on each visit.</summary>
    async Task Rooms(DeskBook book, CancellationToken ct)
    {
        var stays = await db.RoomStays.AsNoTracking().ToListAsync(ct); var now = DeskClock.Now;
        var byPlayer = book.Visits.Where(v => v.Player != null).ToLookup(v => v.Player!.Value);
        var codes = new Dictionary<string, bool>();
        foreach (var room in stays.GroupBy(s => s.Room))
        {
            var them = room.Select(s => (Stay: s, Who: book.ByAny.GetValueOrDefault(s.PlayerId))).Where(x => x.Who != null).ToList();
            foreach (var (s, who) in them)
            {
                var until = s.LeftAt ?? now;
                var v = byPlayer[s.PlayerId].LastOrDefault(v => v.At <= until && v.Last.AddMinutes(5) >= s.JoinedAt); if (v == null) continue;
                var with = them.Where(o => o.Who != who && o.Stay.JoinedAt < until && (o.Stay.LeftAt ?? now) > s.JoinedAt).Select(o => o.Who!).Distinct().ToList();
                v.Stays.Add(new(s.Code, s.Public, s.JoinedAt, s.LeftAt, with));
            }
        }
        var opens = stays.Where(s => s.Public).ToLookup(s => s.Code);
        foreach (var m in book.Meets) if (opens[m.Room].Any(s => s.JoinedAt <= m.At.AddMinutes(1) && (s.LeftAt ?? now) >= m.At.AddMinutes(-1))) m.Public = true;
    }

    async Task Ties(DeskBook book)
    {
        var net = book.Network = await networks.GetAsync(); (book.Alike, book.AlikeLater) = Twins.ToAsk(await twins.AllAsync(book, db));
        foreach (var n in net.People)
        {
            if (!book.ById.TryGetValue(n.Id, out var p)) continue;
            if (n.By is { } by && book.ById.TryGetValue(by.Id, out var from) && from != p && n.How != Told.Maybe) { p.By = from; p.ByHow = n.How; from.Brought.Add(p); }
            foreach (var t in n.Ties) if (book.ById.TryGetValue(t.Other(n).Id, out var o) && o != p) p.Bonds.Add(new(o, t));
            p.Bonds.Sort((a, b) => (b.Tie.Closeness, b.Tie.Last, b.Who.Id).CompareTo((a.Tie.Closeness, a.Tie.Last, a.Who.Id)));
        }
        foreach (var p in book.People) p.Friend = !p.You && (p.Star || book.You != null && (p.By == book.You || p.Bonds.Any(b => b.Who == book.You && b.Together && b.Tie.Days > 1)));
    }

    async Task Shares(DeskBook book, CancellationToken ct)
    {
        // opened in a browser, or by our app, which is handed the link and says so
        var opened = new Dictionary<string, List<(Person P, bool First)>>(); var sent = new Dictionary<string, List<string>>(); var tests = new HashSet<Guid>();
        await Read("""
            SELECT share, person_id, id FROM (
                SELECT context->>'share' AS share, person_id, id, started_at AS at FROM analytics_visits WHERE NOT automated AND coalesce(context->>'share', '') <> ''
                UNION ALL SELECT e.props->>'share', v.person_id, v.id, e.at FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id AND NOT v.automated WHERE e.name = 'link_open' AND coalesce(e.props->>'share', '') <> '') o ORDER BY at
            """, r =>
        {
            var id = r.Text()!; if (!book.ById.TryGetValue(r.Id(), out var p)) return; var visit = r.Id();
            if (!opened.TryGetValue(id, out var l)) opened[id] = l = []; if (l.All(x => x.P != p)) l.Add((p, p.Visits[0].Id == visit));
        }, ct);
        await Read("SELECT share_id, app FROM link_views WHERE share_id IS NOT NULL AND app IS NOT NULL GROUP BY 1, 2 ORDER BY min(at)", r => { var id = r.Text()!; if (!sent.TryGetValue(id, out var l)) sent[id] = l = []; l.Add(r.Text()!); }, ct);
        await Read("SELECT DISTINCT player_id FROM analytics_visits WHERE automated AND player_id IS NOT NULL", r => tests.Add(r.Id()), ct);
        foreach (var s in await db.Shares.AsNoTracking().OrderByDescending(s => s.CreatedAt).Select(s => new { s.Id, s.PlayerId, s.CreatedAt, s.Title, s.TrackId, s.CupId, s.Rank }).ToListAsync(ct))
        {
            var by = book.ByAny.GetValueOrDefault(s.PlayerId); if (by == null && tests.Contains(s.PlayerId)) continue;
            var who = opened.GetValueOrDefault(s.Id)?.Where(x => x.P != by).ToList() ?? [];
            book.Shares.Add(new(s.Id, by, s.CreatedAt, s.Title, s.TrackId, s.CupId, s.Rank, [.. who.Select(x => x.P)], [.. who.Where(x => x.First).Select(x => x.P)], sent.GetValueOrDefault(s.Id) ?? []));
        }
    }

    /// <summary>The links that were made here, and the ones that visits came by. Capital letters make no other link.</summary>
    async Task Links(DeskBook book, CancellationToken ct)
    {
        var made = await db.PostedLinks.AsNoTracking().OrderBy(l => l.MadeAt).ToListAsync(ct); var tags = made.Select(l => l.Tag).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var visits = book.Visits.Where(v => v.Came.Link != null).ToLookup(v => v.Came.Link!, StringComparer.OrdinalIgnoreCase);
        // what a link is called among all the ways in is said of nothing else, so that a filter on it finds only the link
        var taken = book.Visits.Where(v => v.Came.Link == null).Select(v => v.Came.Label).ToHashSet(StringComparer.OrdinalIgnoreCase);
        string Label(string name) { var l = Plainly(name); if (Sources.Is(l) || taken.Contains(l)) l += ", your link"; var one = l; for (int n = 2; !taken.Add(l); n++) l = $"{one} ({n})"; return l; }
        void Add(PostedLink l) { book.Links.Add(l); book.LinkSites[l.Label] = l.Site; foreach (var v in visits[l.Tag]) v.Rename(l.Label); }

        foreach (var l in made) Add(new(l.Tag, l.Name, Label(l.Name), SiteName(l.Source), l.Path, l.Url(Site), l.MadeAt, true));
        foreach (var g in visits.Where(g => !tags.Contains(g.Key)).OrderBy(g => g.First().At))
        {
            var (site, source, medium) = _tagged[g.Key]; var first = g.First(); var path = first.Began?.Split(':') switch { ["guide", var track] when Analytics.Names.IsTrack(track) => $"/tracks/{track}/", ["play"] => "/play", _ => "/" };
            var url = $"{Site}{path}?{string.Join('&', new[] { ("utm_source", source), ("utm_medium", medium), ("utm_campaign", first.Came.Link) }.Where(x => x.Item2 != null).Select(x => $"{x.Item1}={Uri.EscapeDataString(x.Item2!)}"))}";
            var label = Label(first.Came.Label); Add(new(first.Came.Link!, label, label, site != null ? SiteName(site) : "", path, url, first.At, false));
        }
        foreach (var p in book.People) p.Came = p.Visits[0].Came;
        book.Links.Sort((a, b) => b.At.CompareTo(a.At));
    }
}

/// <summary>The one <see cref="DeskBook"/> that every page reads. It is made again when something happened since, at most every few seconds, and
/// a page never waits for that unless what it would show is a minute old or the owner just changed something.</summary>
public sealed class DeskBooks(IServiceScopeFactory scopes, ILogger<DeskBooks> log)
{
    static readonly TimeSpan Fresh = TimeSpan.FromSeconds(8), Stale = TimeSpan.FromSeconds(60);
    readonly SemaphoreSlim _gate = new(1, 1);
    DeskBook? _book; long _revision = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();   // never the same as one from before a restart, which an open page may still have
    DateTimeOffset _at; volatile bool _changed; string _seen = "";

    public async Task<DeskBook> GetAsync(CancellationToken ct = default)
    {
        var age = DateTimeOffset.UtcNow - _at;
        if (_book is { } b && !_changed && age < Stale) { if (age > Fresh) _ = Task.Run(() => MakeAsync(false)); return b; }
        return await MakeAsync(true) ?? _book!;
    }

    /// <summary>As of now: for a page that watches.</summary>
    public async Task<DeskBook> FreshAsync() => await MakeAsync(true) ?? _book!;

    /// <summary>The owner changed something: the next page shows it.</summary>
    public void Forget() => _changed = true;

    async Task<DeskBook?> MakeAsync(bool wait)
    {
        if (!await _gate.WaitAsync(wait ? Timeout.InfiniteTimeSpan : TimeSpan.Zero)) return null;
        try
        {
            if (_book is { } made && !_changed && DateTimeOffset.UtcNow - _at < Fresh) return made;
            using var scope = scopes.CreateScope(); var db = scope.ServiceProvider.GetRequiredService<KartDb>();
            bool asked = _changed; _changed = false;
            try
            {
                // nothing new was heard, and nobody who was here has gone: the book is still right
                var seen = await SeenAsync(db);
                if (!asked && _book is { } same && seen == _seen && same.Made > DeskClock.Now.AddMinutes(-3) && DeskClock.Day(same.Made) == DeskClock.Today) { _at = DateTimeOffset.UtcNow; return same; }
                var watch = System.Diagnostics.Stopwatch.StartNew();
                _book = await ActivatorUtilities.CreateInstance<BookLoader>(scope.ServiceProvider).LoadAsync(++_revision);
                _seen = seen; _at = DateTimeOffset.UtcNow;
                if (watch.ElapsedMilliseconds > 2000) log.LogInformation("The admin's book took {Ms} ms for {Visits} visits", watch.ElapsedMilliseconds, _book.Visits.Count);
                return _book;
            }
            catch { _changed |= asked; if (wait) throw; return null; }
        }
        catch (Exception e) when (!wait) { log.LogWarning(e, "The admin's book could not be made again"); return null; }
        finally { _gate.Release(); }
    }

    static async Task<string> SeenAsync(KartDb db) => await db.Database.SqlQuery<string>($"""
        SELECT concat_ws('|', (SELECT max(id) FROM analytics_events), (SELECT max(last_seen_at) FROM analytics_visits), (SELECT count(*) FROM analytics_visits), (SELECT max(id) FROM problem_reports), (SELECT max(id) FROM person_links), (SELECT count(*) FROM room_stays), (SELECT count(*) FROM shares), (SELECT max(seen_at) FROM site_releases), (SELECT max(checked_at) FROM testflight_snapshots), (SELECT count(*) FROM posted_links)) AS "Value"
        """).FirstAsync();
}
