namespace BillionaireKart.Server.Desk;

/// <summary>Every ready-made list, by place. The first one of a place is what the place opens with, unless <see cref="Ask.First"/> says otherwise.</summary>
public static class Lists
{
    static readonly Dictionary<Place, IReadOnlyList<DeskList>> ByPlace = new()
    {
        [Place.Today] = TodayPlace.Lists, [Place.Explore] = ExplorePlace.Lists, [Place.People] = PeoplePlace.Lists, [Place.Racing] = RacingPlace.Lists,
        [Place.Growth] = GrowthPlace.Lists, [Place.Problems] = ProblemsPlace.Lists, [Place.Todo] = TodoPlace.Lists, [Place.Settings] = SettingsPlace.Lists,
    };
    public static IReadOnlyList<DeskList> In(Place place) => ByPlace[place];
    public static DeskList Of(Place place, string? key) { var all = ByPlace[place]; var k = key ?? Ask.First(place); return all.FirstOrDefault(l => l.Key == k) ?? all[0]; }
}
