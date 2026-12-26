using System.Text.Json;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Web;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Desk;

/// <summary>One visit in full: what it was made on and from where, every step in order, and all that the game sent, also as a file.</summary>
public static class VisitPage
{
    /// <summary>In an id, between whose visit it is and which: "PERSON@visit-VISIT".</summary>
    public const string Mark = "@visit-";
    const int AtOnce = 100, Most = 5000;
    sealed record Full(AnalyticsVisit Row, List<AnalyticsEvent> Events);

    public static Ask To(Screen d, Person p, Guid visit) => (d.Ask.Place is Place.People or Place.Today && d.List.Key != NotPlayers.List.Key ? d.Ask : d.To(p)) with { Id = $"{p.Key}{Mark}{visit}" };
    static Guid? Asked(string? id) => id?.IndexOf(Mark, StringComparison.Ordinal) is >= 0 and var at && Guid.TryParse(id[(at + Mark.Length)..], out var g) ? g : null;

    public static void Prepare() => Preparations.Add(async d =>
    {
        if (d.Ask.Place is not (Place.People or Place.Today) || Asked(d.Ask.Id) is not { } id) return; var db = d.Get<KartDb>();
        if (await db.AnalyticsVisits.AsNoTracking().FirstOrDefaultAsync(v => v.Id == id) is { } row) d.Put(new Full(row, await db.AnalyticsEvents.AsNoTracking().Where(e => e.VisitId == id).OrderBy(e => e.Seq).Take(Most).ToListAsync()));
    });

    public static Page Of(View view, string id)
    {
        var d = view.Screen; var b = d.Book; if (d.Ready<Full>() is not { } full || full.Row.Id != Asked(id)) return Page.Gone("This visit is not here any more.");
        var row = full.Row; var v = b.ById.GetValueOrDefault(row.PersonId)?.Visits.FirstOrDefault(x => x.Id == row.Id); var left = v == null ? b.LeftOut.FirstOrDefault(l => l.Id == row.PersonId) : null; bool app = row.Browser == "app";
        var whose = v?.P is { } p ? Markup.Of($"<a class=\"lk\" href=\"{(d.List.Key == NotPlayers.List.Key ? d.To(p) : d.Ask with { Id = p.Key })}\">{Draw.Name(p)}</a>") : left != null ? Markup.Of($"<a class=\"lk\" href=\"{NotPlayers.To(d, left)}\">{left.Name ?? left.What}</a>") : null;
        var model = v?.Model ?? BookLoader.ModelOf(row.Model, row.Device, row.Platform, app); var plays = v?.App ?? BookLoader.AppOf(row.Browser, row.Standalone);
        var races = v?.Races ?? []; int seconds = row.ActiveSeconds; var said = JsonDocument.Parse(row.Context).RootElement;
        var lead = Markup.Of($"<b>{(!row.Opened ? "Only saw the website" + (v != null && v.Reading * 60 >= 1 ? $" for {Say.Minutes(v.Reading)}" : "") : Say.Cap(Say.Minutes(seconds / 60.0)))}</b>{(row.Opened ? " in the game" : "")}{(races.Count > 0 ? $", with {Say.Races(races.Count)}{(races.Count(r => r.Place == 1) is > 0 and var won ? $", {(won == races.Count ? won == 1 ? "won" : "all won" : $"{won} won")}" : "")}" : row.Opened && v != null ? ", without a race" : "")}.");
        return new(Say.Cap(Say.WhenFull(row.StartedAt)), Markup.Of($"""
            <div class="hd do-top up-do"><div style="grid-column:span 2"><p class="kind">Visit{(whose != null ? Markup.Of($" by {whose}") : null)}</p><h1>{Say.DayHead(DeskClock.Day(row.StartedAt))}, {Say.Time(row.StartedAt)}</h1></div>
            <div class="do"><a class="btn" href="/admin/visit/{row.Id}.json" download>Download</a></div></div>
            <p class="lead">{lead}</p>{(row.Automated ? Markup.Of($"<p class=\"notc\">Not counted: {Say.Low(NotPlayers.Reason(left?.Why ?? row.LeftOut ?? "").Name)}</p>") : null)}
            <div class="secs">{PersonPage.Sec("On", On(d, row, v, model, plays))}{PersonPage.Sec("From", From(d, row, v))}{PersonPage.Sec("Step by step", Steps(d, full, v))}</div>
            <div class="folds">{PersonPage.Fold("sent", "Everything the game sent", full.Events.Count, full.Events.Count == 0 ? Markup.Empty : Markup.Of($"<div class=\"raw\" data-hold=\"sent-{row.Id}-{full.Events.Count}\">{Sent(full, 0)}</div>"))}{PersonPage.Fold("said", "What the device said", null, Said(said, row.UserAgent))}</div>
            """));
    }

    static Markup On(Screen d, AnalyticsVisit row, Visit? v, string model, string app)
    {
        var bits = new[] { row.System, v?.Version ?? null, v is { Beta: true } ? "TestFlight" : null, v?.Language is { } l ? "in " + Dims.All["language"].Label(d.Book, l) : null }.OfType<string>().ToList();
        return Markup.Of($"<p class=\"big\"><b>{(v != null ? Markup.Of($"<a class=\"lk\" href=\"{d.ToDevice(model)}\">{model}</a>") : Markup.Of($"{model}"))}</b> {PersonPage.InApp(app)}</p><p class=\"m\">{string.Join(", ", bits)}{(v?.Release is { } r ? Markup.Of($"{(bits.Count > 0 ? ", " : "")}<a class=\"lk\" href=\"{d.To(r)}\">release of {r.Name}</a>") : null)}{(v?.Load is double s ? $"{(bits.Count > 0 || v.Release != null ? ", " : "")}loaded in {s.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture)} s" : "")}</p>");
    }
    static Markup From(Screen d, AnalyticsVisit row, Visit? v)
    {
        var place = string.Join(", ", new[] { row.City, row.Region != row.City ? row.Region : null, row.Country is { } c ? Countries.Name(c) : null }.OfType<string>());
        var net = row.Connection != null || row.Provider != null ? string.Join(" ", new[] { row.Connection != null ? Say.Cap(Dims.All["connection"].Label(d.Book, row.Connection)) : null, row.Provider != null ? (row.Connection != null ? "from " : "Through ") + row.Provider : null }.OfType<string>()) : null;
        var came = v?.Came ?? BookLoader.CameBy(row.Channel, row.Source, row.UtmMedium, row.UtmCampaign, row.Browser == "app"); bool you = v?.P is { You: true }; var way = came.How switch { "unknown" => $"Nothing says what brought {(you ? "you" : "them")}", "app" => "Opened our app", _ => "Came from " + (came.Label.StartsWith("A ", StringComparison.Ordinal) ? "a" + came.Label[1..] : came.Label) };
        return Markup.Of($"{(place.Length > 0 ? Markup.Of($"<p class=\"big\"><b>{place}</b> {Draw.Flag(row.Country)}</p>") : null)}<p class=\"m\">{string.Join(". ", new[] { net?.TrimEnd('.'), way, Began(v?.Landed, you, came.How != "unknown"), Around(row.Context, came.How == "unknown", you) }.OfType<string>())}.</p>{(row is { Referrer: { Length: > 0 } link, ReferrerHost: not null } ? Markup.Of($"<p class=\"m s url\">{link}</p>") : null)}");
    }

    /// <summary>What the link carried beside its campaign, and how they got out of the browser of the app it was in (Web/WayOut.cs).</summary>
    static string? Around(string context, bool unknown, bool you)
    {
        using var doc = JsonDocument.Parse(context); string? Of(string name) => doc.RootElement.TryGetProperty(name, out var x) && x.ValueKind == JsonValueKind.String ? x.GetString() : null;
        var tags = new[] { Of("utm_content"), Of("utm_term") }.OfType<string>().ToList(); var them = you ? "your" : "their";
        return string.Join(". ", new[]
        {
            unknown && Of("click") == "fbclid" ? "The link was on Facebook, Instagram, or Threads" : null, tags.Count > 0 ? "Tagged " + string.Join(", ", tags) : null,
            Of("out") switch { null => null, "stayed" => $"Stayed in the app’s own browser", var o => $"Moved on to {them} own browser{(o.EndsWith("-tap", StringComparison.Ordinal) ? " with a press" : " by itself")}" },
        }.OfType<string>()) is { Length: > 0 } s ? s : null;
    }

    /// <summary>"They began on the game page". What the way they came says already is not said again.</summary>
    static string? Began(string? landed, bool you, bool known) => landed switch
    {
        null or "unknown" or "app" => null, "room" or "roomqr" or "challenge" or "resultqr" when known => null, "resume" => "came back to a game that was still open", "installed" or "shortcut" => "opened it from the Home Screen", "pad" or "frompad" => "began with a phone as the controller", "quick" => "began with a quick race",
        "support" or "bench" => "began on " + Entrance.Name(landed), "room" or "roomqr" or "challenge" or "resultqr" or "tracklink" or "license" or "guide" => "began on a " + Say.Low(Entrance.Name(landed)), _ => "began on the " + Say.Low(Entrance.Name(landed)),
    } is { } did ? $"{(you ? "You" : "They")} {did}" : null;

    /// <summary>What happened, in words, with the time since the beginning. A race leads to its page, and what broke to its problem.</summary>
    static Markup Steps(Screen d, Full full, Visit? v)
    {
        var lines = Story.Tell(full.Events, full.Row.StartedAt).Select(l => (Line: l, Of: (Trouble?)null)).ToList(); double At(Report r) => Math.Max(0, (r.At - full.Row.StartedAt).TotalSeconds);
        foreach (var r in Tale.Told(v))
        {
            // the game has told of some of it itself, and of a crash or of standing still it could not
            int own = Told(r.Problem.Kind) is { Length: > 0 } words ? lines.FindIndex(l => l.Of == null && Math.Abs(l.Line.At - At(r)) < 5 && Array.Exists(words, w => l.Line.Text.StartsWith(w, StringComparison.Ordinal))) : -1;
            if (own >= 0) lines[own] = (lines[own].Line, r.Problem); else lines.Insert(lines.FindLastIndex(l => l.Line.At <= At(r)) + 1, (new(At(r), r.Problem.Title, "bad"), r.Problem));
        }
        if (lines.Count == 0) return Markup.Raw("<p class=\"big m\">Nothing more is on record</p>");
        var races = new Queue<long>(full.Events.Where(e => e.Name == "race_start").Select(e => e.Id));   // each has one line that names its track
        return Markup.Of($"<ol class=\"story trail\">{lines.Select(x =>
        {
            var l = x.Line; var r = l.Track != null && races.TryDequeue(out var n) ? d.Book.RaceById.GetValueOrDefault(n) : null; var to = x.Of != null ? d.To(x.Of) : r != null ? d.To(r) : null;
            // nobody left in the middle of a race that a crash ended, and the crash has a line of its own
            bool broke = r != null && l.Text.StartsWith(Story.LeftRace, StringComparison.Ordinal) && Tale.EndOf(r) != null; var text = Markup.Of($"{(broke ? "Started a race on " + l.Text[Story.LeftRace.Length..] : r?.End switch { "going" => "Racing on " + Draw.Track(r.Track), "crashed" => "The game crashed in a race on " + Draw.Track(r.Track), "closed" => "Closed the game in a race on " + Draw.Track(r.Track), _ => l.Text })}");
            return Markup.Of($"<li class=\"{(l.Kind == "bad" && !broke ? "bang" : "")}\"><span class=\"m\">{Clock(l.At)}</span><span>{(l.Track != null ? Glyphs.Of(d.Book, "track", l.Track) : null)}{(to != null ? Markup.Of($"<a class=\"lk\" href=\"{to}\">{text}</a>") : text)}{(string.IsNullOrEmpty(l.Detail) ? null : Markup.Of($" <span class=\"m s\">{l.Detail}</span>"))}</span></li>");
        })}</ol>");
    }
    /// <summary>How the game's own line about a problem begins, for the kinds that it can tell of.</summary>
    static string[] Told(Problems.ProblemKind kind) => kind switch
    {
        Problems.ProblemKind.Error => ["Something broke"], Problems.ProblemKind.File => ["A file did not load"], Problems.ProblemKind.Picture => ["The device took the picture away"], Problems.ProblemKind.Online => ["Lost the connection in a race", "Could not"],
        Problems.ProblemKind.Tv => ["The game did not move to the TV", "The TV was disconnected", "The game left the TV"], _ => [],
    };
    /// <summary>"0:45", "12:03", "1:05:10".</summary>
    static string Clock(double seconds) { var t = TimeSpan.FromSeconds(Math.Clamp(seconds, 0, 1e8)); return t.TotalHours >= 1 ? $"{(int)t.TotalHours}:{t.Minutes:00}:{t.Seconds:00}" : $"{t.Minutes}:{t.Seconds:00}"; }

    public static Markup MoreSent(Screen d, int from) => d.Ready<Full>() is { } full ? Sent(full, from) : Markup.Empty;
    static Markup Sent(Full full, int from) => Markup.Of($"{full.Events.Skip(from).Take(AtOnce).Select(e => Markup.Of($"<div><span class=\"m n\">{Clock((e.At - full.Row.StartedAt).TotalSeconds)}</span><b>{e.Name.Replace('_', ' ')}</b><span>{Words(e.Props)}</span></div>"))}{(from + AtOnce < full.Events.Count ? Markup.Of($"<div class=\"more-rows\" data-part=\"sent\" data-rows=\"{from + AtOnce}\"></div>") : full.Events.Count == Most ? Markup.Of($"<p class=\"m s\">The first {Say.Num(Most)}. The download has all of them.</p>") : null)}");
    static Markup Words(string props) { using var doc = JsonDocument.Parse(props); return Markup.Join(Flat(doc.RootElement, "").Select(x => Markup.Of($"<span><i class=\"m\">{x.Key}</i> {x.Value}</span> "))); }
    static Markup Said(JsonElement context, string? agent) => Markup.Of($"<dl class=\"raw2\">{Flat(context, "").Append(("browser", agent ?? "")).Where(x => x.Item2.Length > 0).Select(x => Markup.Of($"<div><dt class=\"m\">{x.Item1}</dt><dd>{x.Item2}</dd></div>"))}</dl>");
    /// <summary>Every value with the way to it: "hw model" is "iPhone17,1".</summary>
    static IEnumerable<(string Key, string Value)> Flat(JsonElement e, string at) => e.ValueKind switch
    {
        JsonValueKind.Object => e.EnumerateObject().SelectMany(p => Flat(p.Value, at.Length > 0 ? $"{at} {p.Name}" : p.Name)),
        JsonValueKind.Array when e.EnumerateArray().Any(x => x.ValueKind == JsonValueKind.Object) => e.EnumerateArray().SelectMany((x, i) => Flat(x, e.GetArrayLength() > 1 ? $"{at} {i + 1}" : at)),
        JsonValueKind.Array => [(at, string.Join(", ", e.EnumerateArray().Select(x => x.ToString()).Where(x => x.Length > 0)))], JsonValueKind.Null or JsonValueKind.Undefined => [], JsonValueKind.True => [(at, "yes")], JsonValueKind.False => [(at, "no")], _ => [(at, e.ToString())],
    };

    /// <summary>The visit as a file: what is known of it, and every event as the game sent it.</summary>
    public static void Map(WebApplication app) => app.MapGet("/admin/visit/{id:guid}.json", async (Guid id, KartDb db, HttpContext http) =>
    {
        if (await db.AnalyticsVisits.AsNoTracking().FirstOrDefaultAsync(v => v.Id == id) is not { } v) return Results.NotFound();
        var events = await db.AnalyticsEvents.AsNoTracking().Where(e => e.VisitId == id).OrderBy(e => e.Seq).ToListAsync(); http.Response.Headers.CacheControl = "no-store";
        using var said = JsonDocument.Parse(v.Context);
        var file = new
        {
            v.Id, person = v.PersonId, visitor = v.VisitorId, player = v.PlayerId, v.StartedAt, v.LastSeenAt, v.ActiveSeconds, v.Opened, notCounted = v.Automated ? v.LeftOut ?? "yes" : null, v.Model, v.System, v.Browser, v.Standalone, v.Build, v.Language, v.Country, v.Region, v.City, v.Provider, v.Connection, v.Channel, v.Source, v.Referrer, v.UserAgent,
            said = said.RootElement, events = events.Select(e => { using var props = JsonDocument.Parse(e.Props); return new { e.At, e.Name, props = props.RootElement.Clone() }; }),
        };
        return Results.File(JsonSerializer.SerializeToUtf8Bytes(file, new JsonSerializerOptions(JsonSerializerDefaults.Web) { WriteIndented = true }), "application/json", $"visit-{OwnerDay(v.StartedAt)}-{id.ToString()[..8]}.json");
    }).RequireAuthorization(p => p.AddAuthenticationSchemes(AdminAuth.Scheme).RequireAuthenticatedUser());
    static string OwnerDay(DateTimeOffset t) => Span.Key1(DeskClock.Day(t));
}
