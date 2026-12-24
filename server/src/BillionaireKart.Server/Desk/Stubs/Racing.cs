namespace BillionaireKart.Server.Desk;
// Not built yet. The real one comes in a file of its own beside the others, and this file goes.
public static class RacingPlace { public static readonly IReadOnlyList<DeskList> Lists = [new(Place.Racing, "all", "All races", Kind.Races)]; }
public static class RacingActs { public static void Add() { } }
