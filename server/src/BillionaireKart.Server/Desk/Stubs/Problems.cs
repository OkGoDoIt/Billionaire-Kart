namespace BillionaireKart.Server.Desk;
// Not built yet. The real one comes in a file of its own beside the others, and this file goes.
public static class ProblemsPlace { public static readonly IReadOnlyList<DeskList> Lists = [new(Place.Problems, "current", "Current", Kind.Problems)]; }
public static class ProblemActs { public static void Add() { } }
