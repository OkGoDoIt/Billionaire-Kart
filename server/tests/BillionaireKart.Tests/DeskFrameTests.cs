using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Desk;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace BillionaireKart.Tests;

/// <summary>What the browser's part of the admin (wwwroot/admin) counts on from the server. What it does with that is checked in a browser: tools/admin-check.mjs.</summary>
[Collection("app")]
public sealed class DeskFrameTests(TestApp app)
{
    [Fact]
    public async Task A_page_names_the_version_of_every_script_and_none_is_used_without_asking()
    {
        await app.UseSettings(); var admin = await app.Admin; var html = await admin.GetStringAsync("/admin");
        var map = JsonDocument.Parse(Regex.Match(html, "<script type=\"importmap\">(.*?)</script>", RegexOptions.Singleline).Groups[1].Value).RootElement.GetProperty("imports").EnumerateObject().ToDictionary(x => x.Name, x => x.Value.GetString()!);
        var scripts = Directory.GetFiles(Path.Combine(app.Factory.Services.GetRequiredService<IWebHostEnvironment>().WebRootPath, "admin"), "*.js").Select(f => "/admin/" + Path.GetFileName(f)).ToList(); Assert.Equal(scripts.Order(), map.Keys.Order());
        foreach (var (plain, versioned) in map) Assert.StartsWith(plain + "?v=", versioned);
        foreach (var address in map.Values.Append(Regex.Match(html, "href=\"(/admin/desk\\.css\\?v=[^\"]+)\"").Groups[1].Value)) { using var res = await admin.GetAsync(address); Assert.Equal((address, HttpStatusCode.OK, true), (address, res.StatusCode, res.Headers.CacheControl?.NoCache)); }
    }

    [Fact]
    public async Task What_was_done_is_said_to_the_page_that_pressed_and_not_to_one_that_brings_itself_up_to_date()
    {
        await app.UseSettings(); using var admin = await AdminTests.SignedIn(app);
        using var res = await admin.PostAsync("/admin/do/post-link", new FormUrlEncodedContent(new Dictionary<string, string> { ["site"] = "Reddit", ["note"] = "r/frame", ["opens"] = "home", ["back"] = "/admin/growth/links", ["__RequestVerificationToken"] = await admin.TokenAsync() })); Assert.Equal(HttpStatusCode.Redirect, res.StatusCode);
        async Task<bool> Told(bool quiet) { var ask = new HttpRequestMessage(HttpMethod.Get, "/admin/growth/links"); if (quiet) ask.Headers.Add("Desk-Quiet", "yes"); using var page = await admin.SendAsync(ask); return Regex.IsMatch(await page.Content.ReadAsStringAsync(), "<div id=\"undo\"[^>]*><div>"); }
        Assert.False(await Told(quiet: true)); Assert.True(await Told(quiet: false)); Assert.False(await Told(quiet: false));
        using var scope = app.Factory.Services.CreateScope(); Assert.Equal(1, await scope.ServiceProvider.GetRequiredService<KartDb>().PostedLinks.Where(l => l.Tag == "r-frame").ExecuteDeleteAsync());
    }

    [Fact]
    public async Task A_person_opened_from_today_has_their_page_and_the_first_picture_of_Explore_an_address_of_its_own()
    {
        await app.UseSettings(); var who = Guid.NewGuid(); await DeskTests.Visit(app.Http(), who); var p = (await app.Book()).Of(who); var admin = await app.Admin;
        var page = await admin.Read($"/admin/today/all/{p.Key}@{Span.Key1(DeskClock.Today)}"); Assert.Contains($"data-title=\"{p.Name}\"", page); Assert.Contains("data-close", page); Assert.DoesNotContain("data-title=", await admin.Read("/admin"));
        Assert.Contains("href=\"/admin/explore/people\" aria-current=\"true\"", await admin.Read("/admin/explore"));
    }

    [Fact]
    public async Task No_book_has_the_number_of_one_from_before_a_restart()
    {
        await app.UseSettings(); var before = (await app.Book()).Revision; await Task.Delay(20);
        Assert.True((await ActivatorUtilities.CreateInstance<DeskBooks>(app.Factory.Services).GetAsync()).Revision > before);
    }
}
