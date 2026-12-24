namespace BillionaireKart.Server.Desk;
// Not built yet. The real one comes in a file of its own beside the others, and this file goes.
public static class NotPlayers { public static readonly DeskList List = new(Place.People, "not", "Not players", Kind.Free) { Timeless = true, Board = _ => Markup.Empty }; }
public static class PersonPage { /// <summary>The page of a person: the id is theirs, or one of their browsers or online names, and on Today it ends in "@2026-12-22" for one day.</summary>
    public static Page? Of(View v, string id) => v.Book.Find(id.Split('@')[0]) is { } p ? new(Draw.Name(p), Markup.Of($"<h1>{Draw.Name(p)}</h1>")) : null; }
public static class PeopleActs { public static void Add() { } }
