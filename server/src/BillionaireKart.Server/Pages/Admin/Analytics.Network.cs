using System.Globalization;
using System.Text.Json;
using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Pages.Admin;

/// <summary>The pictures' data (wwwroot/admin/network.js), and the words the network pages share.</summary>
public static class NetworkView
{
    /// <summary>A map past this many people is a ball of wool: the most connected are shown, and the page says so.</summary>
    public const int MostOnMap = 220;
    static long Ms(DateTimeOffset t) => t.ToUnixTimeMilliseconds();

    static string Sub(Node n)
    {
        var p = new List<string>();
        if (n.Shown.Also != null) p.Add(n.Shown.Also);
        if (n.By != null) p.Add($"{(n.How == Told.Maybe ? "maybe told by" : "brought by")} {n.By.Name}");
        if (n.Brought.Count > 0) p.Add($"brought {Fmt.People(n.Brought.Count)}{(n.Reach > n.Brought.Count ? $", {Fmt.Count(n.Reach)} in all" : "")}");
        if (n.Friends > 0) p.Add($"plays with {Fmt.Count(n.Friends)}");
        p.Add(n.Opened ? $"{Fmt.Races(n.Races)} on {(n.Days == 1 ? "1 day" : n.Days + " days")}" : "never opened the game");
        var s = string.Join(", ", p);
        return char.ToUpperInvariant(s[0]) + s[1..];
    }

    public static string Map(IEnumerable<Node> people, Func<Node, double>? size = null)
    {
        var shown = people.Distinct().ToList(); var set = shown.ToHashSet();
        double most = Math.Max(1e-9, shown.Count == 0 ? 1 : shown.Max(size ?? (n => n.Pull)));
        return JsonSerializer.Serialize(new
        {
            people = shown.Select(n => new { id = n.Id, name = n.Name, mine = n.Shown.Mine, url = n.Url, group = n.Group, size = (size ?? (x => x.Pull))(n) / most, first = Ms(n.First), last = Ms(n.Last), sub = Sub(n) }),
            ties = shown.SelectMany(n => n.Ties).Distinct().Where(t => set.Contains(t.A) && set.Contains(t.B) && (t.Real || t.Maybe)).Select(t => new { a = t.A.Id, b = t.B.Id, close = Math.Round(t.Closeness, 1), kind = t.Together ? "played" : t.Real ? "told" : "maybe", at = Ms(t.First == DateTimeOffset.MaxValue ? (t.A.First > t.B.First ? t.A.First : t.B.First) : t.First), why = t.Why }),
        });
    }

    public static string Chains(IEnumerable<Node> roots, int most = 60)
    {
        var rows = new List<Node>();
        foreach (var r in roots) { var all = new List<Node> { r }; for (int i = 0; i < all.Count; i++) all.AddRange(all[i].Brought); if (rows.Count > 0 && rows.Count + all.Count > most) break; rows.AddRange(all.Take(most)); }
        return JsonSerializer.Serialize(new { people = rows.Select(n => new { id = n.Id, name = n.Name, url = n.Url, group = n.Group, by = n.By?.Id, how = n.How.ToString().ToLowerInvariant(), reach = n.Reach, stayed = n.Stayed, first = Ms(n.First), sub = Sub(n) }) });
    }

    public static string How(Told how) => how switch { Told.Link => "A copy of a friend’s address", Told.Shared => "A friend’s shared result", Told.Room => "A friend’s room", Told.Couch => "A controller on a friend’s screen", Told.Maybe => "Word of mouth, probably", _ => "" };
}

/// <summary>The Analytics page's Network section.</summary>
public sealed partial class AnalyticsModel
{
    public Network Net { get; private set; } = new();
    /// <summary>The network's people who were active in the span.</summary>
    public List<Node> NetPeople { get; private set; } = [];
    public List<Node> OnMap { get; private set; } = [];
    public List<Node> Spreaders { get; private set; } = [];
    public List<Node> Connectors { get; private set; } = [];
    public List<Node> Roots { get; private set; } = [];
    public List<FriendGroup> FriendGroups { get; private set; } = [];
    /// <summary>People by how many tellings they are from someone who found the game alone: 0 alone, 1 told by them, and so on.</summary>
    public int[] Generations { get; private set; } = [];
    public List<(string Label, int N)> CameHow { get; private set; } = [];
    public List<(string App, int N)> Pasted { get; private set; } = [];
    public List<(string Way, int N)> JoinedHow { get; private set; } = [];
    /// <summary>Links sent in the span, and the people who opened one: of those, the new ones, who raced, and who then brought someone.</summary>
    public (int Sent, int Opened, int New, int Raced, int Passed) Links { get; private set; }
    public double? PassingOn { get; private set; }

    sealed class Counted { public string K { get; set; } = ""; public int N { get; set; } }

    async Task LoadNetwork(Networks networks)
    {
        Net = await networks.GetAsync();
        NetPeople = Net.People.Where(p => p.Last >= Slice.From).ToList();
        var players = NetPeople.Where(p => p.Opened).ToList();
        OnMap = NetPeople.Where(p => p.Ties.Any(t => t.Real || t.Maybe)).OrderByDescending(p => p.Pull + p.Ties.Sum(t => t.Closeness) / 50).Take(NetworkView.MostOnMap).ToList();
        Spreaders = NetPeople.Where(p => p.Brought.Count > 0 || p.SentOpened > 0).OrderByDescending(p => p.Pull).Take(20).ToList();
        Connectors = NetPeople.Where(p => p.Bridge > 0).OrderByDescending(p => p.Bridge).Take(8).ToList();
        Roots = NetPeople.Where(p => p.By == null && p.Reach > 0).OrderByDescending(p => p.Reach).ToList();
        FriendGroups = Net.Groups.Where(g => g.Plays && g.Last >= Slice.From).Take(12).ToList();
        var fresh = players.Where(p => p.First >= Slice.From).ToList();
        Generations = [.. Enumerable.Range(0, Math.Min(8, players.Count == 0 ? 0 : players.Max(p => p.Depth) + 1)).Select(d => players.Count(p => p.Depth == d))];
        CameHow = new[] { Told.Room, Told.Shared, Told.Link, Told.Couch, Told.Maybe }.Select(h => (NetworkView.How(h), fresh.Count(p => p.By != null && p.How == h))).Append(("Nobody we can see", fresh.Count(p => p.By == null))).ToList();
        var gaps = NetPeople.Where(p => p.By != null && p.How != Told.Maybe).Select(p => (p.First - p.By!.First).TotalSeconds).Order().ToList();
        PassingOn = gaps.Count > 0 ? gaps[gaps.Count / 2] : null;

        Pasted = (await db.Database.SqlQuery<Counted>($"""
            SELECT app AS "K", count(DISTINCT (share_id, coalesce(code, '')))::int AS "N" FROM link_views WHERE at >= {Slice.From} AND app IS NOT NULL GROUP BY 1
            UNION ALL SELECT 'app:' || (props->>'via'), count(*)::int FROM analytics_events WHERE at >= {Slice.From} AND name IN ('share', 'invite') AND props->>'via' <> '' GROUP BY 1
            """).ToListAsync()).GroupBy(c => c.K.StartsWith("app:", StringComparison.Ordinal) ? SentWith(c.K[4..]) : c.K).Select(g => (g.Key, g.Sum(c => c.N))).OrderByDescending(x => x.Item2).ToList();
        JoinedHow = (await db.Database.SqlQuery<Counted>($"""
            SELECT coalesce(e.props->>'how', '') AS "K", count(*)::int AS "N" FROM analytics_events e JOIN analytics_visits v ON v.id = e.visit_id
            WHERE NOT v.automated AND e.at >= {Slice.From} AND e.name = 'room_enter' AND e.props->>'by' = 'join' AND e.props->>'public' = 'false' GROUP BY 1
            """).ToListAsync()).Select(c => (c.K switch { "link" => "A link", "scan" => "Scanning the QR code", "typed" => "Typing the four letters", "near" => "A room nearby", "gamecenter" => "A Game Center invitation", "paste" => "Pasting a message", "back" => "Coming back to the room", _ => "Not recorded" }, c.N)).OrderByDescending(x => x.N).ToList();
        int sent = (await db.Database.SqlQuery<int>($"SELECT count(DISTINCT props->>'code')::int AS \"Value\" FROM analytics_events WHERE at >= {Slice.From} AND name IN ('share', 'invite') AND coalesce(props->>'how', '') NOT IN ('cancelled', 'failed', 'preparing', 'again')").ToListAsync())[0];
        var followed = NetPeople.Where(p => p.Followed >= Slice.From).ToList(); var came = followed.Where(p => p.First >= Slice.From && p.By != null).ToList(); var raced = came.Where(p => p.Races > 0).ToList();
        Links = (sent, followed.Count, came.Count, raced.Count, raced.Count(p => p.Brought.Any(b => b.How != Told.Maybe)));
    }

    /// <summary>An app by what Android and Apple call it when something is shared to it.</summary>
    public static string SentWith(string via)
    {
        bool Says(string s) => via.Contains(s, StringComparison.OrdinalIgnoreCase);
        return Says("whatsapp") ? "WhatsApp" : Says("discord") ? "Discord" : Says("slack") ? "Slack" : Says("telegram") ? "Telegram" : Says("instagram") ? "Instagram" : Says("snapchat") ? "Snapchat" : Says("messenger") || Says("com.facebook.orca") ? "Messenger"
            : Says("facebook") || Says("katana") ? "Facebook" : Says("twitter") ? "X" : Says("reddit") ? "Reddit" : Says("AirDrop") || Says("nearby") || Says("quickshare") ? "AirDrop or Quick Share" : Says("CopyToPasteboard") || Says("clipboard") ? "Copied"
            : Says("mail") || Says("com.google.android.gm") ? "Email" : Says("activity.Message") || Says("messaging") || Says("mms") || Says("sms") ? "Messages" : Says("signal") || Says("securesms") ? "Signal" : "Another app";
    }
}

/// <summary>Two people: how they are connected, how close they are, and everything they did together.</summary>
public sealed class AnalyticsPairModel(KartDb db, Networks networks) : PageModel
{
    public sealed class Meeting { public string What { get; set; } = ""; public DateTimeOffset At { get; set; } public double Minutes { get; set; } public int Races { get; set; } public int Others { get; set; } public string Code { get; set; } = ""; }
    public Node A { get; private set; } = null!;
    public Node B { get; private set; } = null!;
    public Tie? Tie { get; private set; }
    public List<Node>? Path { get; private set; }
    public Network Net { get; private set; } = null!;
    public List<Node> Mutual { get; private set; } = [];
    public List<Meeting> Meetings { get; private set; } = [];

    public async Task<IActionResult> OnGetAsync(Guid a, Guid b)
    {
        Net = await networks.GetAsync();
        if (Net.Of(a) is not { } x || Net.Of(b) is not { } y || x == y) return NotFound();
        (A, B) = (x, y);
        Tie = Net.Between(A, B);
        Path = Net.Path(A, B);
        var friends = A.Ties.Where(t => t.Real).Select(t => t.Other(A)).ToHashSet();
        Mutual = B.Ties.Where(t => t.Real).Select(t => t.Other(B)).Where(friends.Contains).OrderByDescending(n => Net.Between(A, n)!.Closeness + Net.Between(B, n)!.Closeness).ToList();
        Guid pa = A.Player?.Id ?? Guid.Empty, pb = B.Player?.Id ?? Guid.Empty;
        Meetings = await db.Database.SqlQuery<Meeting>($"""
            SELECT CASE WHEN a.public THEN 'public' ELSE 'room' END AS "What", greatest(a.joined_at, b.joined_at) AS "At", a.code AS "Code",
                   (extract(epoch FROM least(coalesce(a.left_at, now()), coalesce(b.left_at, now())) - greatest(a.joined_at, b.joined_at)) / 60)::float8 AS "Minutes",
                   (SELECT count(*) FROM (SELECT unnest(a.races) INTERSECT SELECT unnest(b.races)) r)::int AS "Races",
                   (SELECT count(DISTINCT o.player_id) FROM room_stays o WHERE o.room = a.room AND o.player_id NOT IN (a.player_id, b.player_id))::int AS "Others"
            FROM room_stays a JOIN room_stays b ON b.room = a.room AND a.joined_at < coalesce(b.left_at, now()) AND b.joined_at < coalesce(a.left_at, now())
            WHERE a.player_id = {pa} AND b.player_id = {pb} ORDER BY 2 DESC LIMIT 200
            """).ToListAsync();
        return Page();
    }

    /// <summary>How one person on the path is tied to the next, in a word or two.</summary>
    public static string Step(Tie t) => t.Together ? $"{t.Word}, {(t.Days == 1 ? "1 day together" : t.Days + " days together")}" : t.Brought ? "One brought the other" : t.Links > 0 ? "Opened a link" : "Took on a result";
    public static string Date(DateTimeOffset t) => t.UtcDateTime.ToString("MMM d, yyyy", CultureInfo.InvariantCulture);
}
