namespace BillionaireKart.Server.Desk;

/// <summary>What a screen needs besides the book, and has to ask the database for, before it is drawn: the steps of one crash, or the tests that were left out.
/// A place says so here for its own screens; the drawing itself then never waits.</summary>
public static class Preparations
{
    static readonly List<Func<Screen, Task>> All = [];
    public static void Add(Func<Screen, Task> ask) => All.Add(ask);
    public static async Task RunAsync(Screen d) { foreach (var ask in All) await ask(d); }
}
