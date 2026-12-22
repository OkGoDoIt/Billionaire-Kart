using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace BillionaireKart.Tests;

/// <summary>Shared results: the upload is checked against the player cookie and limits, and the link answers previewers
/// with the card and people with the way into the game, even when the previewer arrives before the upload.</summary>
[Collection("app")]
public sealed class ShareTests(TestApp app)
{
    const string Safari = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Mobile/15E148 Safari/604.1";
    const string ApplePreview = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0";
    static readonly byte[] Jpeg = [0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3, 4, 5, 6, 7, 8, 0xFF, 0xD9];

    async Task<string> PlayerCookie()
    {
        var res = await app.Http().PostAsync("/api/session", null);
        res.EnsureSuccessStatusCode();
        return res.Headers.GetValues("Set-Cookie").First(c => c.StartsWith("bk_player=")).Split(';')[0];
    }

    static MultipartFormDataContent Form(string id, byte[]? image = null, string track = "silicon-valley")
    {
        var f = new MultipartFormDataContent
        {
            { new StringContent(id), "id" }, { new StringContent("race"), "mode" }, { new StringContent("jensen"), "racer" },
            { new StringContent(track), "track" }, { new StringContent("200"), "cc" }, { new StringContent("7"), "rank" },
            { new StringContent("8"), "fieldSize" }, { new StringContent("117650"), "timeMs" },
            { new StringContent("Beat my 1:57.650 on Silicon Valley Circuit"), "title" },
            { new StringContent("Jensen finishes 7th. Will ship a fix next week. <b>"), "description" },
        };
        var file = new ByteArrayContent(image ?? Jpeg);
        file.Headers.ContentType = new("image/jpeg");
        f.Add(file, "image", "card.jpg");
        return f;
    }

    static async Task<HttpResponseMessage> Post(HttpClient http, string? cookie, HttpContent body)
    {
        var req = new HttpRequestMessage(HttpMethod.Post, "/api/shares") { Content = body };
        if (cookie != null) req.Headers.Add("Cookie", cookie);
        return await http.SendAsync(req);
    }

    static async Task<HttpResponseMessage> Get(HttpClient http, string path, string agent)
    {
        var req = new HttpRequestMessage(HttpMethod.Get, path);
        req.Headers.TryAddWithoutValidation("User-Agent", agent);
        return await http.SendAsync(req);
    }

    [Fact]
    public async Task A_shared_result_is_a_link_whose_preview_is_the_card()
    {
        await app.UseSettings();
        var http = app.Http();
        var id = "Share" + Guid.NewGuid().ToString("N")[..7];

        // No player cookie, no upload.
        Assert.Equal(HttpStatusCode.Forbidden, (await Post(http, null, Form(id))).StatusCode);
        var cookie = await PlayerCookie();

        // The game shares the link the moment the player taps and uploads beside it: a previewer that asks first is held until the card lands.
        var early = Get(http, $"/s/{id}", ApplePreview);
        await Task.Delay(600);
        Assert.Equal(HttpStatusCode.Created, (await Post(http, cookie, Form(id))).StatusCode);
        var preview = await early;
        Assert.Equal(HttpStatusCode.OK, preview.StatusCode);
        var html = await preview.Content.ReadAsStringAsync();
        Assert.Contains($"<meta property=\"og:image\" content=\"http://localhost/s/{id}.jpg\">", html);
        Assert.Contains("<meta property=\"og:title\" content=\"Beat my 1:57.650 on Silicon Valley Circuit\">", html);
        Assert.Contains("Will ship a fix next week. &lt;b&gt;", html);
        Assert.DoesNotContain("location.replace", html);   // a previewer that runs scripts must still read this page

        // The sender's result is fixed. A link language translates the surrounding page only.
        var localized = WebUtility.HtmlDecode(await (await Get(http, $"/s/{id}?lang=vi-VN", ApplePreview)).Content.ReadAsStringAsync());
        Assert.Contains("lang=\"vi\"", localized);
        Assert.Contains($"href=\"/?c={id}&lang=vi-VN\">Vào đua</a>", localized);
        Assert.Contains($"content=\"http://localhost/s/{id}.jpg\"", localized);
        Assert.Contains("Beat my 1:57.650 on Silicon Valley Circuit", localized);

        // A person is sent on into the game with the challenge.
        var person = await (await Get(http, $"/s/{id}", Safari)).Content.ReadAsStringAsync();
        Assert.Contains($"location.replace(\"/?c={id}\")", person);
        var chosen = await (await Get(http, $"/s/{id}?hl=es&lang=vi-u-rg-uszzzz&i=abcdefgh", Safari)).Content.ReadAsStringAsync();
        Assert.Contains($"location.replace(\"/?c={id}\\u0026i=abcdefgh\\u0026lang=vi-u-rg-uszzzz\")", chosen);
        Assert.Contains($"href=\"/?c={id}&amp;i=abcdefgh&amp;lang=vi-u-rg-uszzzz\"", chosen);
        Assert.Contains($"<meta property=\"og:url\" content=\"http://localhost/s/{id}\">", chosen);
        Assert.Contains("lang=\"es\"", chosen);

        var picture = await Get(http, $"/s/{id}.jpg", Safari);
        Assert.Equal("image/jpeg", picture.Content.Headers.ContentType!.MediaType);
        Assert.Equal(Jpeg, await picture.Content.ReadAsByteArrayAsync());

        var challenge = JsonDocument.Parse(await http.GetStringAsync($"/api/shares/{id}")).RootElement;
        Assert.Equal("race", challenge.GetProperty("mode").GetString());
        Assert.Equal("silicon-valley", challenge.GetProperty("track").GetString());
        Assert.Equal(117650, challenge.GetProperty("timeMs").GetInt32());
        Assert.Equal(200, challenge.GetProperty("cc").GetInt32());

        // The same id again, a picture that is not a JPEG, a free-text track, and a malformed link.
        Assert.Equal(HttpStatusCode.Conflict, (await Post(http, cookie, Form(id))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Post(http, cookie, Form(id + "x", [0x89, 0x50, 0x4E, 0x47, 1, 2]))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Post(http, cookie, Form(id + "y", track: "<script>"))).StatusCode);
        var nowhere = await Get(http, "/s/not-an-id!", Safari);
        Assert.Equal(HttpStatusCode.Redirect, nowhere.StatusCode);
        Assert.Equal("/", nowhere.Headers.Location!.ToString());
        Assert.Equal("/?lang=vi", (await Get(http, "/s/foo?lang=vi&hl=es", Safari)).Headers.Location!.ToString());

        // The hourly limit is a setting.
        await app.UseSettings(new() { ["SharesPerHour"] = "1" });
        Assert.Equal(HttpStatusCode.TooManyRequests, (await Post(http, cookie, Form(id + "z"))).StatusCode);
        await app.UseSettings();
    }

    [Fact]
    public async Task Room_preview_translates_generated_handles_but_never_a_typed_name()
    {
        var cookie = await PlayerCookie();
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/handle") { Content = JsonContent.Create(new { title = 1101 }) };
        request.Headers.Add("Cookie", cookie);
        using var response = await app.Http().SendAsync(request);
        response.EnsureSuccessStatusCode();
        var number = JsonDocument.Parse(await response.Content.ReadAsStringAsync()).RootElement.GetProperty("handle").Int("number");
        await using var host = await app.NewGamer(cookie);
        await host.Send(new { t = "create" });
        var code = (await host.Room(_ => true)).Str("code")!;
        async Task<string> Preview(string tag) =>
            WebUtility.HtmlDecode(await (await Get(app.Http(), $"/r/{code}?lang={tag}", ApplePreview)).Content.ReadAsStringAsync());

        Assert.Contains($"Serial Investor #{number} wants to race you", await Preview("en"));
        Assert.Contains($"Inversor en serie #{number} te reta a una carrera", await Preview("es-MX"));
        Assert.Contains($"Nhà đầu tư liên hoàn #{number} muốn đua với bạn", await Preview("vi"));
        Assert.Contains($"連続投資家 #{number}", await Preview("ja"));

        await host.Send(new { t = "name", name = "Thought Leader" });
        await host.Room(r => r.MemberOf(host.Id).Str("name") == "Thought Leader");
        Assert.Contains("Thought Leader te reta a una carrera", await Preview("es"));
    }

    [Fact]
    public async Task A_room_link_is_an_invitation()
    {
        await app.UseSettings();
        var http = app.Http();
        await using var host = await app.NewGamer();
        await host.Send(new { t = "create", name = "Sam <b>&" });
        var code = (await host.Room(_ => true)).Str("code")!;
        await host.Send(new { t = "racer", id = "trump" });
        await host.Room(r => r.MemberOf(host.Id).Str("racer") == "trump");

        // an app that makes previews: who invites, the code, and a picture whose address is of what it shows
        async Task<(string Page, string Image)> Card(string query = "")
        {
            var page = await (await Get(http, $"/r/{code.ToLowerInvariant()}?i=abcdefgh{query}", ApplePreview)).Content.ReadAsStringAsync();
            var path = System.Text.RegularExpressions.Regex.Match(page, "og:image\" content=\"http://[^/]+(/[^\"]+)").Groups[1].Value;
            return (page, System.Net.WebUtility.HtmlDecode(path));
        }
        var (page, image) = await Card();
        Assert.Contains("<meta property=\"og:title\" content=\"Sam &lt;b&gt;&amp; wants to race you\">", page);
        Assert.Contains($"<meta property=\"og:description\" content=\"Join room {code} in Billionaire Kart.\">", page);
        Assert.DoesNotContain("location.replace", page);
        Assert.DoesNotContain("og:url", page);
        var res = await Get(http, image, ApplePreview);
        Assert.Equal("image/jpeg", res.Content.Headers.ContentType!.MediaType);
        var english = await res.Content.ReadAsByteArrayAsync();
        Assert.InRange(english.Length, 40_000, 300_000);
        // A separate crawler fetches the JPEG without the sender's headers.
        var (translated, localizedImage) = await Card("&hl=zh-TW");
        Assert.Contains("lang=\"zh-Hant\"", translated);
        Assert.Contains("hl=zh-Hant", localizedImage);
        Assert.Equal(localizedImage, (await Card("&hl=zh-TW&lang=es")).Image);
        Assert.Equal(localizedImage, (await Card("&lang=zh-TW")).Image);
        var (spanish, spanishImage) = await Card("&lang=es-419");
        Assert.Contains("Sam &lt;b&gt;&amp; te reta a una carrera", spanish);
        Assert.Contains("hl=es", spanishImage);
        Assert.Equal(spanishImage, (await Card("&hl=es&lang=vi")).Image);
        Assert.Contains($"href=\"/play?room={code}&amp;i=abcdefgh\"", translated);
        Assert.NotEqual(image, localizedImage);
        var local = await Get(http, localizedImage, ApplePreview);
        Assert.Equal("image/jpeg", local.Content.Headers.ContentType!.MediaType);
        Assert.NotEqual(english, await local.Content.ReadAsByteArrayAsync());
        Assert.Equal(english, await (await Get(http, image, ApplePreview)).Content.ReadAsByteArrayAsync());
        // another racer or name is another picture; someone else coming in is not
        await using var guest = await app.NewGamer();
        await guest.Send(new { t = "join", code }); await guest.Room(_ => true);
        Assert.Equal(image, (await Card()).Image);
        await host.Send(new { t = "racer", id = "sam" });
        await guest.Room(r => r.MemberOf(host.Id).Str("racer") == "sam");
        Assert.NotEqual(image, (await Card()).Image);

        // a person goes on into the game, with which sending of the link it was
        Assert.Contains($"location.replace(\"/play?room={code}\\u0026i=abcdefgh\")", await (await Get(http, $"/r/{code}?i=abcdefgh", Safari)).Content.ReadAsStringAsync());
        var chosen = await (await Get(http, $"/r/{code}?screen=Blue%20TV&lang=es-US-u-ms-metric&hl=vi&i=abcdefgh", Safari)).Content.ReadAsStringAsync();
        Assert.Contains($"location.replace(\"/play?room={code}\\u0026screen=Blue%20TV\\u0026i=abcdefgh\\u0026lang=es-US-u-ms-metric\")", chosen);
        Assert.Contains($"href=\"/play?room={code}&amp;screen=Blue%20TV&amp;i=abcdefgh&amp;lang=es-US-u-ms-metric\"", chosen);

        // A viewer with no drivers can still invite friends. The preview names no one.
        await guest.Send(new { t = "leave" });
        await host.Room(r => r.Arr("members").Count() == 1);
        await host.Send(new { t = "watch", code });
        await host.Room(r => r.GetProperty("watching").GetBoolean());
        var (privateLink, privateImage) = await Card();
        Assert.Contains($"Join room {code} in Billionaire Kart.", privateLink);
        Assert.DoesNotContain("wants to race you", privateLink);
        Assert.DoesNotContain("public race", privateLink);
        Assert.Equal("/assets/site/og.jpg", privateImage);

        // The web release can change without restarting a live room. Only
        // the canonical image for a supported language can replace English.
        const string localized = "/assets/site/og.zh-Hant.jpg";
        var folder = TestApp.Site.CreateSubdirectory("assets/site");
        var artwork = Path.Combine(folder.FullName, "og.zh-Hant.jpg");
        Assert.Equal(privateImage, (await Card("&hl=zh-TW")).Image);
        await File.WriteAllBytesAsync(artwork, Jpeg);
        try
        {
            Assert.Equal(localized, (await Card("&hl=zh-TW")).Image);
            Assert.Equal(localized, (await Card("&hl=zh-Hant-HK&lang=es")).Image);
            Assert.Equal(privateImage, (await Card("&hl=zh-CN")).Image);
            Assert.Equal(privateImage, (await Card("&hl=..%2Fzh-Hant")).Image);
            Assert.Equal(localized, (await Card("&lang=zh-TW")).Image);
        }
        finally { File.Delete(artwork); }
        Assert.Equal(privateImage, (await Card("&hl=zh-TW")).Image);

        // Anyone can share a public room. It never names a player or draws a personal card.
        await using var stranger = await app.NewGamer();
        await stranger.Send(new { t = "find" });
        var open = (await stranger.Room(_ => true)).Str("code")!;
        var preview = await (await Get(http, $"/r/{open}", ApplePreview)).Content.ReadAsStringAsync();
        Assert.Contains("Join a public race in Billionaire Kart", preview);
        Assert.DoesNotContain("wants to race you", preview);
        Assert.Contains("/assets/site/og.jpg", preview);
        Assert.Contains($"/play?room={open}", await (await Get(http, $"/r/{open}", Safari)).Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.NotFound, (await Get(http, $"/r/{open}.jpg", ApplePreview)).StatusCode);
        var gone = new[] { "ZZZZ", "ZZZX", "ZZZW" }.First(c => c != code && c != open);
        Assert.Contains("That room has closed", await (await Get(http, $"/r/{gone}", ApplePreview)).Content.ReadAsStringAsync());
        Assert.Contains($"/play?room={gone}", await (await Get(http, $"/r/{gone}", Safari)).Content.ReadAsStringAsync());
        Assert.Equal(HttpStatusCode.NotFound, (await Get(http, $"/r/{gone}.jpg", ApplePreview)).StatusCode);
        Assert.Equal("/", (await Get(http, "/r/nonsense", Safari)).Headers.Location!.ToString());
        Assert.Equal("/?lang=es", (await Get(http, "/r/nonsense?hl=vi&lang=es", Safari)).Headers.Location!.ToString());
    }

    [Theory]
    [InlineData("Roger", "Roger")]
    [InlineData("Sam \U0001F680", "Sam")]
    [InlineData("José", "José")]
    [InlineData("Саша", null)]
    [InlineData("\U0001F680", null)]
    public void A_name_is_drawn_when_the_lettering_has_it(string name, string? drawn) => Assert.Equal(drawn, BillionaireKart.Server.Web.InviteCard.Drawable(name));
}
