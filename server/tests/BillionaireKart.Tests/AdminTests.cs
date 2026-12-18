using System.Net;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;

namespace BillionaireKart.Tests;

[Collection("app")]
public sealed partial class AdminTests(TestApp app)
{
    [GeneratedRegex("name=\"__RequestVerificationToken\" type=\"hidden\" value=\"([^\"]+)\"")]
    private static partial Regex AntiforgeryField();

    static async Task<string> FormToken(HttpClient http, string path)
    {
        var html = await http.GetStringAsync(path);
        return AntiforgeryField().Match(html).Groups[1].Value;
    }

    internal static async Task<HttpClient> SignedIn(TestApp app)
    {
        var http = app.Http(cookies: true);
        var token = await FormToken(http, "/admin/signin");
        var res = await http.PostAsync("/admin/signin", new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["token"] = TestApp.AdminToken, ["__RequestVerificationToken"] = token,
        }));
        Assert.Equal(HttpStatusCode.Redirect, res.StatusCode);
        return http;
    }

    [Fact]
    public async Task Admin_is_missing_without_a_token_and_needs_sign_in_with_one()
    {
        await using (var noToken = app.Factory.WithWebHostBuilder(b =>
            b.ConfigureAppConfiguration((_, c) => c.AddInMemoryCollection(new Dictionary<string, string?> { ["Kart:AdminToken"] = "" }))))
        {
            var r = await noToken.CreateClient().GetAsync("/admin");
            Assert.Equal(HttpStatusCode.NotFound, r.StatusCode);
            Assert.Equal(HttpStatusCode.NotFound, (await noToken.CreateClient().GetAsync("/admin/signin")).StatusCode);
        }

        var anon = app.Http();
        var redirect = await anon.GetAsync("/admin/settings");
        Assert.Equal(HttpStatusCode.Redirect, redirect.StatusCode);
        Assert.Contains("/admin/signin", redirect.Headers.Location!.ToString());

        // A wrong token does not sign in.
        var http = app.Http(cookies: true);
        var token = await FormToken(http, "/admin/signin");
        var wrong = await http.PostAsync("/admin/signin", new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["token"] = "nope", ["__RequestVerificationToken"] = token,
        }));
        Assert.Equal(HttpStatusCode.OK, wrong.StatusCode);
        Assert.Equal(HttpStatusCode.Redirect, (await http.GetAsync("/admin")).StatusCode);

        using var admin = await SignedIn(app);
        foreach (var page in new[] { "/admin", "/admin/players", "/admin/races", "/admin/shares", "/admin/analytics", "/admin/settings" })
        {
            var res = await admin.GetAsync(page);
            Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        }
    }

    [Fact]
    public async Task Dashboard_links_to_player_profiles_but_not_temporary_local_seats()
    {
        await app.UseSettings();
        await using var host = await app.NewGamer();
        await host.Send(new { t = "create", unified = true, racer = "sam" });
        await host.Room(_ => true);
        await host.Send(new { t = "local", key = "pad", name = "Jules" });
        var room = await host.Room(r => r.Arr("members").Any(m => m.Str("local") == "pad"));
        var guest = room.Arr("members").Single(m => m.Str("local") == "pad").GetProperty("id").GetGuid();

        var admin = await app.Admin;
        var dashboard = await admin.GetStringAsync("/admin");
        Assert.Contains("Jules", dashboard);
        Assert.Contains($"/admin/analytics/person?player={host.Id}", dashboard);
        Assert.DoesNotContain(guest.ToString(), dashboard);
        using var profile = await admin.GetAsync($"/admin/analytics/person?player={host.Id}");
        Assert.Equal(HttpStatusCode.Redirect, profile.StatusCode);
        var record = await admin.GetStringAsync(profile.Headers.Location!);
        Assert.Contains(host.Id.ToString(), record);
        Assert.DoesNotContain($"/admin/analytics/person?player={host.Id}", record);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.GetAsync($"/admin/analytics/person?player={guest}")).StatusCode);
    }

    [Fact]
    public async Task A_settings_edit_takes_effect_without_a_restart()
    {
        await app.UseSettings();
        var admin = await app.Admin;
        var token = await FormToken(admin, "/admin/settings");

        var bad = await admin.PostAsync("/admin/settings", new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["key"] = "MaxMembersPerRoom", ["value"] = "99", ["__RequestVerificationToken"] = token,
        }));
        Assert.Equal(HttpStatusCode.OK, bad.StatusCode);
        Assert.Contains("Enter a number from 2 to 8", await bad.Content.ReadAsStringAsync());

        var ok = await admin.PostAsync("/admin/settings", new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["key"] = "MaxMembersPerRoom", ["value"] = "2", ["__RequestVerificationToken"] = token,
        }));
        Assert.Equal(HttpStatusCode.Redirect, ok.StatusCode);
        Assert.Equal(2, app.Settings.Current.MaxMembersPerRoom);

        try
        {
            await using var a = await app.NewGamer();
            await using var b = await app.NewGamer();
            await a.Send(new { t = "create" });
            var room = await a.Room(_ => true);
            await b.Send(new { t = "join", code = room.Str("code") });
            await b.Room(r => r.Arr("members").Count() == 2);
            await using var c = await app.NewGamer();
            await c.Send(new { t = "join", code = room.Str("code") });
            Assert.Equal("full", (await c.Next("err")).Str("code"));
        }
        finally { await app.UseSettings(); }
    }
}
