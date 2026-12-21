using BillionaireKart.Server.Web;
using Microsoft.AspNetCore.Http;

namespace BillionaireKart.Tests;

public sealed class LinkLanguageTests
{
    [Fact]
    public void PreviewLanguageDoesNotChangeTheRecipientsRaceOrAllowMarkup()
    {
        var ctx = new DefaultHttpContext();
        ctx.Request.Headers.AcceptLanguage = "en;q=0.3, zh-TW;q=0.9, fr;q=0.5";
        Assert.Equal("zh-Hant", LinkLanguage.For(ctx.Request).Tag);
        ctx.Request.QueryString = new QueryString("?hl=es-419");
        var language = LinkLanguage.For(ctx.Request);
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
