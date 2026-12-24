using BillionaireKart.Server.Analytics;

namespace BillionaireKart.Server.Desk;

/// <summary>The pictures of results that people shared. Each is public at an address of its own (Web/Shares.cs).</summary>
public static class SharedPage
{
    static List<SharedPicture> All(View v) => [.. v.Book.Shares.Where(s => v.Span.Has(DeskClock.Day(s.At)) && (v.You || s.By is not { You: true }) && v.Says(s.Title, Draw.Name(s.By), About(s)))];
    /// <summary>The owner looking at one is nobody who opened it.</summary>
    static List<Person> Of(View v, IEnumerable<Person> people) => [.. people.Where(p => v.You || !p.You)];
    static string About(SharedPicture s) => s.Track != null ? Names.Track(s.Track) : s.Cup != null ? Names.Cup(s.Cup) : "";
    static string Picture(SharedPicture s) => $"/s/{s.Id}.jpg";

    static Markup Row(View v, SharedPicture s)
    {
        int opened = Of(v, s.Opened).Count, brought = Of(v, s.Brought).Count;
        return Markup.Of($"<img class=\"pic\" src=\"{Picture(s)}\" alt=\"\" loading=\"lazy\" decoding=\"async\"><span><span class=\"nm\">{s.Title}</span><br><span class=\"sb\">{Draw.Name(s.By)} · {(opened == 0 ? "not opened" : $"opened by {Say.Num(opened)}")}{(brought > 0 ? $", brought {Say.Num(brought)}" : "")}</span></span><span class=\"tm\">{Say.Brief(s.At)}</span>");
    }
    static Gathered Gather(View v)
    {
        var all = All(v); int n = all.Count; if (n == 0) return new(Markup.Empty, [], 0);
        int by = all.Select(s => s.By).Distinct().Count(), opened = all.SelectMany(s => Of(v, s.Opened)).Distinct().Count(), brought = all.SelectMany(s => Of(v, s.Brought)).Distinct().Count(); var one = n == 1 ? "it" : "them";
        return new(Markup.Of($"<b>{Say.Many(n, "result")} shared by {Say.People(by)}{v.When}.</b> {(opened == 0 ? "Nobody has opened " + one + " yet." : $"{Say.Cap(Say.Word(opened))} {(opened == 1 ? "person" : "people")} opened {one}, and {(opened == 1 ? brought == 1 ? "was new" : "had been here before" : $"{(brought == 0 ? "none" : brought == opened ? opened == 2 ? "both" : "all" : Say.Num(brought))} {(brought == 1 ? "was" : "were")} new")}.")}"),
            [.. all.Select(s => new Item(s.Id, Say.ListHead(DeskClock.Day(s.At)), () => Row(v, s), "wide-face") { Of = s })], n);
    }
    public static readonly DeskList List = new(Place.Growth, "shared", "Shared results", Kind.Shares) { Hint = "Person, track, or cup", Empty = "Nobody has shared a result yet.", NoneLike = "No shared result like that.", Gather = Gather, Sheet = Of };

    static Page? Of(View v, string id)
    {
        var d = v.Screen; if (v.Book.Shares.FirstOrDefault(s => s.Id == id) is not { } s) return null;
        var url = $"{BookLoader.Site}/s/{s.Id}"; var opened = Of(v, s.Opened); var brought = Of(v, s.Brought);
        var delete = Acts.Button(d, "delete-share", "Delete", new() { ["id"] = s.Id }, "btn bad", new Sure("Delete this shared result?", "Its link will open the front page instead, also where it was already sent. This cannot be undone.", "Delete"));
        var who = opened.Count == 0 ? Markup.Of($"<p class=\"big\"><b>By nobody yet</b></p>") : Markup.Of($"<p class=\"big\"><b>By {Say.People(opened.Count)}</b>{(opened.Count == 1 ? brought.Count == 1 ? ", who was new" : ", who had been here before" : $", {(brought.Count == 0 ? "none" : brought.Count == opened.Count ? "all" : Say.Num(brought.Count))} of them new")}</p><div class=\"fkl\">{opened.OrderByDescending(brought.Contains).Take(24).Select(p => Draw.PersonRow(d, p, Markup.Of($"{(opened.Count > 1 && brought.Contains(p) ? "new" : "")}"), Markup.Of($"{GrowthParts.Amount(p)}")))}</div>{(opened.Count > 24 ? Markup.Of($"<p class=\"m s\">And {Say.Num(opened.Count - 24)} more</p>") : null)}");
        return new(s.Title, GrowthParts.Head($"Shared {Say.Said(s.At)}", s.Title, delete)
            + Markup.Of($"<a class=\"shot-a\" href=\"{Picture(s)}\" target=\"_blank\" rel=\"noopener\" title=\"Open the picture\"><img class=\"shot\" src=\"{Picture(s)}\" width=\"1200\" height=\"630\" alt=\"The picture of the shared result: {s.Title}\"></a>")
            + GrowthParts.Body(GrowthParts.Section("Shared by", s.By is { } by ? Markup.Of($"<div class=\"fkl\">{Draw.PersonRow(d, by, null, Markup.Of($"{GrowthParts.Amount(by)}"))}</div>") : Markup.Of($"<p class=\"big\">Somebody removed</p>")),
                GrowthParts.Section("Opened", who), s.Sent.Count > 0 ? GrowthParts.Section("Sent in", Markup.Of($"<p class=\"big\">{Say.List(s.Sent)}</p>")) : Markup.Empty,
                s.Track != null ? GrowthParts.Section("Track", Markup.Of($"<p class=\"big\"><a class=\"lk\" href=\"{d.ToTrack(s.Track)}\">{Names.Track(s.Track)}</a>{(s.Rank is int r ? $", finished {Say.Ordinal(r)}" : "")}</p>")) : s.Cup != null ? GrowthParts.Section("Cup", Markup.Of($"<p class=\"big\">{Names.Cup(s.Cup)}{(s.Rank is int c ? $", finished {Say.Ordinal(c)}" : "")}</p>")) : Markup.Empty,
                GrowthParts.Address(url)));
    }
}
