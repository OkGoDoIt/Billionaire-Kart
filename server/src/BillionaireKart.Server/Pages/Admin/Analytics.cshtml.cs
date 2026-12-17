using System.Globalization;
using System.Text;
using System.Text.Json;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Pages.Admin;

/// <summary>
/// What the game's own analytics say (Web/Tally.cs). The page shows one slice of the data: a span of time, narrowed
/// by whatever has been clicked (a track, a device, a racer). Every figure on it is for that slice, beside the same
/// span before it. The address holds the whole state, so any view can be bookmarked or sent:
/// <c>?days=30&amp;track=davos&amp;device=phone&amp;by=racer&amp;sort=quit</c>. Days are UTC, as in the rest of the admin.
/// </summary>
public sealed partial class AnalyticsModel(KartDb db, Networks networks) : PageModel
{
    /// <summary>The page's sections. Each looks at the same slice; the address's <c>view</c> says which is open.</summary>
    public static readonly (string Key, string Label)[] Views =
        [("", "Overview"), ("people", "People"), ("journeys", "Journeys"), ("network", "Network"), ("arriving", "Arriving"), ("returning", "Coming back"), ("sharing", "Sharing"), ("racing", "Fun and balance"), ("online", "Online"), ("devices", "Devices"), ("health", "Health")];
    public string View { get; private set; } = "";

    public static readonly (int Days, string Label)[] Ranges = [(1, "24 hours"), (7, "7 days"), (30, "30 days"), (90, "90 days"), (365, "1 year")];
    /// <summary>A track needs this many races before its quit rate is called out, and this is the rate that is.</summary>
    public const int EnoughRaces = 20;
    public const double HighQuitRate = 0.2;
    public const int GaveUpParts = 12;

    public sealed record Finding(bool Watch, string Text, string? LinkText = null, string? Link = null);
    public sealed record VisitRow(AnalyticsVisit Visit, IReadOnlyList<string> Tracks, int Races);

    public int Days { get; private set; } = 30;
    public string RangeName => Ranges.First(r => r.Days == Days).Label;
    public Dictionary<string, string> Filters { get; } = [];
    public Dimension By { get; private set; } = Dimension.All[0];
    public string Sort { get; private set; } = "";
    public Slice Slice { get; private set; } = null!;
    public TimeSpan Step { get; private set; }

    public int PlayingNow { get; private set; }
    public Figures Now { get; private set; } = new();
    public Figures Before { get; private set; } = new();
    public List<Bucket> Series { get; private set; } = [];
    public List<Bucket> SeriesBefore { get; private set; } = [];
    public Funnel? Funnel { get; private set; }
    public List<Figures> Tracks { get; private set; } = [];
    /// <summary>Set when the slice is one track: where its races were given up, and where its players placed.</summary>
    public string? Track { get; private set; }
    public int[] GaveUp { get; private set; } = [];
    public int[] Places { get; private set; } = [];
    public int Laps { get; private set; } = 3;
    public List<(Dimension Dim, List<Figures> Rows)> Glance { get; } = [];
    public List<Figures> Breakdown { get; private set; } = [];
    public List<Finding> Findings { get; } = [];
    public List<ErrorRow> Errors { get; private set; } = [];
    public List<VisitRow> Latest { get; private set; } = [];
    public bool Empty => Now.Visits == 0 && Now.Races == 0 && NetPeople.Count == 0 && PeopleRows.Count == 0 && FunnelRows.All(r => r.N == 0);

    /// <summary>The dimensions not already narrowed to one value: the ways the slice can still be cut.</summary>
    public IEnumerable<Dimension> Open => Dimension.All.Where(d => !Filters.ContainsKey(d.Key));

    void ReadState(int days, string? by, string? sort, string? view)
    {
        View = Views.Any(v => v.Key == view) ? view! : "";
        Days = Ranges.Any(r => r.Days == days) ? days : 30;
        foreach (var d in Dimension.All)
            if (Request.Query.TryGetValue(d.Key, out var v) && v.Count > 0 && v[0] is { Length: <= Dimension.MaxValue } value) Filters[d.Key] = value;
        By = Open.FirstOrDefault(d => d.Key == by) ?? Open.FirstOrDefault(d => d.Key != "track") ?? Open.First();
        Sort = sort is "people" or "visits" or "finished" or "quit" or "place" or "time" or "fps" ? sort : "";

        // A rolling 24 hours. Longer ranges follow calendar days, with the last day still filling.
        var now = DateTimeOffset.UtcNow;
        Step = Days == 1 ? TimeSpan.FromHours(1) : TimeSpan.FromDays(Days == 365 ? 7 : 1);
        var today = new DateTimeOffset(now.UtcDateTime.Date, TimeSpan.Zero);
        var from = Days == 1 ? now.AddDays(-1) : today - Step * (Days == 365 ? 51 : Days - 1);
        Slice = new Slice(from, now, Filters);
    }

    public async Task OnGetAsync(int days = 30, string? by = null, string? sort = null, string? view = null)
    {
        ReadState(days, by, sort, view);
        // The overview can be reloaded as soon as another device reports its player or account.
        if (View.Length == 0) await SamePerson.RefreshAsync(db);
        else await SamePerson.CatchUpAsync(db);
        var span = Step * (Days == 1 ? 24 : Days == 365 ? 52 : Days);
        var before = Slice.Over(Slice.From - span, Slice.To - span);   // the same span, one span earlier, cut off at the same time of day
        Earlier = before;

        var lately = DateTimeOffset.UtcNow.AddSeconds(-150);   // the game says it is still open once a minute while it is on screen
        PlayingNow = await db.AnalyticsVisits.Where(v => !v.Automated && v.Opened && v.LastSeenAt > lately)
            .Select(v => v.PersonId).Distinct().CountAsync();
        Now = await Slice.Totals(db);
        Before = await before.Totals(db);
        Series = await Slice.Series(db, Step);
        SeriesBefore = await before.Series(db, Step);
        if (View.Length > 0)
        {
            // the front page's visits count in these two, so they can have something to show when nobody has played
            if (View is "people" or "journeys" or "network") { await (View switch { "people" => LoadPeople(), "journeys" => LoadJourneys(), _ => LoadNetwork(networks) }); return; }
            if (!Empty) await (View switch { "arriving" => LoadArriving(), "devices" => LoadDevices(), "returning" => LoadReturning(), "sharing" => LoadSharing(), "racing" => LoadRacing(), "online" => LoadOnline(), _ => LoadHealth() });
            return;
        }
        if (!Slice.HasRaceFilter) Funnel = await Slice.Funnel(db);   // narrowed to certain races, every visit has raced: the steps say nothing

        if (Filters.TryGetValue("track", out var track))
        {
            Track = track;
            GaveUp = new int[GaveUpParts];
            foreach (var t in await Slice.GaveUpAt(db, GaveUpParts)) if (t.Key >= 1 && t.Key <= GaveUpParts) GaveUp[t.Key - 1] = t.N;
            Places = new int[8];
            foreach (var t in await Slice.Places(db)) if (t.Key >= 1 && t.Key <= 8) Places[t.Key - 1] = t.N;
            Laps = await Slice.Laps(db);
        }
        else Tracks = await Slice.By(db, Dimension.ByKey["track"]);

        foreach (var key in new[] { "device", "arrived" })
            if (!Filters.ContainsKey(key)) Glance.Add((Dimension.ByKey[key], await Slice.By(db, Dimension.ByKey[key])));

        Breakdown = Sorted(await Slice.By(db, By));
        Errors = await Slice.Errors(db);
        var latest = await Slice.Latest(db, 12);
        var raced = await Slice.TracksRaced(db, latest.Select(v => v.Id).ToList());
        Latest = latest.Select(v => new VisitRow(v, raced[v.Id].Distinct().Take(4).ToList(), raced[v.Id].Count())).ToList();
        Find();
    }

    List<Figures> Sorted(List<Figures> rows) => (Sort switch
    {
        "people" => rows.OrderByDescending(r => r.PeopleRacing),
        "visits" => rows.OrderByDescending(r => r.Visits),
        "finished" => rows.OrderByDescending(r => r.FinishRate ?? -1),
        "quit" => rows.OrderByDescending(r => r.QuitRate ?? -1),
        "place" => rows.OrderBy(r => r.Place ?? 99),
        "time" => rows.OrderByDescending(r => r.MedianSeconds),
        "fps" => rows.OrderBy(r => r.Fps ?? 999),
        _ => By.OfRace ? rows.OrderByDescending(r => r.Races) : rows.OrderByDescending(r => r.Visits).ThenByDescending(r => r.Races),
    }).ToList();

    /// <summary>The steps from opening the game to racing, with the share of visits lost before each next one.</summary>
    public (string Label, int N)[] Steps => Funnel is not { } f ? [] :
        [("Opened the game", f.Visits), ("Saw it load", f.Loaded), ("Reached the main menu", f.Menu), ("Started a race", f.Started), ("Finished a race", f.Finished), ("Finished two or more", f.Twice)];
    public double Lost(int step) => Steps[step - 1].N > 0 ? 1 - (double)Steps[step].N / Steps[step - 1].N : 0;
    public int WorstStep => Steps.Length == 0 ? 0 : Enumerable.Range(1, Steps.Length - 1).MaxBy(Lost);

    public bool Watch(Figures f) => f.Races >= EnoughRaces && f.QuitRate >= HighQuitRate;

    /// <summary>What stands out in the slice, in plain words. Each line is worked out from the figures on the page and left out when there is too little to say it.</summary>
    void Find()
    {
        if (Empty) return;
        if (Funnel is { Visits: > 0 } f && Now.Races > 0)
        {
            Findings.Add(new(false, $"{Fmt.Share(f.Started, f.Visits)} of visits got as far as a race, and {Fmt.Share(Now.Finished, Now.Races)} of races were finished."));
            int w = WorstStep;
            if (Lost(w) >= 0.15)
                Findings.Add(new(true, w switch
                {
                    1 => $"The biggest loss is while it loads: {Fmt.Rate(Lost(w))} of visits leave before the game appears.",
                    2 => $"The biggest loss is at the title screen: {Fmt.Rate(Lost(w))} of visits that see it never reach the main menu.",
                    3 => $"The biggest loss is at the menu: {Fmt.Rate(Lost(w))} of visits that reach it never start a race.",
                    4 => $"The biggest loss is mid-race: {Fmt.Rate(Lost(w))} of visits that start a race never finish one.",
                    _ => $"The biggest loss is after one race: {Fmt.Rate(Lost(w))} of visits that finish a race stop there.",
                }));
        }
        else if (Now.Races > 0)
            Findings.Add(new(false, $"{Fmt.Share(Now.Finished, Now.Races)} of these races were finished, and {Fmt.Share(Now.Quit, Now.Races)} were quit."));

        if (Tracks.Where(Watch).MaxBy(t => t.QuitRate) is { } worst)
            Findings.Add(new(true, $" loses the most starters: {Fmt.Rate(worst.QuitRate)} quit before the end.", Names.Track(worst.Value), Link(add: ("track", worst.Value))));
        else if (Track != null && Now.Races >= EnoughRaces && GaveUp.Sum() >= 5)
        {
            int part = Array.IndexOf(GaveUp, GaveUp.Max()), lap = part * Laps / GaveUpParts + 1;
            Findings.Add(new(true, $"Races given up here mostly end on lap {lap}."));
        }

        var devices = Glance.Where(g => g.Dim.Key == "device").SelectMany(g => g.Rows).Where(r => r.Races >= EnoughRaces && r.Fps != null).ToList();
        if (devices is { Count: >= 2 })
        {
            var slow = devices.MinBy(r => r.Fps)!; var fast = devices.MaxBy(r => r.Fps)!;
            if (fast.Fps - slow.Fps >= 5)
                Findings.Add(new(slow.Fps < 40, $"{Plural(Dimension.ByKey["device"].NameOf(fast.Value))} run at {fast.Fps:0} frames a second; {Plural(Dimension.ByKey["device"].NameOf(slow.Value)).ToLowerInvariant()} at {slow.Fps:0}."));
        }

        if (Series.Count > 2 && Series.MaxBy(b => b.PeopleRacing) is { PeopleRacing: > 0 } peak &&
            peak.PeopleRacing >= 2 * Series.Average(b => b.PeopleRacing) && Series.Count(b => b.PeopleRacing == peak.PeopleRacing) == 1)
            Findings.Add(new(false, $"The busiest {(Days == 1 ? "hour" : Days == 365 ? "week" : "day")} was {BucketName(peak.At)}, with {Fmt.People(peak.PeopleRacing)}."));

        if (Errors.Count > 0)
            Findings.Add(new(true, $"{Fmt.Count(Errors.Sum(e => e.Times))} script {(Errors.Sum(e => e.Times) == 1 ? "error" : "errors")} reached players.", "See them", "#errors"));
    }

    static string Plural(string noun) => noun.EndsWith('s') ? noun : noun + "s";

    public string BucketName(DateTimeOffset t) => Days == 1 ? t.UtcDateTime.ToString("MMM d, HH:mm", CultureInfo.InvariantCulture)
        : Days == 365 ? "the week of " + t.UtcDateTime.ToString("MMM d", CultureInfo.InvariantCulture) : t.UtcDateTime.ToString("MMM d", CultureInfo.InvariantCulture);
    string AxisLabel(DateTimeOffset t) => Days == 1 ? t.UtcDateTime.ToString("HH:mm", CultureInfo.InvariantCulture) : t.UtcDateTime.ToString("MMM d", CultureInfo.InvariantCulture);

    /// <summary>The chart's data, as the charts script reads it: this span's people beside the span before.</summary>
    public string TrendJson(Func<Bucket, double> figure, string name, string format = "count") => JsonSerializer.Serialize(new
    {
        title = name, format,
        labels = Series.Select(b => AxisLabel(b.At)),
        series = new object[]
        {
            new { name = $"The {RangeName} before", muted = true, values = SeriesBefore.Take(Series.Count).Select(figure) },
            new { name, values = Series.Select(figure) },
        },
    });

    public string Spark(Func<Bucket, double> figure) => string.Join(',', Series.Select(b => figure(b).ToString("0.###", CultureInfo.InvariantCulture)));

    /// <summary>This page's address with one thing changed: a filter added or removed, another range, another cut, another order.</summary>
    public string Link(int? days = null, (string Key, string Value)? add = null, string? remove = null, string? by = null, string? sort = null, bool clear = false, string? view = null)
    {
        var q = new List<KeyValuePair<string, string?>> { new("days", (days ?? Days).ToString(CultureInfo.InvariantCulture)) };
        if ((view ?? View) is { Length: > 0 } section) q.Add(new("view", section));
        if (!clear) foreach (var (k, v) in Filters.OrderBy(f => f.Key)) if (k != remove && k != add?.Key) q.Add(new(k, v));
        if (add is { } a) q.Add(new(a.Key, a.Value));
        // the cut and its order belong to the overview's table; the other sections' addresses stay short
        if ((view ?? View).Length == 0 || by != null)
        {
            var cut = by ?? By.Key;
            if (cut != add?.Key) q.Add(new("by", cut));
            if ((sort ?? (by == null ? Sort : "")) is { Length: > 0 } order) q.Add(new("sort", order));
        }
        return "/admin/analytics" + QueryString.Create(q);
    }

    /// <summary>Every stored event in the range with its visit, as CSV, for analysis elsewhere. Automated visits are included and marked.</summary>
    public async Task<IActionResult> OnGetExportAsync(int days = 30)
    {
        days = Ranges.Any(r => r.Days == days) ? days : 30;
        var since = DateTimeOffset.UtcNow.AddDays(-days);
        Response.ContentType = "text/csv; charset=utf-8";
        Response.Headers.ContentDisposition = $"attachment; filename=\"billionaire-kart-events-{days}d-{DateTimeOffset.UtcNow:yyyyMMdd}.csv\"";
        await using var writer = new StreamWriter(Response.Body, new UTF8Encoding(false));
        await writer.WriteLineAsync("at,visit_id,visitor_id,player_id,seq,name,props,automated,installed,device,platform,browser,language,landing,referrer_host,utm_source,build,country,region,city,latitude,longitude,channel,source,returning,model,system,connection,provider,opened_game");
        var rows = from e in db.AnalyticsEvents.AsNoTracking()
                   join v in db.AnalyticsVisits.AsNoTracking() on e.VisitId equals v.Id
                   where e.At >= since
                   orderby e.At, e.Id
                   select new { e.At, e.VisitId, e.VisitorId, v.PlayerId, e.Seq, e.Name, e.Props, v.Automated, v.Standalone, v.Device, v.Platform, v.Browser, v.Language, v.Landing, v.ReferrerHost, v.UtmSource, v.Build, v.Country, v.Region, v.City, v.Latitude, v.Longitude, v.Channel, v.Source, v.Back, v.Model, v.System, v.Connection, v.Provider, v.Opened };
        await foreach (var r in rows.AsAsyncEnumerable().WithCancellation(HttpContext.RequestAborted))
        {
            await writer.WriteLineAsync(string.Join(',', new[]
            {
                r.At.UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ss.fffZ", CultureInfo.InvariantCulture), r.VisitId.ToString(), r.VisitorId.ToString(), r.PlayerId?.ToString() ?? "",
                r.Seq.ToString(CultureInfo.InvariantCulture), r.Name, r.Props, r.Automated ? "true" : "false", r.Standalone && r.Browser != "app" ? "true" : "false",
                r.Device ?? "", r.Platform ?? "", r.Browser ?? "", r.Language ?? "", r.Landing ?? "", r.ReferrerHost ?? "", r.UtmSource ?? "", r.Build ?? "",
                r.Country ?? "", r.Region ?? "", r.City ?? "", r.Latitude?.ToString(CultureInfo.InvariantCulture) ?? "", r.Longitude?.ToString(CultureInfo.InvariantCulture) ?? "", r.Channel ?? "", r.Source ?? "", r.Back ? "true" : "false", r.Model ?? "", r.System ?? "", r.Connection ?? "", r.Provider ?? "", r.Opened ? "true" : "false",
            }.Select(Csv)));
        }
        await writer.FlushAsync();
        return new EmptyResult();
    }

    /// <summary>A CSV field. A value a spreadsheet would run as a formula is kept as text.</summary>
    static string Csv(string s)
    {
        if (s.Length > 0 && s[0] is '=' or '+' or '-' or '@') s = "'" + s;
        return s.IndexOfAny([',', '"', '\n', '\r']) < 0 ? s : "\"" + s.Replace("\"", "\"\"") + "\"";
    }
}
