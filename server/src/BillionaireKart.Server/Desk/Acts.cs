using BillionaireKart.Server.Data;
using BillionaireKart.Server.Web;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.Extensions.Caching.Memory;

namespace BillionaireKart.Server.Desk;

/// <summary>What was done, said in the bar at the bottom, and how to take it back. Without <paramref name="Undo"/> it cannot be, and the button asked first.</summary>
/// <param name="Say">"Marked fixed: The game crashed on iPhone 13."</param>
/// <param name="GoTo">Where to be afterwards, when the page that the button was on is gone.</param>
public sealed record Done(string Say, Undo? Undo = null, string? GoTo = null)
{
    /// <summary>What was typed cannot be taken: the form it came from is drawn again with it, and says so beside the field. No bar.</summary>
    public Wrong? Wrong { get; init; }
    /// <summary>Nothing that is on record was changed, so the book need not be made again.</summary>
    public bool Light { get; init; }
    /// <summary>What was changed, where it was only this.</summary>
    public Touched Touched { get; init; }
    /// <summary>Nothing was done, and this is why.</summary>
    public static Done No(string why) => new(why) { Light = true };
}
/// <summary>What a press changed. A small thing is put into the book that is there, and for everything else there is a new one.</summary>
/// <remarks><see cref="Names"/> are names, where somebody lives, and who is banned. <see cref="Problems"/> is whether a problem is open, fixed, or put aside.</remarks>
public enum Touched { Everything, Names, Problems, Questions }
public sealed record Undo(string Act, Dictionary<string, string> With);
/// <param name="Form">Which form, by what it is about.</param>
/// <param name="Field">The field in it that is wrong.</param>
/// <param name="Typed">Everything that was in its fields.</param>
/// <param name="Agree">It could be done, but takes something away for good. Sent again with this in the field "agree", it is.</param>
public sealed record Wrong(string Form, string Field, string Say, Dictionary<string, string> Typed, string? Agree = null);

/// <summary>One press of a button that changes something: what came with it, and what it may use.</summary>
public sealed class Act(HttpContext http, IFormCollection form, DeskBook book)
{
    public HttpContext Http => http;
    public DeskBook Book => book;
    public string? this[string key] => form[key].ToString() is { Length: > 0 } v ? v : null;
    public IFormCollection Form => form;
    public T Get<T>() where T : notnull => http.RequestServices.GetRequiredService<T>();
    public KartDb Db => Get<KartDb>();
    public Person? Person(string key = "id") => book.Find(this[key]);
}

/// <summary>Everything that can be changed in the admin. A button is a form that posts to /admin/do/{name}, so it works the same however it is pressed; the answer is the
/// page it was on, with the bar that says what was done.</summary>
public static class Acts
{
    static readonly Dictionary<string, Func<Act, Task<Done>>> All = new() { };
    static readonly HashSet<string> Final = [];
    /// <param name="final">It cannot be taken back, so the button asks first, and nothing happens without the answer.</param>
    public static void Add(string name, Func<Act, Task<Done>> act, bool final = false) { All[name] = act; if (final) Final.Add(name); }

    const string Said = "bk_said";

    public static void Map(WebApplication app)
    {
        PeopleActs.Add(); RacingActs.Add(); GrowthActs.Add(); ProblemActs.Add(); ExploreActs.Add(); SettingsActs.Add();
        app.MapPost("/admin/do/{name}", async (string name, HttpContext http, IAntiforgery guard, DeskBooks books, ILogger<Act> log) =>
        {
            http.Response.Headers.CacheControl = "no-store";
            if (!All.TryGetValue(name, out var act)) return Results.NotFound();
            if (!await guard.IsRequestValidAsync(http)) return Results.BadRequest();
            var form = await http.Request.ReadFormAsync(); if (Final.Contains(name) && form["sure"] != "yes") return Results.BadRequest();
            var done = await act(new(http, form, await books.GetAsync(http.RequestAborted))); if (done is { Wrong: null, Light: false }) await books.PutAsync(done.Touched); log.LogInformation("Admin: {Act}", name);
            // the page that comes next says it. It waits here, as a browser drops a cookie that is longer than 4,096 bytes
            http.Response.Cookies.Append(Said, Keep(http, done, TimeSpan.FromMinutes(1)), new() { Path = "/admin", HttpOnly = true, SameSite = SameSiteMode.Strict, Secure = http.Request.IsHttps, MaxAge = TimeSpan.FromSeconds(30) });
            var back = done.GoTo ?? form["back"].ToString(); return Results.LocalRedirect(back.StartsWith("/admin", StringComparison.Ordinal) && !back.StartsWith("/admin/do", StringComparison.Ordinal) ? back : "/admin");
        }).RequireAuthorization(p => p.AddAuthenticationSchemes(AdminAuth.Scheme).RequireAuthenticatedUser());
    }

    /// <summary>Keeps something for a while under a key that nobody can guess.</summary>
    public static string Keep<T>(HttpContext http, T what, TimeSpan time) { var key = Guid.NewGuid().ToString("N"); http.RequestServices.GetRequiredService<IMemoryCache>().Set(key, what, time); return key; }

    /// <summary>What the last press did, once.</summary>
    public static Done? Read(HttpContext http)
    {
        if (http.Request.Cookies[Said] is not { Length: > 0 } s) return null; http.Response.Cookies.Delete(Said, new() { Path = "/admin" });
        return http.RequestServices.GetRequiredService<IMemoryCache>().Get(s) as Done;
    }
    public static Markup Bar(Screen d, Done? done) => done is null or { Wrong: not null } ? Markup.Empty : Markup.Of($"<div><span>{done.Say}</span>{(done.Undo is { } u ? Form(d, u.Act, u.With, Markup.Of($"<button class=\"undo\" data-undo>Undo</button>")) : null)}</div>");

    /// <summary>A button that does something. <paramref name="sure"/>: what it asks first, for what cannot be taken back. <paramref name="back"/>: where to be afterwards, if not here.</summary>
    public static Markup Button(Screen d, string act, string text, Dictionary<string, string> with, string cls = "btn", Sure? sure = null, string? key = null, Ask? back = null) => Form(d, act, with, Markup.Of($"<button class=\"{cls}\" data-k=\"{act}-{key ?? with.GetValueOrDefault("id") ?? ""}\" data-act=\"{act}\">{text}</button>"), sure, back: back);
    /// <summary>The same with fields of its own inside: <paramref name="inner"/> has them and the button.</summary>
    public static Markup Form(Screen d, string act, Dictionary<string, string> with, Markup inner, Sure? sure = null, string cls = "act", Ask? back = null)
    {
        System.Diagnostics.Debug.Assert(All.Count == 0 || All.ContainsKey(act), $"Nothing answers to “{act}”.");
        var asks = sure == null ? null : Markup.Of($" data-sure=\"{sure.Title}\" data-sure-text=\"{sure.Text}\" data-sure-button=\"{sure.Button}\"{(sure.Harmless ? Markup.Raw(" data-harmless") : null)}");
        return Markup.Of($"<form method=\"post\" action=\"/admin/do/{act}\" class=\"{cls}\"{asks}>{with.Select(x => Markup.Of($"<input type=\"hidden\" name=\"{x.Key}\" value=\"{x.Value}\">"))}<input type=\"hidden\" name=\"back\" value=\"{back ?? d.Ask}\"><input type=\"hidden\" name=\"{d.Token.Name}\" value=\"{d.Token.Value}\">{inner}</form>");
    }
}
/// <summary>What a button asks before it does something that is hard or impossible to take back.</summary>
public sealed record Sure(string Title, string Text, string Button, bool Harmless = false);
