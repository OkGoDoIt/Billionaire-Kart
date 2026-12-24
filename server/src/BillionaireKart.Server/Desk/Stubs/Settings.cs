namespace BillionaireKart.Server.Desk;
// Not built yet. The real one comes in a file of its own beside the others, and this file goes.
public static class TodoPlace { public static readonly IReadOnlyList<DeskList> Lists = [new(Place.Todo, "all", "To do", Kind.Todo) { Timeless = true }]; }
public static class SettingsPlace { public static readonly IReadOnlyList<DeskList> Lists = [new(Place.Settings, "all", "Settings", Kind.Settings) { Timeless = true }]; }
public static class SettingsActs { public static void Add() { } }
/// <summary>What the search finds, over everything.</summary>
public static class Finder
{
    /// <param name="q">What is typed.</param>
    /// <param name="dim">"recent:/admin/people/all/x /admin/racing/tracks/davos" with nothing typed: what was opened last. "same:PERSON": somebody is wanted for "Same person as…".</param>
    public static Markup Of(Screen d, string q, string? dim) => Markup.Empty;
}
