namespace BillionaireKart.Server.Analytics;

/// <summary>One name for each place that sends people. A link that somebody tags says "reddit" or "hackernews" where the database's
/// analytics_referrer says Reddit and Hacker News for a visit without a tag: they are the same place.</summary>
public static class Sources
{
    static readonly Dictionary<string, string> Known = new[]
    {
        "Baidu", "Bing", "Bluesky", "Brave Search", "ChatGPT", "Claude", "Copilot", "CrazyGames", "Discord", "DuckDuckGo", "Ecosia", "Email", "Facebook", "Gemini", "Google", "Hacker News", "Instagram", "itch.io",
        "Kagi", "Kongregate", "LINE", "LinkedIn", "Lobsters", "Mastodon", "Messenger", "Microsoft Teams", "Naver", "Newgrounds", "Perplexity", "Pinterest", "Poki", "Product Hunt", "Qwant", "Reddit", "Slack",
        "Snapchat", "Startpage", "Telegram", "Threads", "TikTok", "Tumblr", "Twitch", "VK", "WeChat", "WhatsApp", "X", "Yahoo", "Yandex", "YouTube",
    }.ToDictionary(Plain).Concat([KeyValuePair.Create("twitter", "X"), KeyValuePair.Create("ig", "Instagram"), KeyValuePair.Create("fb", "Facebook")]).ToDictionary();
    static string Plain(string name) => string.Concat(name.ToLowerInvariant().Where(c => c is not (' ' or '.' or '-' or '_')));

    public static string Name(string source) => Known.GetValueOrDefault(Plain(source), source);
    public static bool Is(string name) => Known.ContainsKey(Plain(name));
    /// <summary>The same in SQL, for the visit v.</summary>
    public static readonly string Sql = $"CASE regexp_replace(lower(v.source), '[ ._-]', '', 'g') {string.Join(' ', Known.Select(k => $"WHEN '{k.Key}' THEN '{k.Value}'"))} ELSE v.source END";
}
