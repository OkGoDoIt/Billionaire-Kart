using BillionaireKart.Server.Analytics;

namespace BillionaireKart.Server.Desk;

/// <summary>One link that the owner posted: who came by it, how far they got, and the link itself.</summary>
public static class LinkPage
{
    public static PostedLink? Find(DeskBook b, string? tag) => tag == null ? null : b.Links.FirstOrDefault(l => l.Tag.Equals(tag, StringComparison.OrdinalIgnoreCase)) ?? (tag.Contains("%2F", StringComparison.OrdinalIgnoreCase) ? Find(b, tag.Replace("%2F", "/", StringComparison.OrdinalIgnoreCase)) : null);

    static IEnumerable<Visit> Uses(DeskBook b, PostedLink l) => b.Keep("link-uses", () => b.Visits.Where(v => v.Came.Link != null).ToLookup(v => v.Came.Link!, StringComparer.OrdinalIgnoreCase))[l.Tag];
    /// <summary>A link that was only seen in visits has no day on which it was posted, but one on which it was first used, also after it got a name.</summary>
    static bool Found(DeskBook b, PostedLink l) => !l.Made || Uses(b, l).FirstOrDefault()?.At <= l.At;
    /// <summary>"Posted Dec 15".</summary>
    public static string Posted(DeskBook b, PostedLink l) => (Found(b, l) ? "First used " : "Posted ") + Say.OnDay(DeskClock.Day(l.At)).Replace("on ", "");
    /// <summary>"Link you posted on Dec 15", and where, when its name does not say so.</summary>
    static string Kind(DeskBook b, PostedLink l)
    {
        var day = Say.OnDay(DeskClock.Day(l.At)); var site = Sources.Is(l.Site) && !l.Name.Contains(l.Site, StringComparison.OrdinalIgnoreCase) ? $"Link on {l.Site}" : null;
        return Found(b, l) ? $"{site ?? "Link you posted"}, first used {day}" : site != null ? $"{site}, posted {day}" : $"Link you posted {day}";
    }
    /// <summary>People who opened it and had come to the game some other way before.</summary>
    public static List<Person> Again(View v, PostedLink l) => [.. Uses(v.Book, l).Where(x => v.Span.Has(x.Day) && (v.You || !x.P!.You) && x.P!.Came.Link?.Equals(l.Tag, StringComparison.OrdinalIgnoreCase) != true).OrderByDescending(x => x.At).Select(x => x.P!).Distinct()];
    /// <summary>Whether somebody else ever opened it. Then it stays, as they did come by it.</summary>
    public static bool Used(DeskBook b, PostedLink l) => Uses(b, l).Any(x => !x.P!.You);

    /// <summary>"The front page", "A race on Davos Circuit".</summary>
    public static string Opens(string path) => path.Split('/', StringSplitOptions.RemoveEmptyEntries) switch { ["play"] => "The game", ["t", var t] => $"A race on {Names.Track(t)}", ["tracks", var t] => $"The page of {Names.Track(t)}", _ => "The front page" };

    public static Page? Of(View v, string id)
    {
        var d = v.Screen; if (Find(v.Book, id) is not { } l) return null; var g = GrowthPlace.ByLink.One(v, l.Label); bool any = g.People.Count > 0;
        var with = new Dictionary<string, string> { ["id"] = l.Tag }; var again = Again(v, l); var mine = v.You ? null : Uses(v.Book, l).LastOrDefault(x => x.P!.You);
        var buttons = Markup.Of($"<button type=\"button\" class=\"btn\" data-copy=\"{l.Url}\" data-k=\"copy-link\">Copy link</button><button type=\"button\" class=\"btn\" data-show=\"rename\" data-gone data-name data-k=\"rename\">{(l.Made ? "Rename" : "Name")}</button>{(l.Made && !Used(v.Book, l) ? Acts.Button(d, "unpost-link", "Delete", with, "btn bad") : null)}");
        var name = Acts.Form(d, "name-link", with, Markup.Of($"<div id=\"rename\" hidden><label class=\"vh\" for=\"link-name\">What you call this link</label><input class=\"name-in\" id=\"link-name\" name=\"name\" value=\"{l.Name}\" maxlength=\"80\" autocomplete=\"off\" required><div class=\"acts\"><button class=\"btn go\">Save</button><button type=\"button\" class=\"btn\" data-hide=\"rename\">Cancel</button></div></div>"));
        var head = Markup.Of($"<div class=\"hd do-top\"><div class=\"wide\"><p class=\"kind\">{Kind(v.Book, l)}</p>{name}<h1>{l.Name}</h1></div><div class=\"do\">{buttons}</div></div>");
        var lead = any || again.Count == 0 && v.F.Count > 0 ? GrowthParts.Lead(v, g) : again.Count == 0 ? Markup.Of($"<p class=\"lead\"><b>Nobody {(v.Span.IsAll ? "has come by it yet" : "came by it" + v.When)}.</b></p>") : Markup.Of($"<p class=\"lead\"><b>Nobody new came by it{(v.Span.IsAll ? " yet" : v.When)}.</b></p>");
        var before = again.Count == 0 ? null : Markup.Of($"<p class=\"big\"><b>{Say.People(again.Count)} opened it who had been here before.</b></p><div class=\"fkl\">{again.Take(8).Select(p => Draw.PersonRow(d, p, null, Markup.Of($"{GrowthParts.Amount(p)}")))}</div>");
        return new(l.Name, head + lead + GrowthParts.Body(GrowthParts.HowFar(v, g), GrowthParts.EachDay(v, g, DeskClock.Day(l.At)), GrowthParts.Onward(v, g), GrowthParts.Who(v, g), GrowthParts.Section("Not new", before),
            GrowthParts.Told(v, g, "Played on", "model"), GrowthParts.Told(v, g, "Where they are", "where"),
            GrowthParts.Section("Opens", Markup.Of($"<p class=\"big\">{Opens(l.Path)}</p>{(mine != null ? Markup.Of($"<p class=\"m s\">You opened it {Say.Said(mine.At)}.</p>") : null)}")), GrowthParts.Address(l.Url)));
    }
}

/// <summary>"New link" above the list of links: where it will be posted, what it opens, and a note. The address is shown as it is made (admin/link.js).</summary>
public static class LinkMaker
{
    /// <summary>Where a game like this is posted. Anything else can be typed.</summary>
    static readonly string[] Sites = ["Reddit", "Hacker News", "Discord", "X", "Bluesky", "YouTube", "TikTok", "Instagram", "Facebook", "LinkedIn", "Product Hunt", "itch.io", "Newsletter"];
    static readonly (string Key, string Name)[] Opens = [("front", "Front page"), ("game", "The game"), ("race", "A race on a track"), ("track", "A track’s page")];

    public static Markup Of(View v)
    {
        var d = v.Screen; if (v.F.Count > 0 || v.Q.Length > 0) return Markup.Empty;
        // what is taken, so that the address on the screen is the one that is saved
        var taken = System.Text.Json.JsonSerializer.Serialize(new { site = BookLoader.Site, day = Say.Date(DeskClock.Today), tags = v.Book.Links.Select(l => l.Tag.ToLowerInvariant()), names = v.Book.Links.Select(l => l.Name.ToLowerInvariant()) });
        Markup Choice(string name, string value, Markup text, bool on = false) => Markup.Of($"<label class=\"pill\"><input type=\"radio\" name=\"{name}\" value=\"{value}\"{(on ? Markup.Raw(" checked") : null)}>{text}</label>");
        var form = Markup.Of($"""
            <fieldset><legend>Where will you post it?</legend><div class="pills">{Sites.Select(s => Choice("site", s, Markup.Of($"{Glyphs.Of(v.Book, "came", s)}{s}")))}</div>
            <input class="field" name="other" maxlength="40" placeholder="Somewhere else" aria-label="Somewhere else" autocomplete="off"></fieldset>
            <fieldset><legend>What does it open?</legend><div class="pills">{Opens.Select((o, i) => Choice("opens", o.Key, Markup.Of($"{o.Name}"), i == 0))}</div>
            <select class="field" name="track" aria-label="Which track" data-tracks>{Names.AllTracks.Select(t => Markup.Of($"<option value=\"{t}\">{Names.Track(t)}</option>"))}</select></fieldset>
            <label class="lab" for="link-note">A note, to tell two apart</label><input class="field" id="link-note" name="note" maxlength="40" placeholder="r/WebGames" autocomplete="off">
            <div class="made" data-made aria-live="polite" hidden><b></b><p class="url"></p></div>
            <input type="hidden" name="copied" value=""><div class="acts"><button class="btn go" data-make>Make link</button><button type="button" class="btn" data-hide="new-link" data-k="new-link-off">Cancel</button></div>
            """);
        return Markup.Of($"<div class=\"maker\" data-module=\"/admin/link.js\" data-links=\"{taken}\"><button type=\"button\" class=\"btn\" data-show=\"new-link\" data-gone data-k=\"new-link\">{Draw.Icon("plus")}New link</button><div id=\"new-link\" hidden>{Acts.Form(d, "post-link", [], form)}</div></div>");
    }
}
