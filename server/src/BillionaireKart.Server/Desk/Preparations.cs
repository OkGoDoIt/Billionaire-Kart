namespace BillionaireKart.Server.Desk;

/// <summary>What a screen needs besides the book, and has to ask the database for, before it is drawn: the steps of one crash, or the tests that were left out.
/// A place says so here for its own screens; the drawing itself then never waits.</summary>
public static class Preparations
{
    static readonly List<Func<Screen, Task>> All = [];
    public static void Add(Func<Screen, Task> ask) => All.Add(ask);
    public static async Task RunAsync(Screen d) { foreach (var ask in All) await ask(d); }
}

/// <summary>Pieces of a page that the browser asks for once they are scrolled to or opened: older visits of somebody, or every step of one visit. A place of the page
/// for one is <c>&lt;div class="more-rows" data-part="visits" data-rows="12"&gt;</c>, and the answer comes in its place (desk.js).</summary>
public static class Pieces
{
    static readonly Dictionary<string, Func<Screen, int, Markup>> All = [];
    /// <param name="draw">Gets the screen, prepared like the whole page, and data-rows.</param>
    public static void Add(string name, Func<Screen, int, Markup> draw) => All[name] = draw;
    public static async Task<Markup> OfAsync(string name, Screen d, int from)
    {
        if (!All.TryGetValue(name, out var draw)) return Markup.Empty;
        await Preparations.RunAsync(d); return draw(d, from);
    }
}
