namespace BillionaireKart.Server.Desk;
// Not built yet. The real one comes in a file of its own beside the others, and this file goes.
public static class TodayPlace { public static readonly IReadOnlyList<DeskList> Lists = [new(Place.Today, "all", "Today", Kind.Days) { Timeless = true, Sheet = PersonPage.Of, Board = _ => Markup.Empty }]; }
/// <summary>What somebody did, in words.</summary>
public static class Tale
{
    /// <summary>One day as one sentence: "Raced 3 times and won one, best 2nd on Davos Circuit." The visits are theirs on that day, in order.</summary>
    public static Markup Day(Screen d, Person p, IReadOnlyList<Visit> visits, DateOnly day) => Markup.Of($"{Say.Races(visits.Sum(v => v.Races.Count))}.");
    /// <summary>One visit as lines in order, besides its races: "Read the Davos guide", "Was in a room with An". Trouble (a crash, a freeze) is marked.</summary>
    public static IReadOnlyList<(Markup Text, bool Trouble)> Story(Screen d, Visit v) => [];
}
