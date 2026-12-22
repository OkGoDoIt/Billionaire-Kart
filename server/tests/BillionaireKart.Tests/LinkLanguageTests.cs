using BillionaireKart.Server.Web;
using Microsoft.AspNetCore.Http;

namespace BillionaireKart.Tests;

public sealed class LinkLanguageTests
{
    [Theory]
    [InlineData("?hl=es", "")]
    [InlineData("?lang=auto", "&lang=auto")]
    [InlineData("?lang=en", "&lang=en")]
    [InlineData("?lang=zh_Hant_HK", "&lang=zh-Hant-HK")]
    [InlineData("?lang=es-419", "&lang=es-419")]
    [InlineData("?lang=pt-PT", "&lang=pt-PT")]
    [InlineData("?lang=es-US-u-ms-metric", "&lang=es-US-u-ms-metric")]
    [InlineData("?lang=zh_Hant_TW_u_ms_uksystem", "&lang=zh-Hant-TW-u-ms-uksystem")]
    [InlineData("?lang=en-CA-u-rg-uszzzz-ms-ussystem", "&lang=en-CA-u-rg-uszzzz-ms-ussystem")]
    [InlineData("?lang=fr-CA-U-RG-GBZZZZ", "&lang=fr-CA-U-RG-GBZZZZ")]
    [InlineData("?lang=es-419-u-ca-gregory-ms-metric-rg-gbsct", "&lang=es-419-u-ca-gregory-ms-metric-rg-gbsct")]
    [InlineData("?lang=ar-u-nu-latn", "&lang=ar-u-nu-latn")]
    [InlineData("?lang=nl", "")]
    [InlineData("?lang=nl-u-ms-metric", "")]
    [InlineData("?lang=fr-u-ms", "")]
    [InlineData("?lang=vi-u-ms-miles", "")]
    [InlineData("?lang=vi-u-ms-metric-more", "")]
    [InlineData("?lang=fr-u-rg", "")]
    [InlineData("?lang=es-u-rg-uszzzzz", "")]
    [InlineData("?lang=en-u-ms-metric-MS-ussystem", "")]
    [InlineData("?lang=es-u-ms-metric-u-rg-uszzzz", "")]
    [InlineData("?lang=es-u-foo-FOO-ms-metric", "")]
    [InlineData("?lang=es-u-12-abc", "")]
    [InlineData("?lang=es-x-ms-metric", "")]
    [InlineData("?lang=es-u-ms-metric%26room%3DZZZZ", "")]
    [InlineData("?lang=es-u-ms-metric%0a", "")]
    [InlineData("?lang=vi&lang=es", "")]
    [InlineData("?lang=es-%26room%3DZZZZ", "")]
    [InlineData("?lang=vi-%0d%0a", "")]
    public void OnlyExplicitSupportedLanguageChoicesReachTheGame(string query, string suffix)
    {
        var ctx = new DefaultHttpContext();
        ctx.Request.Headers.AcceptLanguage = "zh-TW";
        ctx.Request.QueryString = new QueryString(query);
        Assert.Equal("/play?room=BCDF" + suffix, LinkLanguage.ForwardChoice(ctx.Request, "/play?room=BCDF"));
    }

    [Fact]
    public void OverlongUnicodeLocaleIsNotForwarded()
    {
        var request = new DefaultHttpContext().Request;
        var tag = "en-u-ca" + string.Concat(Enumerable.Repeat("-abcdefgh", 11));
        request.QueryString = new QueryString("?lang=" + tag);
        Assert.Equal("/play", LinkLanguage.ForwardChoice(request, "/play"));
    }

    [Theory]
    [InlineData("?hl=es-419&lang=vi", "es", "&lang=vi")]
    [InlineData("?hl=en&lang=vi", "en", "&lang=vi")]
    [InlineData("?lang=vi_VN", "vi", "&lang=vi-VN")]
    [InlineData("?lang=es-US-u-ms-metric", "es", "&lang=es-US-u-ms-metric")]
    [InlineData("?hl=zh_Hant_HK", "zh-Hant", "")]
    [InlineData("?hl=es&hl=en&lang=vi", "vi", "&lang=vi")]
    [InlineData("?hl=es-%2Fbad&lang=vi", "vi", "&lang=vi")]
    [InlineData("?hl=nl&lang=pt-PT", "pt-BR", "&lang=pt-PT")]
    [InlineData("?lang=vi&lang=es", "fr", "")]
    [InlineData("?hl=vi-u-ms-invalid&lang=es-x-bad", "fr", "")]
    [InlineData("?lang=auto", "fr", "&lang=auto")]
    public void PreviewPrefersValidHintThenExplicitLanguageThenHeaders(string query, string preview, string game)
    {
        var request = new DefaultHttpContext().Request;
        request.Headers.AcceptLanguage = "de;q=0, en;q=0.2, fr-CA;q=0.9";
        request.QueryString = new QueryString(query);
        Assert.Equal(preview, LinkLanguage.For(request).Tag);
        Assert.Equal("/play?room=BCDF" + game, LinkLanguage.ForwardChoice(request, "/play?room=BCDF"));
    }

    [Fact]
    public void PreviewLanguageDoesNotChangeTheRecipientsRaceOrAllowMarkup()
    {
        var ctx = new DefaultHttpContext();
        ctx.Request.Headers.AcceptLanguage = "en;q=0.3, zh-TW;q=0.9, fr;q=0.5";
        Assert.Equal("zh-Hant", LinkLanguage.For(ctx.Request).Tag);
        ctx.Request.QueryString = new QueryString("?hl=es-419");
        var language = LinkLanguage.For(ctx.Request);
        Assert.Equal("Líder de opinión #7", language.Handle(0, 7));
        var title = language.Text("{name} wants to race you", "name", "<b>A</b>");
        Assert.Equal("<b>A</b> te reta a una carrera", title);
        var html = new LinkPage
        {
            Language = language.Tag, Title = title, Description = "Game", Image = "/image.jpg",
            Game = "/play?room=BCDF", Button = language.Text("Play now")
        }.Html();
        Assert.Contains("lang=\"es\"", html);
        Assert.Contains("Jugar ahora", html);
        Assert.DoesNotContain("<b>A</b>", html);
        Assert.Contains("href=\"/play?room=BCDF\"", html);
        ctx.Request.QueryString = new QueryString("?hl=../../invalid");
        ctx.Request.Headers.AcceptLanguage = "ja;q=0, pt-PT";
        Assert.Equal("pt-BR", LinkLanguage.For(ctx.Request).Tag);
    }
}
