using System.Net;
using BillionaireKart.Server.Data;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace BillionaireKart.Tests;

[Collection("app")]
public sealed class AdminTests(TestApp app)
{
    internal static async Task<HttpClient> SignedIn(TestApp app, WebApplicationFactory<Program>? factory = null)
    {
        var http = app.Http(cookies: true, factory);
        var res = await http.PostAsync("/admin/signin", new FormUrlEncodedContent(new Dictionary<string, string> { ["token"] = TestApp.AdminToken, ["__RequestVerificationToken"] = await http.TokenAsync("/admin/signin") }));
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

        // outside of development every cookie of the admin's goes over https only
        await using (var live = app.Factory.WithWebHostBuilder(b => b.UseEnvironment("Staging")))
        {
            var form = await live.CreateClient(new() { BaseAddress = new("https://localhost") }).GetAsync("/admin/signin");
            Assert.Contains(form.Headers.GetValues("Set-Cookie"), c => c.Contains("Antiforgery")); Assert.All(form.Headers.GetValues("Set-Cookie"), c => Assert.Contains("; secure", c));
        }

        var anon = app.Http();
        var redirect = await anon.GetAsync("/admin/settings");
        Assert.Equal(HttpStatusCode.Redirect, redirect.StatusCode);
        Assert.Contains("/admin/signin", redirect.Headers.Location!.ToString());

        // A wrong token does not sign in.
        var http = app.Http(cookies: true);
        var token = await http.TokenAsync("/admin/signin");
        var wrong = await http.PostAsync("/admin/signin", new FormUrlEncodedContent(new Dictionary<string, string>
        {
            ["token"] = "nope", ["__RequestVerificationToken"] = token,
        }));
        Assert.Equal(HttpStatusCode.OK, wrong.StatusCode);
        Assert.Equal(HttpStatusCode.Redirect, (await http.GetAsync("/admin")).StatusCode);

        // back to where it was asked for, and nowhere else
        async Task<(string Address, HttpClient Http)> To(string back)
        {
            var one = app.Http(cookies: true); var form = new Dictionary<string, string> { ["token"] = TestApp.AdminToken, ["returnUrl"] = back, ["__RequestVerificationToken"] = await one.TokenAsync("/admin/signin") };
            return ((await one.PostAsync("/admin/signin", new FormUrlEncodedContent(form))).Headers.Location!.ToString(), one);
        }
        var (back, signed) = await To("/admin/people/all?in=7"); Assert.Equal("/admin/people/all?in=7", back); Assert.Equal("/admin", (await To("https://elsewhere.example/admin")).Address); Assert.Equal("/admin", (await To("//elsewhere.example/admin")).Address);
        Assert.Equal(HttpStatusCode.OK, (await signed.GetAsync("/admin")).StatusCode);
        await signed.PostAsync("/admin/signout", new FormUrlEncodedContent(new Dictionary<string, string> { ["__RequestVerificationToken"] = await signed.TokenAsync() }));
        Assert.Equal(HttpStatusCode.Redirect, (await signed.GetAsync("/admin")).StatusCode);
    }

    [Fact]
    public async Task Rooms_that_are_open_now_name_the_people_in_them_and_say_who_shares_a_screen()
    {
        await app.UseSettings();
        await using var host = await app.NewGamer();
        await host.Send(new { t = "create", unified = true, racer = "sam" });
        await host.Room(_ => true);
        var admin = await app.Admin; await app.Book();
        Assert.Contains("Somebody new", await admin.Read("/admin/racing/online"));   // nobody has a visit of theirs on record yet
        await host.Send(new { t = "local", key = "pad", name = "Jules" });
        await host.Room(r => r.Arr("members").Any(m => m.Str("local") == "pad"));
        using (var scope = app.Factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<KartDb>(); var now = DateTimeOffset.UtcNow; var who = Guid.NewGuid();
            db.AnalyticsVisits.Add(new AnalyticsVisit { Id = Guid.NewGuid(), VisitorId = who, PersonId = who, PlayerId = host.Id, StartedAt = now, LastSeenAt = now, Opened = true }); await db.SaveChangesAsync();
        }
        var p = (await app.Book()).Of(host.Id); var page = await admin.Read("/admin/racing/online");
        Assert.Contains($"/admin/people/all/{p.Key}", page); Assert.Contains("somebody on the same device", page); Assert.DoesNotContain("Jules", page); Assert.Contains("In the lobby", page);
    }

    [Fact]
    public async Task A_settings_edit_takes_effect_without_a_restart()
    {
        await app.UseSettings();
        var admin = await app.Admin;
        const string page = "/admin/settings/all/MaxMembersPerRoom";
        async Task<string> Save(string value)
        {
            var res = await admin.PostAsync("/admin/do/setting", new FormUrlEncodedContent(new Dictionary<string, string> { ["id"] = "MaxMembersPerRoom", ["value"] = value, ["back"] = page, ["__RequestVerificationToken"] = await admin.TokenAsync() }));
            Assert.Equal(HttpStatusCode.Redirect, res.StatusCode); Assert.Equal(page, res.Headers.Location!.ToString());
            return await admin.GetStringAsync(page);
        }
        Assert.Contains("Enter a number from 2 to 8", await Save("99"));
        Assert.Contains("Most racers in a room: 2. It was 8.", await Save("2"));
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
