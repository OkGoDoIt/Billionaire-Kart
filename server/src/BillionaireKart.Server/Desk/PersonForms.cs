using BillionaireKart.Server.Analytics;

namespace BillionaireKart.Server.Desk;

/// <summary>What can be done with a person: the name, where they live, the menu, and whether two are one. The doing is in PeopleActs.cs.</summary>
public static partial class PersonPage
{
    static Dictionary<string, string> With(Person p) => new() { ["id"] = p.Key };

    static Markup Naming(Screen d, Person p) => p.You ? Markup.Empty : Markup.Of($"<div id=\"naming\" hidden>{Acts.Form(d, "name", With(p), Markup.Of($"<label class=\"vh\" for=\"nm\">Your name for them</label><input class=\"name-in\" id=\"nm\" name=\"name\" value=\"{(p.Star ? p.Name : p.Typed.FirstOrDefault() ?? "")}\" placeholder=\"Your name for them\" autocomplete=\"off\" maxlength=\"{NameBook.MaxLength}\"><div class=\"acts\"><button class=\"btn go\">Save</button><button type=\"button\" class=\"btn\" data-hide=\"naming\">Cancel</button>{(p.Star ? Markup.Raw("<button class=\"btn plain\" name=\"clear\" value=\"yes\">Remove the name</button>") : null)}</div>"))}</div>");

    /// <summary>Where they live: one of the places they have been, or any other.</summary>
    static Markup Living(Screen d, Person p)
    {
        static string Key(string? city, string? cc) => $"{city}|{cc}"; var home = p.Home;
        var been = p.Visits.Where(v => v.City != null && v.Country != null).GroupBy(v => (v.City, v.Country)).OrderByDescending(g => g.Select(v => v.Day).Distinct().Count()).Select(g => g.Key).Take(40).ToList();
        bool own = home is { } h && !been.Contains((h.City, h.Country));
        var form = Markup.Of($"""
            <h2>{(p.You ? "Where you live" : "Where they live")}</h2><div class="live"><label><span class="vh">Place</span><select class="field" name="place">{been.Select(x => Markup.Of($"<option value=\"{Key(x.City, x.Country)}\"{(home is { } was && was == x ? Markup.Raw(" selected") : null)}>{x.City}, {Countries.Name(x.Country!)}</option>"))}<option value="other"{(own || been.Count == 0 ? Markup.Raw(" selected") : null)}>Another place</option></select></label>
            <label class="oth"><span class="m s">Country</span><select class="field" name="country"><option value="">Choose a country</option>{Countries.All.Select(c => Markup.Of($"<option value=\"{c.Code}\"{(own && home?.Country == c.Code ? Markup.Raw(" selected") : null)}>{c.Name}</option>"))}</select></label><label class="oth"><span class="m s">City, if you know it</span><input class="field" name="city" maxlength="80" autocomplete="off" value="{(own ? home?.City : "")}"></label></div>
            <div class="acts"><button class="btn go">Save</button><button type="button" class="btn" data-hide="living">Cancel</button>{(home != null ? Markup.Raw("<button class=\"btn plain\" name=\"clear\" value=\"yes\">Remove</button>") : null)}</div>
            """);
        return Markup.Of($"<div id=\"living\" class=\"panel\" hidden>{Acts.Form(d, "home", With(p), form)}</div>");
    }

    static Markup Menu(Screen d, Person p)
    {
        Markup Item(string attrs, string text) => Markup.Of($"<button type=\"button\" role=\"menuitem\" {Markup.Raw(attrs)}>{text}</button>");
        Markup Do(string act, string text, string cls = "", Sure? sure = null) => Acts.Form(d, act, With(p), Markup.Of($"<button role=\"menuitem\" class=\"{cls}\">{text}</button>"), sure);
        var living = Item("data-show=\"living\"", p.Home == null ? "Lives in…" : "Change where they live…".Replace("they", p.You ? "you" : "they")); if (p.You) return Markup.Of($"{(p.Home == null ? Item("data-show=\"living\"", "Where you live…") : living)}{Item($"data-want=\"same:{p.Key}\"", "Another of your devices…")}{(p.Banned ? Do("unban", "Lift the ban") : null)}");
        var name = Draw.Name(p); bool all = p.Online.Count > 0 && p.Online.All(o => o.Banned); var names = Say.List(p.Online.Take(6).Select(o => o.Name).Concat(p.Online.Count > 6 ? [$"{Say.Num(p.Online.Count - 6)} more"] : []));
        return Markup.Of($"""
            {Item("data-show=\"naming\"", p.Star ? "Rename" : "Name")}{living}{Item($"data-want=\"same:{p.Key}\"", "Same person as…")}{Do("me", "This is me")}{Do("leaveout", "Not a player")}<hr>
            {(p.Online.Count > 0 && !all ? Do("ban", "Ban…", "bad", new($"Ban {name}?", $"They can no longer race online, under {(p.Online.Count == 1 ? "the name" : "the names")} {names}.", "Ban")) : null)}{(p.Banned ? Do("unban", "Lift the ban") : null)}
            {(p.Online.Count > 0 ? Do("reset", "Reset valuation…", "bad", new("Reset their valuation?", $"{names} {(p.Online.Count == 1 ? "goes" : "go")} back to {Say.Money(d.Settings.Valuation(Rating.OpenSkill.Mu, Rating.OpenSkill.Sigma))}. The old valuation is lost.", "Reset valuation")) : null)}
            {Do("remove", "Delete everything…", "bad", new($"Delete everything about {name}?", $"This deletes {What(p)}. It cannot be brought back.", "Delete everything"))}
            """);
    }
    /// <summary>"3 devices, 2 online names, and 41 visits".</summary>
    public static string What(Person p) => Say.List(new[] { (p.Devices.Count, "device"), (p.Online.Count, "online name"), (p.Visits.Count, "visit"), (p.Raced, "race") }.Where(x => x.Item1 > 0).Select(x => Say.Many(x.Item1, x.Item2)));

    /// <summary>Others who may be them, one row each, with what speaks for it.</summary>
    static Markup OnePerson(Screen d, Person p, IReadOnlyList<Twin> twins) => twins.Count == 0 ? Markup.Empty : Sec("One person?", Markup.Of($"<div class=\"fkl\">{twins.Select(t =>
    {
        var o = t.Other(p); var with = new Dictionary<string, string> { ["a"] = p.Key, ["b"] = o.Key };
        return Markup.Of($"<div class=\"fk two\">{Draw.Face(o, 26, flag: false)}<span><a class=\"nm\" href=\"{d.To(o)}\">{Draw.Name(o)}</a>{Draw.Star(o)}</span><p class=\"m s\">{t.Why}</p><div class=\"acts\">{Acts.Button(d, "same", p.You ? "Yes, also me" : "Same person", with, sure: PeopleActs.SureSame(d.Book, p, o), key: o.Key)}{Acts.Button(d, "apart", p.You ? "Somebody else" : "Two people", with, key: o.Key)}</div></div>");
    })}</div>"));

    /// <summary>What counts as the owner, and the link that makes a browser theirs, for agents that test in one.</summary>
    static Markup Yours(Screen d, Person p)
    {
        var link = BookLoader.Site + d.Get<You>().Path; var kinds = p.Devices.GroupBy(x => $"{x.Label} {InApp(x.App)}").OrderByDescending(g => g.Count()).Select(g => g.Count() > 1 ? $"{g.Key} ({Say.Num(g.Count())})" : g.Key).ToList();
        return Sec("Yours", Markup.Of($"<p class=\"big\"><b>{Say.Many(p.Devices.Count, "browser or app", "browsers and apps")} {(p.Devices.Count == 1 ? "is" : "are")} you</b>: {Say.List(kinds.Count > 7 ? kinds.Take(6).Append($"{Say.Num(kinds.Count - 6)} other kinds") : kinds)}.</p><p class=\"acts tight\"><button type=\"button\" class=\"btn\" data-want=\"same:{p.Key}\" data-k=\"another\">Another of your devices…</button></p>")) + Sec("For agents", Markup.Of($"<p class=\"big\">A browser that opens this link counts as you from then on, and goes to the game.</p><p class=\"cp\"><code>{link}</code><button type=\"button\" class=\"btn\" data-copy=\"{link}\" data-k=\"copy-you\">Copy</button></p>"));
    }
}
