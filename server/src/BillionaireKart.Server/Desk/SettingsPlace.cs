using System.Globalization;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Rooms;
using BillionaireKart.Server.Settings;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Desk;

/// <summary>Everything that can be set, with its value in the list and one form beside it.</summary>
public static class SettingsPlace
{
    const string Own = "This admin", LinkId = "link";
    static readonly CultureInfo Us = CultureInfo.InvariantCulture;

    public static readonly IReadOnlyList<DeskList> Lists =
    [
        new(Place.Settings, "all", "Settings", Kind.Settings) { Timeless = true, Hint = "Name of a setting", Empty = "No setting like that.", Gather = Gather, Sheet = Sheet },
    ];

    static Gathered Gather(View v)
    {
        var service = v.Screen.Get<SettingsService>();
        var items = SettingDef.All.Where(s => v.Says(s.Label, s.Group, s.Description, Said(s, service.ValueOf(s.Key)))).Select(s => new Item(s.Key, s.Group, () => Row(s.Label, Said(s, service.ValueOf(s.Key)), Changed(s, service)), "none-face short")).ToList();
        if (v.Says(LinkName, LinkText, Own)) items.Add(new(LinkId, Own, () => Row(LinkName, "", false), "none-face short"));
        if (v.Says("Sign out", "log out", Own)) items.Add(new("signout", Own, () => SignOut(v.Screen, "row short none-face signout")) { Plain = true });
        // asked for by the license of the files that say where an address is (Analytics/Cities.cs)
        if (v.Bare) items.Add(new("by", Own, () => Markup.Raw("<p class=\"set-by m s\">IP Geolocation by <a class=\"lk\" href=\"https://db-ip.com\" target=\"_blank\" rel=\"noopener\">DB-IP</a></p>")) { Plain = true });
        return new(Markup.Empty, items, SettingDef.All.Count);
    }
    static Markup Row(string name, string value, bool changed) => Markup.Of($"<span class=\"nm\">{name}</span><span class=\"tm\">{(changed ? Markup.Of($"<b>{value}</b>") : Markup.Of($"{value}"))}</span>");
    public static Markup SignOut(Screen d, string cls) => Markup.Of($"<form method=\"post\" action=\"/admin/signout\" class=\"act\"><input type=\"hidden\" name=\"{d.Token.Name}\" value=\"{d.Token.Value}\"><button class=\"{cls}\" data-k=\"signout\"><span class=\"nm\">Sign out</span></button></form>");

    // ---- values in words ----
    static string Stored(SettingDef s, string v) => s.Normalize(v).Value ?? v;
    public static bool Changed(SettingDef s, SettingsService service) => Stored(s, service.ValueOf(s.Key)) != Stored(s, s.Default);
    /// <summary>A track's time as it was typed, "1:52.55", so that saving another one does not round it.</summary>
    static string Exact(string v) => decimal.TryParse(v, NumberStyles.Float, Us, out var n) ? n < 60 ? n.ToString("0.0##", Us) : $"{Math.Floor(n / 60):0}:{(n % 60).ToString("00.0##", Us)}" : v;
    static double Num(string v) => double.TryParse(v, NumberStyles.Float, Us, out var n) ? n : 0;
    /// <summary>As it stands in its field: "1,000,000", "1.5".</summary>
    static string Written(double n) => n.ToString("#,0.##########", Us);
    static string Unit(SettingDef s, double n) => s.Unit switch { "" => "", "cc" or "KB" => " " + s.Unit, "percent" => "%", _ => " " + (n == 1 ? s.Unit.TrimEnd('s') : s.Unit) };
    /// <summary>"200", "30 seconds", "$1,000,000", "Relaxed", or "11 of 13".</summary>
    public static string Said(SettingDef s, string v)
    {
        switch (s.Kind)
        {
            case SettingKind.Integer or SettingKind.Number: { double n = Num(v); return n == 0 && s.Zero != null ? s.Zero : s.Unit == "dollars" ? "$" + Written(n) : Written(n) + Unit(s, n); }
            case SettingKind.Choice: return Choice(s, v);
            case SettingKind.TimeZone: return City(v);
            case SettingKind.List: { var on = SettingDef.SplitList(v); var known = Known(s, v); return on.Count == known.Count ? $"All {known.Count}" : $"{on.Count} of {known.Count}"; }
            case SettingKind.Map: return Say.Many(SettingDef.ParseMap(v, out _).Count, "cup");
            case SettingKind.TrackSeconds: return SettingDef.ParseMap(v, out _).Count(x => x.Value[0] != "0") is > 0 and var n1 ? Say.Many(n1, "track") : "None set";
            default: throw new ArgumentOutOfRangeException(nameof(s));
        }
    }
    static string Choice(SettingDef s, string v) => s.Unit != "" ? $"{v} {s.Unit}" : Say.Cap(Dims.Skill(v));
    /// <summary>"America/Los_Angeles" as "Los Angeles", and "America/Indiana/Knox" as "Knox, Indiana".</summary>
    static string City(string zone) => string.Join(", ", zone.Split('/').Skip(1).Reverse()).Replace('_', ' ');
    /// <summary>The same amount in a larger unit, where it comes out even: "8 minutes" for 480 seconds.</summary>
    static string? Larger(SettingDef s, double n)
    {
        var (by, one) = s.Unit switch { "seconds" => (60, "minute"), "minutes" => (60, "hour"), "hours" => (24, "day"), "days" => (365, "year"), _ => (0, "") };
        return by > 0 && n >= by && n % by == 0 && (n > by || by != 60 || s.Unit == "minutes") ? Say.Many((int)(n / by), one) : null;
    }
    /// <summary>What a list can hold: what the game has, and whatever is in it.</summary>
    static List<string> Known(SettingDef s, string v) => [.. SettingDef.SplitList(s.Default).Union(SettingDef.SplitList(v))];

    // ---- the page ----
    /// <summary>When a setting was last changed.</summary>
    sealed record Touched(DateTimeOffset At);
    static SettingsPlace() => Preparations.Add(async d =>
    {
        if (d.Ask.Place != Place.Settings || Shell.Picked(d) is not { } id || !SettingDef.ByKey.ContainsKey(id)) return;
        if (await d.Get<KartDb>().Settings.AsNoTracking().Where(s => s.Key == id).Select(s => (DateTimeOffset?)s.UpdatedAt).FirstOrDefaultAsync() is { } at) d.Put(new Touched(at));
    });

    static Page? Sheet(View v, string id)
    {
        var d = v.Screen; if (id == LinkId) return new(LinkName, LinkPage(d)); if (!SettingDef.ByKey.TryGetValue(id, out var s)) return null;
        var service = d.Get<SettingsService>(); var value = service.ValueOf(id); bool changed = Changed(s, service); var wrong = d.Said?.Wrong is { } w && w.Form == id ? w : null;
        var back = changed ? Acts.Button(d, "setting", s.Kind is SettingKind.Integer or SettingKind.Number or SettingKind.Choice or SettingKind.TimeZone ? $"Back to {Said(s, s.Default)}" : "Put it back", new() { ["id"] = id, ["raw"] = s.Default }, key: "back-" + id) : null;
        return new(s.Label, Markup.Of($"""
            <p class="kind s m">{s.Group}</p><h1 class="set-h">{s.Label}</h1><p class="set-t">{s.Description}</p>
            {Form(d, s, value, wrong)}
            <div class="secs">{(!changed && s.Kind == SettingKind.Map ? null : Sec("It comes with", Markup.Of($"<p class=\"big\">{Comes(s)}</p>{(back == null ? null : Markup.Of($"<div class=\"acts\">{back}</div>"))}")))}
            {(changed && d.Ready<Touched>() is { } t ? Sec("Changed", Markup.Of($"<p class=\"big\">{Say.WhenFull(t.At)}</p>")) : null)}
            {(s.Applies.Length > 0 ? Sec("A change counts", Markup.Of($"<p class=\"big\">{s.Applies}</p>")) : null)}
            {(Now(d, s) is { } now ? Sec("Now", Markup.Of($"<p class=\"big\">{now}</p>")) : null)}</div>
            """));
    }
    static Markup Sec(string name, Markup body) => Markup.Of($"<section class=\"sec\"><h2>{name}</h2><div>{body}</div></section>");
    static Markup Comes(SettingDef s) => s.Kind switch
    {
        SettingKind.Integer or SettingKind.Number => Markup.Of($"{Said(s, s.Default)}{(Larger(s, Num(s.Default)) is { } l ? Markup.Of($"<span class=\"m\">, which is {l}</span>") : null)}"),
        SettingKind.List => Markup.Of($"All {SettingDef.SplitList(s.Default).Count}"), SettingKind.TrackSeconds => Markup.Of($"Nothing set"),
        SettingKind.Map => Markup.Join(SettingDef.ParseMap(s.Default, out _).Select(c => Markup.Of($"<span class=\"set-cup\"><b>{Names.Cup(c.Key)}:</b> {Say.List(c.Value.Select(Names.Track))}</span>"))),
        _ => Markup.Of($"{Said(s, s.Default)}"),
    };
    /// <summary>What there is at this moment of what the setting is about.</summary>
    static string? Now(Screen d, SettingDef s)
    {
        switch (s.Key)
        {
            case "MaxRooms": return d.Get<RoomManager>().Rooms.Count is var n && n == 1 ? "1 room is open." : $"{(n == 0 ? "No" : Say.Num(n))} rooms are open.";
            case "FrontPageTotalsFrom": return d.Book.Races.Count(r => r.Finished) is > 0 and var f ? $"{Say.Many(f, "finish", "finishes")} so far." : "No finishes yet.";
            case "AdminTimeZone": return $"It is {Say.Time(DeskClock.Now)} on {Say.Weekday(DeskClock.Today)} there.";
            case "AnalyticsKeepDays": return d.Book.Visits.Count == 0 ? "No visits yet." : $"{Say.Many(d.Book.Visits.Count, "visit")}, the oldest from {Say.Date(d.Book.Begins)}.";
            case "ShareKeepDays": return d.Book.Shares.Count == 0 ? "No shared results." : $"{Say.Many(d.Book.Shares.Count, "shared result")}, the oldest from {Say.Date(d.Book.Shares.Min(x => x.At))}.";
            case "ProblemKeepDays": return d.Book.Reports.Count == 0 ? "No reports." : $"{Say.Many(d.Book.Reports.Count, "report")}, the oldest from {Say.Date(d.Book.Reports[0].At)}.";
            default: return null;
        }
    }

    // ---- the field for each kind ----
    static Markup Form(Screen d, SettingDef s, string value, Wrong? wrong)
    {
        string Typed(string field, string now) => wrong == null ? now : wrong.Typed.GetValueOrDefault(field, "");
        Markup Bad(string field) => wrong is { Agree: null } && wrong.Field == field ? Markup.Raw(" aria-invalid=\"true\" aria-describedby=\"set-say\"") : Markup.Empty;
        var why = wrong == null ? null : Markup.Of($"<p class=\"set-bad\" id=\"set-say\" role=\"alert\">{wrong.Say}</p>"); Markup? At(Func<string, bool> field) => why != null && field(wrong!.Field) ? why : null;
        var save = wrong?.Agree is { } agree ? Markup.Of($"<input type=\"hidden\" name=\"agree\" value=\"{agree}\"><button class=\"btn bad\" data-k=\"save\">Delete and save</button>") : Markup.Raw("<button class=\"btn go\" data-k=\"save\">Save</button>");
        Markup inner;
        switch (s.Kind)
        {
            case SettingKind.Integer or SettingKind.Number:
                bool dollars = s.Unit == "dollars"; var size = Math.Max(6, Written(s.Max).Length + 1);
                inner = Markup.Of($"<div class=\"set-row\"><label class=\"vh\" for=\"v\">{s.Label}</label>{(dollars ? Markup.Raw("<span class=\"set-u\">$</span>") : null)}<input class=\"field\" id=\"v\" name=\"value\" inputmode=\"{(s.Kind == SettingKind.Integer ? "numeric" : "decimal")}\" autocomplete=\"off\" style=\"width:calc({size}ch + 26px)\" value=\"{Typed("value", Written(Num(value)))}\"{(wrong is { Agree: null } ? Bad("value") : Markup.Raw(" aria-describedby=\"set-say\""))}>{(s.Unit is "" or "dollars" ? null : Markup.Of($"<span class=\"set-u\">{(s.Unit == "percent" ? "%" : s.Unit)}</span>"))}{save}</div>{why ?? Markup.Of($"<p class=\"set-n\" id=\"set-say\">{Limits(s)}</p>")}");
                break;
            case SettingKind.Choice:
                inner = Markup.Of($"<div class=\"set-row\"><fieldset class=\"set-seg\"><legend class=\"vh\">{s.Label}</legend>{s.Choices!.Select(c => Markup.Of($"<label><input type=\"radio\" name=\"value\" value=\"{c}\"{(c == Typed("value", value) ? Markup.Raw(" checked") : null)}><span>{Choice(s, c)}</span></label>"))}</fieldset>{save}</div>{why}");
                break;
            case SettingKind.TimeZone:
                inner = Markup.Of($"<div class=\"set-row\"><label class=\"vh\" for=\"v\">{s.Label}</label><select class=\"field\" id=\"v\" name=\"value\">{OwnerTime.Places.GroupBy(p => p.Split('/')[0]).Select(g => Markup.Of($"<optgroup label=\"{g.Key}\">{g.OrderBy(City, StringComparer.Ordinal).Select(p => Markup.Of($"<option value=\"{p}\"{(p == value ? Markup.Raw(" selected") : null)}>{City(p)}</option>"))}</optgroup>"))}</select>{save}</div>{why}");
                break;
            case SettingKind.List:
                var on = (wrong == null ? SettingDef.SplitList(value) : [.. wrong.Typed.Keys.Where(k => k.StartsWith("on:", StringComparison.Ordinal)).Select(k => k[3..])]).ToHashSet(); bool tracks = s.Key == "Tracks";
                inner = Markup.Of($"<fieldset class=\"set-many {(tracks ? "wide" : "")}\"><legend class=\"vh\">{s.Label}</legend>{Known(s, value).Select(id => Markup.Of($"<label><input type=\"checkbox\" name=\"on:{id}\" value=\"yes\"{(on.Contains(id) ? Markup.Raw(" checked") : null)}>{(tracks ? Draw.TrackPicture(id) : Draw.RacerPicture(id))}<span>{(tracks ? Names.Track(id) : Names.Racer(id))}</span><i class=\"box\">{Draw.Icon("check")}</i></label>"))}</fieldset>{why}<div class=\"acts\">{save}</div>");
                break;
            case SettingKind.Map:
                var all = SettingDef.AllTracks.Union(SettingDef.SplitList(d.Settings.Tracks.Count > 0 ? string.Join(' ', d.Settings.Tracks) : "")).ToList();
                inner = Markup.Of($"{SettingDef.ParseMap(value, out _).Select(c => Markup.Of($"<fieldset class=\"set-four\"><legend>{Names.Cup(c.Key)}</legend>{c.Value.Select((t, i) => (Now: Typed($"cup:{c.Key}:{i}", t), Name: $"cup:{c.Key}:{i}", I: i)).Select(x => Markup.Of($"<label><span class=\"m n\">{x.I + 1}</span><select class=\"field\" name=\"{x.Name}\" aria-label=\"{Names.Cup(c.Key)}, race {x.I + 1}\"{Bad(x.Name)}>{all.Union([x.Now]).Where(t => t.Length > 0).Select(t => Markup.Of($"<option value=\"{t}\"{(t == x.Now ? Markup.Raw(" selected") : null)}>{Names.Track(t)}</option>"))}</select></label>"))}{At(f => f.StartsWith($"cup:{c.Key}:", StringComparison.Ordinal))}</fieldset>"))}{At(f => !f.StartsWith("cup:", StringComparison.Ordinal))}<div class=\"acts\">{save}</div>");
                break;
            case SettingKind.TrackSeconds:
                var set = SettingDef.ParseMap(value, out _); var fastest = d.Book.Keep("set:fastest", () => d.Book.Races.Where(r => r.Online && r.Mode != "timetrial" && r.Seconds > 0 && r.Track != null).GroupBy(r => r.Track!).ToDictionary(g => g.Key, g => g.Min(r => r.Seconds!.Value)));
                inner = Markup.Of($"<div class=\"set-secs\">{SettingDef.AllTracks.Union(set.Keys).Select(t => Markup.Of($"<div class=\"rr\">{Draw.TrackPicture(t)}<label for=\"t-{t}\"><span class=\"nm\">{Names.Track(t)}</span>{(fastest.TryGetValue(t, out var f) ? Markup.Of($"<br><span class=\"m s\">Fastest online so far: {Say.Lap(f)}</span>") : null)}</label><span class=\"set-in\"><input class=\"field\" id=\"t-{t}\" name=\"track:{t}\" autocomplete=\"off\" placeholder=\"None\" value=\"{Typed("track:" + t, set.TryGetValue(t, out var x) ? Exact(x[0]) : "")}\"{Bad("track:" + t)}></span>{At(f => f == "track:" + t)}</div>"))}</div>{At(f => !f.StartsWith("track:", StringComparison.Ordinal))}<div class=\"acts\">{save}</div>");
                break;
            default: throw new ArgumentOutOfRangeException(nameof(s));
        }
        return Acts.Form(d, "setting", new() { ["id"] = s.Key }, inner, cls: "set");
    }
    /// <summary>"From 1 to 10,000", and what 0 does.</summary>
    static string Limits(SettingDef s) => $"From {Written(s.Min)} to {Written(s.Max)}{(s.Zero is { } z && s.Min == 0 ? $". 0 is “{z}”." : "")}";

    // ---- the link for agents ----
    const string LinkName = "Private link for agents", LinkText = "A browser that opens it once is yours from then on, and stays out of the figures.";
    static Markup LinkPage(Screen d)
    {
        var url = BookLoader.Site + d.Get<You>().Path;
        return Markup.Of($"<p class=\"kind s m\">{Own}</p><h1 class=\"set-h\">{LinkName}</h1><p class=\"set-t\">{LinkText} It is for agents that test the game in a browser of their own.</p><div class=\"set-link\"><code class=\"url\">{url}</code><button type=\"button\" class=\"btn\" data-copy=\"{url}\">Copy</button></div>");
    }
    /// <summary>For the search: what stands in the list besides the settings themselves.</summary>
    public static (string Id, string Name, string Text) Link => (LinkId, LinkName, LinkText);
}
