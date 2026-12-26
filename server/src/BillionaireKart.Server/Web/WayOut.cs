using System.Text.Encodings.Web;
using System.Text.RegularExpressions;

namespace BillionaireKart.Server.Web;

/// <summary>The way out of another app's browser. A link pressed in Threads or Instagram opens in a small browser of theirs, where
/// the game cannot be installed and does not play well. The visitor gets this small page first, which asks the app to open the
/// phone's own browser, with the whole address and whatever tracking it carries. Nobody has to press anything where the app
/// allows that. Where it does not, a button does the same with a press (docs/in-app-browsers.md). The page cannot tell which it
/// was: a phone may take seconds to change apps, and says nothing of it until then. So it never goes on by itself.
///
/// It has to be a page of its own: these apps pass on what a page says in its head and drop what its script does unasked, and
/// a browser follows such a line only once everything else on the page is loaded. So nothing here is fetched.
/// src/platform/way-out.js is the same for a press, which more apps allow.</summary>
public static partial class WayOut
{
    /// <summary>"The visitor stays here": set when they chose to, for half an hour.</summary>
    const string Stay = "bk_stay";

    [GeneratedRegex(@"iPhone|iPad|iPod")] private static partial Regex Apple();
    // Pages for people. A file, the API, the admin, a phone used as a controller, and the legal pages are left alone.
    [GeneratedRegex(@"\A/(?:play|[trs]/[a-z0-9-]+/?|(?:tracks|quiz|download)(?:/[a-z0-9-]+)*/?)?\z", RegexOptions.IgnoreCase)] private static partial Regex Page();

    /// <summary>The app to leave, if it is known to pass such a page on.</summary>
    internal static string? App(string agent)
    {
        bool Is(string s) => agent.Contains(s, StringComparison.Ordinal);
        bool apple = Apple().IsMatch(agent), android = !apple && Is("Android");
        if (!apple && !android) return null;
        return Is("Barcelona") ? "threads" : Is("Instagram") ? "instagram" : Is(" Line/") ? "line" : Is("KAKAOTALK") ? "kakaotalk"
            : apple ? Is("MessengerForiOS") ? "messenger" : Is("LinkedInApp") ? "linkedin" : null   // Facebook's own app there wants a press
            : Is("Orca-Android") ? "messenger" : Is("FB_IAB") || Is("FBAN") || Is("FBAV") ? "facebook" : null;
    }

    /// <summary>Whether this request gets the page. nginx decides the same in production (ops/nginx/billionaire-kart.conf).</summary>
    public static bool Wanted(HttpRequest r) => HttpMethods.IsGet(r.Method) && App(r.Headers.UserAgent.ToString()) != null && Page().IsMatch(r.Path.Value ?? "")
        && !r.Query.ContainsKey("openExternalBrowser") && !r.Cookies.ContainsKey(Stay)
        && !(Uri.TryCreate(r.Headers.Referer.ToString(), UriKind.Absolute, out var from) && from.Authority == r.Host.Value);   // already looking around

    /// <summary>The address that makes the app open <paramref name="url"/> in the phone's browser. It says which app that was: the browser is not told.</summary>
    internal static string Address(string url, string app, bool apple, string how = "")
    {
        url += $"{(url.Contains('?') ? '&' : '?')}out={app}{how}";
        var whole = Uri.EscapeDataString(url);
        return app switch
        {
            "line" => url + "&openExternalBrowser=1",
            "kakaotalk" => "kakaotalk://web/openExternal?url=" + whole,
            _ when !apple => $"intent://{url[(url.IndexOf("//", StringComparison.Ordinal) + 2)..]}#Intent;scheme={url[..url.IndexOf(':')]};action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end",
            "threads" => "barcelona://extbrowser/?url=" + whole,
            "instagram" => "instagram://extbrowser/?url=" + whole,
            _ => "x-safari-" + url,
        };
    }

    /// <summary>The site a visit came from, for a browser that was not told: by the app that sent it on, else by the mark that site puts on its
    /// links. Facebook's is on Instagram's and Threads' links too, so it names none of them.</summary>
    public static string? Sender(string? app, string? click) => app?.Split('-')[0] switch
    {
        "threads" => "threads.com", "instagram" => "instagram.com", "facebook" => "facebook.com", "messenger" => "messenger.com", "linkedin" => "linkedin.com", "line" => "line.me", "kakaotalk" => "kakaotalk.com",
        _ => click switch
        {
            "igshid" or "igsh" => "instagram.com", "xmt" => "threads.com", "ttclid" => "tiktok.com", "twclid" => "x.com", "rdt_cid" => "reddit.com", "li_fat_id" => "linkedin.com",
            "epik" => "pinterest.com", "ScCid" => "snapchat.com", "gclid" or "gbraid" or "wbraid" => "google.com", "msclkid" => "bing.com", _ => null,
        },
    };

    /// <param name="asked">The path and query the visitor asked for, as they came.</param>
    static IResult Show(HttpContext ctx, string asked)
    {
        var agent = ctx.Request.Headers.UserAgent.ToString();
        if (App(agent) is not { } app || !asked.StartsWith('/') || asked.StartsWith("//")) return Results.NotFound();
        ctx.Response.Headers.CacheControl = "no-store";
        bool apple = Apple().IsMatch(agent);
        var url = $"{ctx.Request.Scheme}://{ctx.Request.Host}{asked}";
        var e = HtmlEncoder.Default;
        var words = LinkLanguage.For(ctx.Request);
        return Results.Content($$"""
            <!doctype html>
            <html lang="{{words.Tag}}"{{(words.Tag == "ar" ? " dir=\"rtl\"" : "")}}>
            <head>
            <meta charset="utf-8">
            <meta http-equiv="refresh" content="0;url={{e.Encode(Address(url, app, apple))}}">
            <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
            <meta name="theme-color" content="#0b1026">
            <meta name="robots" content="noindex">
            <title>Billionaire Kart</title>
            <style>
              @font-face { font-family: "Luckiest Guy"; src: url("/assets/fonts/luckiestguy-latin.woff2") format("woff2"); font-display: swap; }
              @font-face { font-family: "Bangers"; src: url("/assets/fonts/bangers-latin-400-normal.woff2") format("woff2"); font-display: swap; }
              @font-face { font-family: "Bangers"; src: url("/assets/fonts/bangers-vietnamese-400-normal.woff2") format("woff2"); font-display: swap; unicode-range: U+0102-0103,U+0110-0111,U+0128-0129,U+0168-0169,U+01A0-01A1,U+01AF-01B0,U+0300-0301,U+0303-0304,U+0308-0309,U+0323,U+0329,U+1EA0-1EF9,U+20AB; }
              :lang(vi) a { font-family: "Bangers", sans-serif; }
              body { margin: 0; min-height: 100vh; min-height: 100dvh; display: grid; place-items: center; background: radial-gradient(ellipse at 50% 38%, #1d2a6b 0%, #0b1026 62%); color: #fff; }
              main { width: min(420px, 100% - 48px); display: grid; gap: 18px; text-align: center; }
              h1 { margin: 0 0 14px; font: 44px/1 "Luckiest Guy", "Arial Black", sans-serif; letter-spacing: .02em; color: #ffd23c; }
              a { padding: 18px 20px 14px; border-radius: 18px; border: 4px solid #12142b; background: linear-gradient(180deg, #fff, #e8ecf7); color: #12142b; box-shadow: 0 6px 0 #060b2180; text-decoration: none; font: 24px/1.1 "Luckiest Guy", "Arial Black", sans-serif; letter-spacing: .02em; }
              a.go { background: linear-gradient(180deg, #7dffc9, #2ee6a6); }
              a:focus-visible { outline: 5px solid #ffd23c; outline-offset: 3px; }
              i { width: 18px; height: 18px; margin: 0 5px; display: inline-block; border-radius: 50%; background: #ff4d4d; animation: light 1.2s infinite both; }
              i:nth-child(2) { animation-delay: .15s } i:nth-child(3) { animation-delay: .3s } i:nth-child(4) { animation-delay: .45s } i:nth-child(5) { animation-delay: .6s }
              @keyframes light { 0%, 100% { opacity: .2 } 50% { opacity: 1 } }
              @media (prefers-reduced-motion: reduce) { i { animation: none } }
              /* Whoever is on the way out sees the lights alone. The buttons are for an app that did nothing, and for whoever comes back. */
              #wait { position: absolute; inset: 0; display: grid; grid-auto-flow: column; place-content: center; animation: gone .2s 1.4s both; }
              main { animation: come .3s 1.5s both; }
              @keyframes gone { to { opacity: 0; visibility: hidden } }
              @keyframes come { from { opacity: 0; visibility: hidden } }
            </style>
            </head>
            <body>
            <div id="wait"><i></i><i></i><i></i><i></i><i></i></div>
            <main>
            <h1 lang="en" dir="ltr">Billionaire Kart</h1>
            <a class="go" href="{{e.Encode(Address(url, app, apple, "-tap"))}}">{{e.Encode(words.Text("Open in browser"))}}</a>
            <a href="{{e.Encode(asked)}}" onclick="document.cookie='{{Stay}}=1; Max-Age=1800; Path=/; SameSite=Lax{{(ctx.Request.IsHttps ? "; Secure" : "")}}'">{{e.Encode(words.Text("Play here"))}}</a>
            </main>
            </body>
            </html>
            """, "text/html; charset=utf-8");
    }

    /// <summary>nginx sends its visitors here, with what they asked for in a header only it can set. The development server has no nginx (<see cref="Use"/>).</summary>
    public static void Map(WebApplication app) => app.MapGet("/out", (HttpContext ctx) => Show(ctx, ctx.Request.Headers["X-Asked"].ToString()));

    public static void Use(WebApplication app) => app.Use((ctx, next) => Wanted(ctx.Request) ? Show(ctx, ctx.Request.Path.ToUriComponent() + ctx.Request.QueryString).ExecuteAsync(ctx) : next(ctx));
}
