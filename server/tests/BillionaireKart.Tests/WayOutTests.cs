using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.RegularExpressions;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Web;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace BillionaireKart.Tests;

/// <summary>A link pressed in Threads or Instagram goes on to the phone's own browser with everything it carried, once, and the visit is still counted as theirs.</summary>
[Collection("app")]
public sealed class WayOutTests(TestApp app)
{
    const string IPhone = "Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ", Android = "Mozilla/5.0 (Linux; Android 16; Pixel 10; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/159.0.0.0 Mobile Safari/537.36 ";
    const string Safari = IPhone + "Version/27.2 Mobile/15E148 Safari/604.1";

    [Theory]
    [InlineData(IPhone + "Mobile/24B119 Barcelona 460.0.0.30.64 (iPhone17,1; iOS 27_2; en_US)", "barcelona://extbrowser/?url=https%3A%2F%2Fgame.test%2F%3Futm_source%3Dig%26fbclid%3DabC-1%26out%3Dthreads")]
    [InlineData(IPhone + "Mobile/24B119 Instagram 441.0.0.30.64 (iPhone17,1; iOS 27_2; en_US) Safari/604.1", "instagram://extbrowser/?url=https%3A%2F%2Fgame.test%2F%3Futm_source%3Dig%26fbclid%3DabC-1%26out%3Dinstagram")]
    [InlineData(Android + "Barcelona 460.0.0.49.74 Android (36/16)", "intent://game.test/?utm_source=ig&fbclid=abC-1&out=threads#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end")]
    [InlineData(Android + "[FB_IAB/FB4A;FBAV/591.1.0.72.94;]", "intent://game.test/?utm_source=ig&fbclid=abC-1&out=facebook#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end")]
    [InlineData(IPhone + "Mobile/15E148 Safari/604.1 Line/15.1.0", "https://game.test/?utm_source=ig&fbclid=abC-1&out=line&openExternalBrowser=1")]
    [InlineData(IPhone + "Mobile/23H131 [FBAN/FBIOS;FBAV/591.0.0.42.107]", null)]   // lets nobody out unasked
    [InlineData(IPhone + "Mobile/15E148 MicroMessenger/8.0.81", null)]
    [InlineData(Safari, null)]
    [InlineData("facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)", null)]
    public async Task Each_app_is_asked_in_its_own_way_with_the_whole_address(string agent, string? address)
    {
        using var client = app.Factory.CreateClient();
        using var ask = new HttpRequestMessage(HttpMethod.Get, "/out");
        ask.Headers.TryAddWithoutValidation("User-Agent", agent); ask.Headers.Add("X-Asked", "/?utm_source=ig&fbclid=abC-1"); ask.Headers.Add("X-Forwarded-Proto", "https"); ask.Headers.Host = "game.test"; ask.Headers.AcceptLanguage.ParseAdd("vi-VN");
        using var answer = await client.SendAsync(ask);
        Assert.Equal(address == null ? HttpStatusCode.NotFound : HttpStatusCode.OK, answer.StatusCode);
        if (address == null) return;
        var html = await answer.Content.ReadAsStringAsync();
        var refresh = WebUtility.HtmlDecode(Regex.Match(html, "http-equiv=\"refresh\" content=\"0;url=([^\"]+)\"").Groups[1].Value);
        Assert.Equal(address, refresh.Replace("http://", "https://").Replace("http%3A", "https%3A").Replace("scheme=http;", "scheme=https;"));
        Assert.Contains(">Mở trong trình duyệt<", WebUtility.HtmlDecode(html));
        Assert.Contains("no-store", answer.Headers.CacheControl!.ToString());
        // the browser follows that line only once the page is complete, so the page may wait for nothing
        Assert.DoesNotMatch("<(link|img|script src)", html);
    }

    [Theory]
    [InlineData("/", "", null, true)] [InlineData("/play", "?room=BCDF", null, true)] [InlineData("/r/BCDF", "", "https://l.threads.com/", true)] [InlineData("/tracks/davos/", "", null, true)]
    [InlineData("/play", "", "https://game.test/", false)]   // from page to page of ours
    [InlineData("/", "?openExternalBrowser=1", null, false)]
    [InlineData("/privacy/", "", null, false)] [InlineData("/s/abcdefghij.jpg", "", null, false)] [InlineData("/api/session", "", null, false)] [InlineData("/admin", "", null, false)] [InlineData("/pad/", "", null, false)] [InlineData("//evil.test/", "", null, false)] [InlineData("/download/mac.json", "", null, false)]
    public void Only_a_page_that_a_link_opened_leads_out(string path, string query, string? from, bool wanted)
    {
        var r = new DefaultHttpContext().Request;
        (r.Method, r.Scheme, r.Host, r.Path, r.QueryString) = ("GET", "https", new HostString("game.test"), path, new QueryString(query));
        r.Headers.UserAgent = IPhone + "Mobile/24B119 Barcelona 460.0.0.30.64"; r.Headers.Referer = from;
        Assert.Equal(wanted, WayOut.Wanted(r));
        r.Headers.Cookie = "bk_stay=1";
        Assert.False(WayOut.Wanted(r));
    }

    [Theory]
    [InlineData("threads", "fbclid", null, "Threads", "social")]
    [InlineData("instagram-tap", null, null, "Instagram", "social")]
    [InlineData(null, "ttclid", null, "TikTok", "social")]
    [InlineData(null, "fbclid", null, null, "direct")]   // Facebook, Instagram, or Threads: no telling
    [InlineData("threads", null, "newsletter", "newsletter", "campaign")]
    [InlineData("stayed", null, null, null, "direct")]
    public async Task A_visit_that_was_sent_on_still_came_from_the_app(string? went, string? click, string? tag, string? source, string channel)
    {
        using var client = app.Factory.CreateClient();
        client.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", Safari);
        var visit = Guid.NewGuid(); var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var v = new { visitor = Guid.NewGuid(), visit, started = now, landing = "home", @out = went, click, utm_source = tag, utm_content = "bio" };
        using var sent = await client.PostAsJsonAsync("/api/tally", new { sent = now, v, e = new[] { new { n = "boot", s = 0, t = now } } }, new JsonSerializerOptions { DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull });
        sent.EnsureSuccessStatusCode();
        using var scope = app.Factory.Services.CreateScope();
        var row = await scope.ServiceProvider.GetRequiredService<KartDb>().AnalyticsVisits.AsNoTracking().SingleAsync(x => x.Id == visit);
        Assert.Equal((source, channel), (row.Source, row.Channel));
        Assert.Contains("\"bio\"", row.Context);
    }
}
