using System.Net;
using System.Text.RegularExpressions;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Desk;
using Microsoft.Extensions.DependencyInjection;

namespace BillionaireKart.Tests;

/// <summary>What the owner does in the admin: reading a page, pressing a button (Desk/Acts.cs), and taking that back.</summary>
public static partial class AdminHand
{
    [GeneratedRegex("name=\"__RequestVerificationToken\"(?: type=\"hidden\")? value=\"([^\"]+)\"")]
    private static partial Regex FormToken();
    [GeneratedRegex("<input type=\"hidden\" name=\"([^\"]+)\" value=\"([^\"]*)\">")]
    private static partial Regex Hidden();
    [GeneratedRegex("<div id=\"undo\".*?</div>", RegexOptions.Singleline)]
    private static partial Regex Bar();
    [GeneratedRegex("action=\"/admin/do/([\\w-]+)\"")]
    private static partial Regex Action();

    /// <summary>What proves that a form is one of ours.</summary>
    public static async Task<string> TokenAsync(this HttpClient admin, string page = "/admin/settings") => FormToken().Match(await admin.GetStringAsync(page)).Groups[1].Value;

    /// <summary>A page as it reads, which has to be there.</summary>
    public static async Task<string> Read(this HttpClient admin, string page)
    {
        using var res = await admin.GetAsync(page); var html = await res.Content.ReadAsStringAsync();
        Assert.True(res.StatusCode == HttpStatusCode.OK, $"{(int)res.StatusCode} {page}\n{html}"); return WebUtility.HtmlDecode(html);
    }

    /// <summary>The page after a press as it was sent, where that is, and the Undo that its bar offers.</summary>
    public sealed record After(string Address, string Html)
    {
        public string Says => WebUtility.HtmlDecode(Regex.Replace(Bar().Match(Html).Value, "<form.*?</form>|<[^>]+>", "", RegexOptions.Singleline)).Trim();
        public (string Act, Dictionary<string, string> With)? Undo => Bar().Match(Html).Value is var bar && Action().Match(bar) is { Success: true } m ? (m.Groups[1].Value, Hidden().Matches(bar).ToDictionary(x => x.Groups[1].Value, x => WebUtility.HtmlDecode(x.Groups[2].Value))) : null;
    }
    public static async Task<After> Press(this HttpClient admin, string page, string act, Dictionary<string, string> with)
    {
        using var res = await admin.PostAsync("/admin/do/" + act, new FormUrlEncodedContent(new Dictionary<string, string>(with) { ["back"] = page, ["__RequestVerificationToken"] = await admin.TokenAsync() }));
        Assert.Equal(HttpStatusCode.Redirect, res.StatusCode); var to = res.Headers.Location!.ToString(); return new(to, await admin.GetStringAsync(to));
    }
    public static async Task<After> Undo(this HttpClient admin, After done) { var (act, with) = done.Undo!.Value; return await admin.Press(done.Address, act, with); }

    /// <summary>Everything on record, as of now.</summary>
    public static async Task<DeskBook> Book(this TestApp app)
    {
        var s = app.Factory.Services; using (var scope = s.CreateScope()) await SamePerson.RefreshAsync(scope.ServiceProvider.GetRequiredService<KartDb>());
        s.GetRequiredService<Networks>().Forget(); s.GetRequiredService<DeskBooks>().Forget(); return await s.GetRequiredService<DeskBooks>().GetAsync();
    }
    public static Person Of(this DeskBook b, Guid visitorOrPlayer) => b.Find(visitorOrPlayer.ToString()) ?? throw new InvalidOperationException($"nobody has {visitorOrPlayer}");
    /// <summary>The figures of these people alone, as the tests share one database. Filters read "on:phone".</summary>
    public static Scope About(this DeskBook b, IEnumerable<Guid> who, params string[] filters)
    {
        var them = who.Select(w => b.Find(w.ToString())).OfType<Person>().ToHashSet();
        return new(b, Span.All, [.. filters.Select(f => KeyValuePair.Create(f[..f.IndexOf(':')], f[(f.IndexOf(':') + 1)..]))], You: true, Only: f => f.P != null && them.Contains(f.P));
    }
    /// <summary>A figure: how much, or for a share how many of how many.</summary>
    public static double N(this Scope s, string measure) => s.Total(measure).V ?? 0;
    public static (int Hit, int Of) Share(this Scope s, string measure) => s.Total(measure) is var f ? (f.Hit ?? 0, f.N) : default;
    /// <summary>"phone 2, computer 1".</summary>
    public static string By(this Scope s, string measure, string dim) => string.Join(", ", s.Count(measure, dim).Items.Where(i => i.F.N > 0).OrderBy(i => i.Key, StringComparer.Ordinal).Select(i => $"{i.Key} {i.F.V:0.##}"));
}
