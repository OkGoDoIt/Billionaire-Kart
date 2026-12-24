namespace BillionaireKart.Server.Desk;
// Not built yet. The real one comes in a file of its own beside the others, and this file goes.
public static class GrowthPlace { public static readonly IReadOnlyList<DeskList> Lists = [new(Place.Growth, "links", "Links you posted", Kind.People) { Groups = true }]; }
public static class GrowthActs { public static void Add() { } }
