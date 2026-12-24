namespace BillionaireKart.Server.Desk;
// Not built yet. The real one comes in a file of its own beside the others, and this file goes.
public static class ExplorePlace { public static readonly IReadOnlyList<DeskList> Lists = [new(Place.Explore, "people", "Explore", Kind.Free) { Middle = _ => Markup.Empty, Board = _ => Markup.Empty }]; }
public static class ExploreActs { public static void Add() { } }
/// <summary>Two lists, or two values, side by side.</summary>
public static class Compare
{
    /// <summary>The menu of pairs worth comparing for the open list, or nothing where there are none.</summary>
    public static Markup Pairs(Screen d) => Markup.Empty;
    public static Markup Middle(View v) => Markup.Empty;
}
