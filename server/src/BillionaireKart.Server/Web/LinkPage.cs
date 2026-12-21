using System.Text.Encodings.Web;
using System.Text.RegularExpressions;

namespace BillionaireKart.Server.Web;

/// <summary>The page behind a link that players send (a result, /s/; a room, /r/): its preview for the app it is pasted in, and
/// for a person the way on into the game.</summary>
public sealed partial class LinkPage
{
    public string Language { get; init; } = "en";
    public required string Title { get; init; }
    public required string Description { get; init; }
    /// <summary>The preview's picture, 1200 by 630.</summary>
    public required string Image { get; init; }
    /// <summary>The address that stands for this page wherever it was found, for a page that never changes. Left out, each address is its own.</summary>
    public string? Url { get; init; }
    /// <summary>Where the game carries on, and what the button there says for someone without scripts.</summary>
    public required string Game { get; init; }
    public required string Button { get; init; }
    public bool Redirect { get; init; }

    /// <summary>Link previewers. They get the page without the redirect, so one that runs scripts still reads this
    /// page's preview instead of the game's. Apple's previewer says facebookexternalhit and Twitterbot.</summary>
    [GeneratedRegex("bot|crawl|spider|facebookexternalhit|facebot|whatsapp|slack|discord|telegram|skype|embedly|iframely|vkshare|pinterest|preview", RegexOptions.IgnoreCase)]
    private static partial Regex Previewer();

    public static bool IsPreviewer(HttpRequest request) => Previewer().IsMatch(request.Headers.UserAgent.ToString());

    /// <summary>Which sending of a link this is (?i=): each tap on Share has a code of its own (src/core/links.js).</summary>
    public static string? SentCode(HttpRequest request) => request.Query["i"].ToString() is { Length: >= 8 and <= 16 } i && i.All(char.IsAsciiLetterOrDigit) ? i : null;

    /// <summary>The app that asks for a link's preview, by how it calls itself. Apple's Messages says it is Facebook and Twitter at once.</summary>
    internal static string PreviewedBy(string agent)
    {
        bool Says(string s) => agent.Contains(s, StringComparison.OrdinalIgnoreCase);
        return Says("facebookexternalhit") && Says("Twitterbot") ? "Messages" : Says("WhatsApp") ? "WhatsApp" : Says("Discord") ? "Discord" : Says("Slack") ? "Slack" : Says("Telegram") ? "Telegram"
            : Says("Twitterbot") ? "X" : Says("facebook") || Says("facebot") ? "Facebook or Instagram" : Says("LinkedIn") ? "LinkedIn" : Says("Pinterest") ? "Pinterest" : Says("Skype") || Says("Teams") ? "Microsoft Teams"
            : Says("reddit") ? "Reddit" : Says("vkShare") ? "VK" : Says("Googlebot") || Says("bingbot") ? "A search engine" : "Another app";
    }

    public string Html()
    {
        var e = HtmlEncoder.Default;
        string T = e.Encode(Title), D = e.Encode(Description), image = e.Encode(Image), game = e.Encode(Game);
        // The page a person sees for a moment (or for good, without scripts): the card, the challenge, and one way in.
        return $$"""
            <!doctype html>
            <html lang="{{e.Encode(Language)}}"{{(Language == "ar" ? " dir=\"rtl\"" : "")}}>
            <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <title>{{T}}</title>
            {{(Redirect ? $"<script>location.replace({System.Text.Json.JsonSerializer.Serialize(Game)})</script>" : "")}}
            <meta name="description" content="{{D}}">
            <meta name="robots" content="noindex">
            <meta name="theme-color" content="#0b1026">
            <meta property="og:type" content="website">
            <meta property="og:site_name" content="Billionaire Kart">
            <meta property="og:title" content="{{T}}">
            <meta property="og:description" content="{{D}}">
            {{(Url != null ? $"<meta property=\"og:url\" content=\"{e.Encode(Url)}\">" : "")}}
            <meta property="og:image" content="{{image}}">
            <meta property="og:image:type" content="image/jpeg">
            <meta property="og:image:width" content="1200">
            <meta property="og:image:height" content="630">
            <meta property="og:image:alt" content="{{D}}">
            <meta name="twitter:card" content="summary_large_image">
            <link rel="icon" href="/assets/icons/icon-192.png">
            <link rel="apple-touch-icon" href="/assets/icons/icon-180.png">
            <style>
              @font-face { font-family: "Luckiest Guy"; src: url("/assets/fonts/luckiestguy-latin.woff2") format("woff2"); font-display: swap; }
              @font-face { font-family: "Fredoka"; src: url("/assets/fonts/fredoka-latin.woff2") format("woff2"); font-weight: 300 700; font-display: swap; }
              body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: radial-gradient(ellipse at 50% 40%, #1b2350, #0b1026); color: #fffdf5; font: 600 18px/1.4 "Fredoka", "Trebuchet MS", sans-serif; }
              main { width: min(640px, 100% - 32px); text-align: center; padding: 24px 0; }
              img { width: 100%; height: auto; border-radius: 16px; border: 4px solid #12142b; box-shadow: 0 10px 30px rgba(0,0,0,.5); }
              h1 { font: 28px/1.15 "Luckiest Guy", "Arial Black", sans-serif; letter-spacing: .02em; margin: 22px 0 6px; }
              p { margin: 0 0 24px; opacity: .85; }
              a { display: inline-block; padding: 14px 40px 10px; border-radius: 18px; background: linear-gradient(180deg, #7dffc9, #2ee6a6); color: #12142b; text-decoration: none; font: 24px "Luckiest Guy", "Arial Black", sans-serif; letter-spacing: .02em; border: 4px solid #12142b; box-shadow: 0 6px 0 rgba(0,0,0,.42); }
            </style>
            </head>
            <body>
            <main>
            <img src="{{image}}" width="1200" height="630" alt="{{D}}">
            <h1>{{T}}</h1>
            <p>{{D}}</p>
            <a href="{{game}}">{{e.Encode(Button)}}</a>
            </main>
            </body>
            </html>
            """;
    }
}
