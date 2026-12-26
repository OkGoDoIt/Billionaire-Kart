using System.Data;
using System.Data.Common;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Problems;
using BillionaireKart.Server.Settings;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace BillionaireKart.Server.Desk;

/// <summary>Reads everything on record into a <see cref="DeskBook"/>. What an app or a browser says is put into the admin's words here, once,
/// so no page has to know that "desktop" is a computer or what a phone's maker calls it.</summary>
public sealed class BookLoader(KartDb db, ReleaseWatch watch, Twins twins)
{
    public const string Site = "https://billionaire-kart.okgodoit.com";
    Common _common = new();

    /// <param name="last">What the book before hands on.</param>
    internal async Task<DeskBook> LoadAsync(Handed? last, CancellationToken ct)
    {
        // whoever turned out to be one person since is one in this book
        await SamePerson.RefreshAsync(db, ct);
        await using var asOne = await db.Database.BeginTransactionAsync(IsolationLevel.RepeatableRead, ct);   // everything as of one moment, whatever is sent meanwhile
        if (last != null) _common = last.Common;
        var book = new DeskBook { Made = DeskClock.Now, Common = _common, SameAsOf = SamePerson.Changes };
        await Releases(book, ct);
        var visits = await Visits(book, ct);
        await Moments(book, last, ct);
        await Races(book, visits, ct);
        await Problems(book, visits, ct);
        await Tvs(visits, ct);
        await OnlineTries(book, ct);
        await Names(book, ct);
        await Rooms(book, ct);
        await Ties(book, ct);
        await Shares(book, ct);
        await Links(book, ct);
        book.Beta = await db.TestFlightSnapshots.AsNoTracking().OrderByDescending(s => s.CheckedAt).FirstOrDefaultAsync(ct);
        return book;
    }

    /// <summary>Rows of a query, one by one. The races run on the same threads, so it lets them go first every now and then.</summary>
    /// <param name="ids">What stands for $1 in it. Nothing else in a query comes from outside.</param>
    async Task Read(string sql, Action<Row> each, CancellationToken ct, Guid[]? ids = null)
    {
        var conn = db.Database.GetDbConnection();
        if (conn.State != ConnectionState.Open) await db.Database.OpenConnectionAsync(ct);
        await using var cmd = conn.CreateCommand(); cmd.CommandText = sql; cmd.CommandTimeout = 60;
        if (ids != null) cmd.Parameters.Add(new NpgsqlParameter { Value = ids });
        await using var r = await cmd.ExecuteReaderAsync(ct);
        var row = new Row(r, _common);
        for (int n = 1; await r.ReadAsync(ct); n++) { row.At = 0; each(row); if (n % 500 == 0) await Task.Yield(); }
    }
    /// <summary>The columns of one row, taken in their order.</summary>
    sealed class Row(DbDataReader r, Common common)
    {
        public int At;
        T? Next<T>() { int i = At++; return r.IsDBNull(i) ? default : r.GetFieldValue<T>(i); }
        public Guid Id() => Next<Guid>();
        public Guid? MaybeId() { int i = At++; return r.IsDBNull(i) ? null : r.GetFieldValue<Guid>(i); }
        public string? Text() => Next<string>() is { } s ? common.Word(s) : null;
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
        var releases = book.Releases.GroupBy(r => r.Sha).ToDictionary(g => g.Key, g => g.First());
        var all = book.VisitById; var here = book.Made - DeskBook.HereFor;
        await Read($"""
            SELECT v.id, v.visitor_id, v.person_id, v.player_id, v.started_at, v.last_seen_at, v.active_seconds, v.opened, v.standalone, v.build, v.platform, v.browser, v.device, v.landing,
                   v.channel, {Sources.Sql}, v.utm_medium, v.utm_campaign, v.country, v.region, v.city, v.connection, v.provider, v.language, v.model, v.system,
                   v.context->>'app', {AppVersion}, v.context->'hw'->>'installer', v.context->>'app_store', v.context->>'quality', {Entrance.FirstStop}, v.utm_source, v.events,
                   CASE WHEN v.opened THEN 0 ELSE extract(epoch FROM v.last_seen_at - v.started_at) - coalesce((SELECT sum(analytics_num(e.props->'after')) FROM analytics_events e WHERE e.visit_id = v.id AND e.name = 'back'), 0) END::float8,
                   left(v.context->>'steering_given', 16)
            FROM analytics_visits v WHERE NOT v.automated ORDER BY v.started_at, v.id
            """, r =>
        {
            Guid id = r.Id(), visitor = r.Id(), who = r.Id(); var player = r.MaybeId();
            DateTimeOffset at = r.Time(), last = r.Time(); int seconds = r.Int(); bool opened = r.Flag(), standalone = r.Flag();
            string? build = r.Text(), platform = r.Text(), browser = r.Text(), device = r.Text(), landing = r.Text(), channel = r.Text(), source = r.Text(), medium = r.Text(), campaign = r.Text(),
                country = r.Text(), region = r.Text(), city = r.Text(), connection = r.Text(), provider = r.Text(), language = r.Text(), model = r.Text(), system = r.Text(), app = r.Text(), version = r.Text(), installer = r.Text(), store = r.Text(), quality = r.Text(), landed = r.Text(), tag = r.Text(); int events = r.Int(); double reading = Math.Max(0, r.Number() ?? 0); var given = r.Text();
            if (!book.ById.TryGetValue(who, out var p)) { book.ById[who] = p = new Person { Id = who }; book.People.Add(p); }
            bool ours = browser == "app"; var name = _common.Word(ModelOf(model, device, platform, ours));
            if (channel == "campaign" && campaign != null) _tagged.TryAdd(campaign, (source, tag, medium));
            var v = new Visit
            {
                Id = id, Visitor = visitor, Player = player, P = p, At = at, Last = last, Day = DeskClock.Day(at), Hour = OwnerTime.Of(at).Hour, Minutes = seconds / 60.0, Reading = reading / 60, Opened = opened, Resumed = landing == "resume", Here = last > here, Events = events,
                Model = name, Kind = KindOf(device), App = AppOf(browser, standalone), System = system, Edition = app, Version = ours && version is { Length: > 0 } ? _common.Word($"{EditionName(app)} {version}") : null, Beta = installer == "testflight", Quality = quality is { Length: > 0 } ? quality : null,
                Release = build != null ? releases.GetValueOrDefault(build) : null, Country = country, Region = region, City = city, Roams = connection?.StartsWith("cellular", StringComparison.Ordinal) == true, Connection = connection, Provider = provider,
                Language = language != null ? _common.Word(language.Split('-')[0].ToLowerInvariant()) : null, Landed = landed is { Length: > 0 } ? landed : null, Given = Dims.Handling.Contains(given) ? given : null, Got = ours ? installer == "testflight" ? "testflight" : store switch { "appstore" => "apple", "play" or "amazon" or "steam" or "direct" or "dev" => store, _ => "other" } : null, CameBy = _common.Way(CameBy(channel, source, medium, campaign, ours)),
            };
            all[id] = v; book.Visits.Add(v); p.Visits.Add(v); if (opened) { p.Days.Add(v.Day); p.FirstPlayed ??= v.Day; }
            if (city != null && country != null) book.CityCountry.TryAdd(Dims.CityKey(v)!, country);
        }, ct);
        foreach (var v in book.Visits) v.Back = v.Day > v.P!.FirstDay;
        book.Begins = book.Visits.Count > 0 ? book.Visits[0].Day : DeskClock.Today;
        return all;
    }

    /// <summary>What was done on each visit, told by the events that say something about a person. Laps, heartbeats, and menus in passing do not.
    /// A visit that has sent nothing since the last book did what it had done there, so only the others are read.</summary>
    async Task Moments(DeskBook book, Handed? last, CancellationToken ct)
    {
        var ask = new List<Guid>();
        foreach (var v in book.Visits)
            if (last != null && last.Told.TryGetValue(v.Id, out var was) && was.Events == v.Events) (v.Done, v.Load) = (was.Done, was.Load); else ask.Add(v.Id);

        // what starts with "~" is only a moment (Deeds.cs), as it says little by itself
        var done = new List<Moment>(); Visit? of = null; bool some = ask.Count <= 1000;
        await Read($"""
            SELECT e.visit_id, CASE e.name WHEN 'page' THEN 'page:' || coalesce(e.props->>'name', '') || coalesce(':' || (e.props->>'track'), ':' || (e.props->>'guide'), '')
                     WHEN 'section' THEN 'section:' || coalesce(e.props->>'part', '') WHEN 'preview' THEN 'preview:' || coalesce(e.props->>'track', '') WHEN 'screen' THEN CASE WHEN e.props->>'name' = 'main' THEN '~menu' ELSE 'screen:' || coalesce(e.props->>'name', '') END
                     WHEN 'press' THEN '~play' WHEN 'race_end' THEN '~end' WHEN 'cup_start' THEN '~cup' WHEN 'installed' THEN '~installed' WHEN 'track_share' THEN CASE WHEN e.props->>'how' IN ('shared', 'copied') THEN '~trackshare' END
                     WHEN 'share' THEN CASE WHEN e.props->>'how' IN ('cancelled', 'failed', 'preparing') THEN NULL ELSE 'share:' || coalesce(e.props->>'via', '') END
                     WHEN 'invite' THEN CASE WHEN e.props->>'how' IN ('cancelled', 'menu') THEN NULL ELSE 'invite' END
                     WHEN 'guide_choice' THEN CASE WHEN e.props->>'step' IN ('apkFile', 'universal', 'download', 'x64', 'arm64') THEN 'download' END ELSE e.name END,
                   CASE WHEN e.name = 'boot' THEN analytics_num(e.props->'ms')::float8 END, e.at,
                   CASE e.name WHEN 'share' THEN e.props->>'how' WHEN 'invite' THEN concat_ws(' ', e.props->>'how', e.props->>'via') WHEN 'challenge_open' THEN e.props->>'id' WHEN 'cup_end' THEN concat_ws(' ', e.props->>'cup', e.props->>'rank') WHEN 'page' THEN e.props->>'racer' END
            FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id AND NOT v.automated
            WHERE e.name IN ('page', 'section', 'preview', 'screen', 'share', 'invite', 'guide_choice', 'boot', 'challenge_open', 'cup_end', 'tv_on', 'tv_fail', 'tv_drops', 'install_open', 'app_offer', 'app_offer_open', 'store_open', 'pad_join', 'online_lost', 'press', 'race_end', 'cup_start', 'installed', 'track_share')
              AND (e.name <> 'press' OR e.props->>'play' = 'true')
              AND (e.name <> 'screen' OR e.props->>'name' IN ('main', 'options', 'howto', 'items', 'records', 'tracks', 'racers', 'cups', 'online'))
              {(some ? "AND e.visit_id = ANY($1)" : "")}
            ORDER BY e.visit_id, e.seq
            """, r =>
        {
            var id = r.Id(); if (of?.Id != id) { Done(); of = book.VisitById.GetValueOrDefault(id); }
            var what = r.Text(); var ms = r.Number(); var at = r.Time(); var about = r.Text(); if (of == null) return;
            if (ms is double m) of.Load ??= m / 1000;
            if (what != null) done.Add(new(_common.Doing(what.TrimStart('~'), about, what[0] == '~'), at.UtcDateTime));
        }, ct, some ? [.. ask] : null);
        Done();
        foreach (var v in book.Visits) v.Began = Began(v);

        void Done() { if (of != null) of.Done = [.. done]; done.Clear(); }
    }

    /// <summary>Which guide, where it was one: the first page of its kind that was read.</summary>
    string? Began(Visit v) => v.Landed is not ("guide" or "download") ? v.Landed
        : v.Done.FirstOrDefault(m => m.Of.Key.StartsWith($"page:{v.Landed}:", StringComparison.Ordinal)).Of is { } page ? _common.Word(page.Key[5..]) : v.Landed;

    /// <summary>Older games did not say how many were in a race. Only one that is known to have had no AI racers is said to have had none.</summary>
    const string WithAi = "r.mode <> 'timetrial' AND coalesce(r.field > r.humans, true)";

    async Task Races(DeskBook book, Dictionary<Guid, Visit> visits, CancellationToken ct)
    {
        // how far a race got that nobody heard the end of, and whether it went to a TV or came from one while it was driven
        var far = new Dictionary<(Guid, double), double>(); var onTv = new HashSet<(Guid, double)>(); var clock = new Dictionary<(Guid, double), (double At, bool All)>();
        await Read("""
            SELECT e.visit_id, analytics_num(e.props->'race')::float8, max(CASE WHEN e.name = 'away' THEN analytics_num(e.props->'progress') ELSE analytics_num(e.props->'percent') / 100 END)::float8,
                   bool_or(coalesce(e.props->>'tv', '') = 'true'),
                   max(coalesce(analytics_num(e.props->'race_time'), CASE WHEN e.name = 'lap' THEN analytics_num(e.props->'at') END))::float8,
                   -- the clock's last word is the end itself: the race told of it, or the game was left and nobody came back
                   coalesce(bool_or(e.name = 'race_end' AND e.props->'race_time' IS NOT NULL) OR max(e.seq) FILTER (WHERE e.name = 'away' AND e.props->'race_time' IS NOT NULL) = greatest(max(e.seq), max(b.seq)), false)
            FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id AND NOT v.automated LEFT JOIN (SELECT visit_id, max(seq) AS seq FROM analytics_events WHERE name = 'back' GROUP BY 1) b ON b.visit_id = e.visit_id WHERE e.name IN ('race_progress', 'away', 'lap', 'race_end') AND e.props->'race' IS NOT NULL GROUP BY 1, 2
            """, r => { var v = r.Id(); double? n = r.Number(), p = r.Number(); if (n is not double race) return; if (p is double got) far[(v, race)] = got; if (r.Flag()) onTv.Add((v, race)); if (r.Number() is double at) clock[(v, race)] = (at, r.Flag()); }, ct);
        await Read($"""
            SELECT r.id, r.visit_id, r.at, r.track, r.racer, r.mode, r.online, r.cc, CASE WHEN {WithAi} THEN r.level END, r.room, r.controls, r.humans::float8, r.field::float8, r.laps::float8, r.outcome, r.place::float8, r.seconds::float8,
                   r.progress::float8, r.fps::float8, r.slow::float8, r.rescues::float8, r.walls::float8, r.race_no::float8, s.props->>'tv' = 'true', r.ended_at,
                   left(CASE WHEN r.detail->0->>'steering' = 'other' THEN NULL ELSE coalesce(r.detail->0->>'steering', s.props->'settings'->>'steering') END, 16)
            FROM analytics_races r JOIN analytics_visits v ON v.id = r.visit_id AND NOT v.automated JOIN analytics_events s ON s.id = r.id ORDER BY r.at, r.id
            """, r =>
        {
            long id = r.Long(); if (!visits.TryGetValue(r.Id(), out var v)) return; var at = r.Time();
            string? track = r.Text(), racer = r.Text(); string mode = r.Text() ?? "race"; bool online = r.Text() == "yes"; string? cc = r.Text(), level = r.Text(), room = r.Text(), controls = r.Text();
            double? humans = r.Number(), field = r.Number(), laps = r.Number(); var end = r.Text() switch { "restart" => "restarted", var o => o ?? "closed" };
            double? place = r.Number(), seconds = r.Number(), progress = r.Number(), fps = r.Number(), slow = r.Number(), falls = r.Number(), walls = r.Number(), no = r.Number(); bool tv = r.Flag(), trial = mode == "timetrial"; var over = r.MaybeTime(); var steering = r.Text();   // what steered it, or the setting where nothing was heard of its end
            var got = end == "finished" ? 1 : Math.Clamp(Math.Max(progress ?? 0, no is double n && far.TryGetValue((v.Id, n), out var f) ? f : 0), 0, 1);
            (double At, bool All)? drove = no is double k && clock.TryGetValue((v.Id, k), out var c) ? c : null;
            var run = new RaceRun
            {
                Id = id, V = v, P = v.P, At = at, Day = DeskClock.Day(at), Hour = OwnerTime.Of(at).Hour, Track = track, Racer = racer, Mode = mode, Online = online, Cc = cc, Skill = trial ? null : level, Room = room, Controls = controls, OnTv = tv || no is double race && onTv.Contains((v.Id, race)),
                Humans = (int)(humans ?? 1), Field = (int)(field ?? 8), Laps = Math.Clamp((int)(laps ?? 3), 1, 20), End = end, Place = end == "finished" && !trial && place is >= 1 and <= 8 ? (int)place : null, Seconds = end == "finished" ? seconds : null, Drove = drove?.At, DroveAll = drove?.All == true, Progress = got, Fps = fps, Slow = slow, Falls = falls, Walls = walls, Ended = over, Steering = controls is "touch" or "phone" ? steering : null,
            };
            book.Races.Add(run); v.Races.Add(run); v.P!.Races.Add(run);
        }, ct);
        // the latest race of somebody who is still here has not ended yet
        foreach (var r in book.Races)
        {
            book.RaceById[r.Id] = r; if (r.End == "closed" && r.V!.Races[^1] == r && book.Made - r.V.Last < DeskBook.GoingFor) r.End = "going";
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
        foreach (var p in book.People) { p.Raced = RaceRun.Races(p.Races); p.Given = GivenTo(p); }
        book.Meets.Sort((a, b) => b.At.CompareTo(a.At)); book.Unseen.Sort((a, b) => b.At.CompareTo(a.At));
    }
    /// <summary>What the first race by touch was driven with. A second device may have been given something else, and somebody who raced by touch before is not new to it.</summary>
    internal static string? GivenTo(Person p) => p.Races.Find(r => r.Controls == "touch")?.V?.Given;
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
        foreach (var p in all.Values.Where(p => p.Reports.Count > 0)) { p.Born = p.Reports[0].Release ?? book.Releases.Find(r => r.At <= p.First); Since(p, book.Live); book.Problems.Add(p); }
        // a race that nobody heard the end of, and a crash while it was driven: that was its end
        foreach (var r in book.Races) if (r.End == "closed" && RacePage.Trouble(r).Any(x => x.Crash)) r.End = "crashed";
        book.Problems.Sort((a, b) => b.Last.CompareTo(a.Last));
    }
    static void Since(Trouble p, Release? live) { p.IsBack = live != null && p.Open && p.ReopenedAt >= live.At; p.IsNew = live != null && p.Born == live && !p.IsBack; }
    static Trouble State(Trouble t, Problem p) { (t.Status, t.FixedFrom, t.FixedAt, t.ReopenedAt) = (p.Status, p.FixedFrom, p.FixedAt, p.ReopenedAt); return t; }
    internal static Trouble TroubleOf(Problem p) => State(new() { Id = p.Id, Kind = p.Kind, Title = Title(p), Where = p.Place }, p);

    /// <summary>Tries to get onto a TV, each counted once: a game that is loaded again while it is there is no try, and one whose controller never came up is one try that failed.</summary>
    async Task Tvs(Dictionary<Guid, Visit> visits, CancellationToken ct) => await Read($"""
        SELECT e.visit_id, e.at, e.name = 'tv_on', e.props->>'why', coalesce(e.props->>'link', o.props->>'link'), analytics_num(o.props->'seconds')::float8, o.props->>'why'
        FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id AND NOT v.automated
        LEFT JOIN LATERAL (SELECT x.props FROM analytics_events x WHERE x.visit_id = e.visit_id AND x.name = 'tv_off' AND x.seq > e.seq ORDER BY x.seq LIMIT 1) o ON true
        WHERE e.name = 'tv_fail' AND NOT {Broke("e")} OR e.name = 'tv_on' AND coalesce(e.props->>'again', 'false') <> 'true'
          AND NOT EXISTS (SELECT 1 FROM analytics_events f WHERE f.visit_id = e.visit_id AND f.name = 'tv_fail' AND f.props->'nth' = e.props->'nth' AND NOT {Broke("f")})
        ORDER BY e.visit_id, e.seq
        """, r => { if (visits.TryGetValue(r.Id(), out var v)) v.TvTries.Add(r.Time() is var at && r.Flag() ? new(at, true, r.Text(), r.Text(), r.Number(), r.Text()) : new(at, false, r.Text(), r.Text())); }, ct);

    /// <summary>The game says "online_connect" once it is in, and with how long it waited when it gave up. Without that, it was in and lost the connection.</summary>
    async Task OnlineTries(DeskBook book, CancellationToken ct) => await Read("""
        SELECT e.visit_id, e.at, e.props->>'ok' = 'true' FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id AND NOT v.automated WHERE e.name = 'online_connect' AND (e.props->>'ok' = 'true' OR e.props->'ms' IS NOT NULL)
        """, r => { if (book.VisitById.TryGetValue(r.Id(), out var v)) book.OnlineTries.Add((v, DeskClock.Day(r.Time()), r.Flag())); }, ct);
    static string Broke(string e) => $"(coalesce({e}.props->>'why', '') = 'controller' AND coalesce(analytics_num({e}.props->'ms'), 0) > {TvWords.ControllerMs})";

    /// <summary>What happened, without what only the code says of it. That stands on the problem's page.</summary>
    static string Title(Problem p) => p.Kind switch
    {
        ProblemKind.Error => $"Something broke in the game: {p.Title}",
        _ => Codes.Replace(Plainer.Aggregate(p.Kind == ProblemKind.Crash ? Ended.Replace(p.Title, "$1 crashed") : p.Kind == ProblemKind.Vanished ? p.Title.Replace(" was gone", " disappeared") : p.Title, (t, x) => t.Replace(x.Code, x.Said)), ""),
    };
    /// <summary>Titles that say it as the code does.</summary>
    static readonly (string Code, string Said)[] Plainer =
    [
        ("because WebGL 2 was unavailable", "because the browser has no 3D graphics"), ("A shader would not build", "A part of the picture could not be drawn"), ("A race was built and", "A race loaded and"), ("a minute to build", "a minute to load"),
        ("A part of the app ended: GPU crashed", "The app’s graphics process crashed"), ("A part of the app ended: GPU", "The app’s graphics process ended:"), ("a race was being built", "a race was loading"),
    ];
    /// <summary>A crash is on record as an end: "The game ended during a race".</summary>
    static readonly System.Text.RegularExpressions.Regex Ended = new("^(The game|The front page|The phone controller) ended");
    static readonly System.Text.RegularExpressions.Regex Codes = new(@": (no app\.boot in \d+ s|session \d+|EXC_\w.*|SIG[A-Z]+.*|ERROR: \d+:\d+.*)$");

    /// <summary>The words that are on record about people: names, where they live, and what they play under online, with who is banned.</summary>
    sealed record Words(NameBook Names, Dictionary<Guid, Player> Players, ILookup<Guid, KnownPerson> Homes);
    async Task<Words> Said(CancellationToken ct) => new(await NameBook.Load(db, ct), await db.Players.AsNoTracking().ToDictionaryAsync(p => p.Id, ct),
        (await db.KnownPeople.AsNoTracking().Where(k => k.VisitorId != null && (k.HomeCountry != null || k.HomeCity != null)).ToListAsync(ct)).ToLookup(k => k.VisitorId!.Value));
    static void Call(Person p, Words said)
    {
        var own = p.Visits.Where(v => v.Player != null).GroupBy(v => v.Player!.Value).Where(g => said.Players.ContainsKey(g.Key)).OrderByDescending(g => g.Max(v => v.Last)).Select(g => said.Players[g.Key]).ToList(); var devices = p.Visits.Select(v => v.Visitor).Distinct().ToList();
        p.Online = [.. own.Select(x => new OnlineName(x.Id, Handles.Name(x.HandleTitle, x.HandleNumber), x.Mu, x.Sigma, x.Races, x.CreatedAt, x.BannedAt, x.LastSeenAt))];
        p.Typed = [.. own.SelectMany(x => said.Names.Typed(x.Id)).GroupBy(t => t.Name, StringComparer.OrdinalIgnoreCase).OrderByDescending(g => g.Sum(t => t.Rooms)).Select(g => g.First().Name)];
        (p.Name, p.NameIs) = devices.Select(said.Names.Mine).FirstOrDefault(n => n != null) is { } mine ? (mine, NameKind.Mine) : p.Typed.Count > 0 ? (p.Typed[0], NameKind.Typed) : p.Online.Count > 0 ? (p.Online[0].Name, NameKind.Online) : (p.Label, NameKind.Label);
        p.Home = devices.SelectMany(v => said.Homes[v]).MaxBy(k => k.SetAt) is { } home ? (home.HomeCity, home.HomeCountry) : null;   // the latest word
    }
    static void Friends(DeskBook book) { foreach (var p in book.People) p.Friend = !p.You && (p.Star || book.You != null && (p.By == book.You || p.Bonds.Any(b => b.Who == book.You && b.Together && b.Tie.Days > 1))); }

    /// <summary>Puts what a press changed into a book that is there. Nobody waits for a whole new one because of a name. Pages are drawn from it meanwhile, so whatever is in it is only ever replaced.</summary>
    internal async Task PutAsync(DeskBook book, Touched what, CancellationToken ct = default)
    {
        switch (what)
        {
            case Touched.Names: var said = await Said(ct); foreach (var p in book.People) Call(p, said); Friends(book); break;
            case Touched.Problems: var rows = await db.Problems.AsNoTracking().ToDictionaryAsync(p => p.Id, ct); foreach (var p in book.Problems) if (rows.TryGetValue(p.Id, out var row)) Since(State(p, row), book.Live); break;
            case Touched.Questions: await twins.AskAsync(book, db); break;
            default: throw new ArgumentOutOfRangeException(nameof(what));
        }
        book.Anew();
    }

    /// <summary>What people are called, and which of them is the owner.</summary>
    async Task Names(DeskBook book, CancellationToken ct)
    {
        var said = await Said(ct); var (names, players, _) = said; var you = await You.OfAsync(db, ct);
        foreach (var x in players.Values) if (x.ResetAt is { } reset) book.Resets[x.Id] = reset;
        var taken = new Dictionary<string, int>();
        foreach (var p in book.People.OrderBy(p => p.First).ThenBy(p => p.Id))
        {
            var last = p.Visits.MaxBy(v => v.At)!; p.Visitor = last.Visitor; p.Last = p.Visits.Max(v => v.Last); p.Played = p.Visits.Count(v => v.Opened); p.Minutes = p.Visits.Where(v => v.Opened).Sum(v => v.Minutes); p.Here = p.Visits.Any(v => v.Here);
            // where and on what they first came: it stays with them, wherever they go
            var first = p.Visits.FirstOrDefault(v => v.City != null && !v.Roams) ?? p.Visits.FirstOrDefault(v => v.City != null) ?? p.Visits.FirstOrDefault(v => v.Country != null) ?? p.Visits[0];
            var where = first.City ?? (first.Country is { } c ? Countries.Name(c) : null); var label = where != null ? $"{where}, {Plain(p.Visits[0].Model)}" : Plain(p.Visits[0].Model);
            int n = taken[label] = taken.GetValueOrDefault(label) + 1; p.Label = n > 1 ? $"{label} ({n})" : label;
            Call(p, said);

            p.Face = p.Races.Where(r => r.Racer != null).GroupBy(r => r.Racer!).OrderByDescending(g => g.Count()).ThenByDescending(g => g.Max(r => r.At)).FirstOrDefault()?.Key;
            foreach (var v in p.Visits.Where(v => v.City != null || v.Country != null))
            {
                // a phone carrier's address can be placed cities away, but not in another country
                if (v.Roams && p.Places.Count > 0 && p.Places[^1].Country == v.Country) { p.Places[^1] = p.Places[^1] with { To = v.Last }; continue; }
                if (p.Places.Count > 0 && p.Places[^1] is var here && here.City == v.City && here.Country == v.Country) p.Places[^1] = here with { To = v.Last }; else p.Places.Add(new(v.City, v.Country, v.At, v.Last));
            }
            p.Now = p.Places.Count > 0 ? p.Places[^1] : null;
            p.Devices = [.. p.Visits.GroupBy(v => v.Visitor).Select(g => { var l = g.MaxBy(v => v.At)!; return new Device(g.Key, l.Model, l.Kind, l.App, l.System, g.Any(v => v.Beta), g.Max(v => v.Last), g.Count(v => v.Opened)); }).OrderByDescending(d => d.Last)];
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

    /// <summary>Who knows whom, and who may be one person.</summary>
    async Task Ties(DeskBook book, CancellationToken ct)
    {
        var net = book.Network = await Network.Read(db, ct); await twins.AskAsync(book, db);
        foreach (var n in net.People)
        {
            if (!book.ById.TryGetValue(n.Id, out var p)) continue;
            if (n.By is { } by && book.ById.TryGetValue(by.Id, out var from) && from != p && n.How != Told.Maybe) { p.By = from; p.ByHow = n.How; from.Brought.Add(p); }
            foreach (var t in n.Ties) if (book.ById.TryGetValue(t.Other(n).Id, out var o) && o != p) p.Bonds.Add(new(o, t));
            p.Bonds.Sort((a, b) => (b.Tie.Closeness, b.Tie.Last, b.Who.Id).CompareTo((a.Tie.Closeness, a.Tie.Last, a.Who.Id)));
        }
        Friends(book);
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
        // where nothing said how they came, whoever brought them does
        foreach (var p in book.People) p.Came = p.Visits[0].Came is { How: "app" or "unknown" } && p.By != null ? p.ByHow switch { Told.Room => CameBy("invite", null, null, null, false), Told.Shared => CameBy("share", null, null, null, false), Told.Couch => CameBy("pad", null, null, null, false), _ => CameBy("friend", null, null, null, false) } : p.Visits[0].Came;
        book.Links.Sort((a, b) => (b.At, a.Tag).CompareTo((a.At, b.Tag)));
    }
}
