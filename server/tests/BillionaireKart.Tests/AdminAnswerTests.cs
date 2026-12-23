using System.Net;
using System.Text.RegularExpressions;
using BillionaireKart.Server.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace BillionaireKart.Tests;

/// <summary>What the admin's buttons do, and that the page says it where the button is.</summary>
[Collection("app")]
public sealed class AdminAnswerTests(TestApp app)
{
    static async Task<HttpResponseMessage> Post(HttpClient admin, string page, string handler, params (string Name, string Value)[] fields)
    {
        var token = Regex.Match(await admin.GetStringAsync(page), "name=\"__RequestVerificationToken\" type=\"hidden\" value=\"([^\"]+)\"").Groups[1].Value;
        return await admin.PostAsync(page + handler, new FormUrlEncodedContent(fields.Append(("__RequestVerificationToken", token)).Select(f => KeyValuePair.Create(f.Item1, f.Item2))));
    }

    [Fact]
    public async Task A_setting_is_answered_beside_itself_and_a_refused_one_keeps_what_was_typed()
    {
        await app.UseSettings();
        var admin = await app.Admin;
        static string Form(string page, string key) => Regex.Match(page, $"<form [^>]*id=\"{key}\"[\\s\\S]*?</form>").Value;
        try
        {
            await Post(admin, "/admin/settings", "", ("key", "AdminTimeZone"), ("value", "Europe/Stockholm"));
            var page = await admin.GetStringAsync("/admin/settings");
            Assert.Contains("Saved", Form(page, "AdminTimeZone"));
            Assert.Matches("value=\"Europe/Stockholm\" selected", Form(page, "AdminTimeZone"));
            Assert.DoesNotContain(">Saved<", await admin.GetStringAsync("/admin/settings"));   // said once
            var refused = await Post(admin, "/admin/settings", "", ("key", "TrackMinRaceSeconds"), ("track:davos", "9999"), ("track:mars-colony", "61"));
            var form = Form(await refused.Content.ReadAsStringAsync(), "TrackMinRaceSeconds");
            Assert.Contains("Enter seconds from 0 to 3600 for Davos", form);
            Assert.Contains("autofocus", form);
            Assert.Contains("value=\"9999\"", form);
            Assert.Contains("value=\"61\"", form);
            Assert.Equal(HttpStatusCode.OK, (await Post(admin, "/admin/settings", "", ("key", "AdminTimeZone"), ("value", "Mars/Olympus_Mons"))).StatusCode);
            Assert.Equal("Europe/Stockholm", app.Settings.Current.AdminTimeZone.Id);
        }
        finally { await app.UseSettings(); }
    }
}
