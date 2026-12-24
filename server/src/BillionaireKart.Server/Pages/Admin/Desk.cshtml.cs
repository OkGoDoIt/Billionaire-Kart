using System.Text;
using BillionaireKart.Server.Desk;
using BillionaireKart.Server.Settings;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;

namespace BillionaireKart.Server.Pages.Admin;

/// <summary>The admin: every screen of it, drawn from its address (Desk/Shell.cs). With "part" in the address it answers with a piece: the values of a filter, more rows of a list, or what a search found.</summary>
public sealed class DeskModel(DeskBooks books, You you, SettingsService settings, IAntiforgery guard) : PageModel
{
    public Ask Ask { get; private set; } = new();
    public Room Room { get; private set; }
    public string Heading { get; private set; } = "";
    public string ListKey { get; private set; } = "";
    public string Part { get; private set; } = "mid";
    /// <summary>The same as long as a part would be drawn from the same things: desk.js leaves it alone then.</summary>
    public string MidKey { get; private set; } = "";
    public string SheetKey { get; private set; } = "";
    public long Revision { get; private set; }
    public Markup Side { get; private set; } = Markup.Empty;
    public Markup Mid { get; private set; } = Markup.Empty;
    public Markup Sheet { get; private set; } = Markup.Empty;
    public Markup Bar { get; private set; } = Markup.Empty;

    public async Task<IActionResult> OnGetAsync(string? place, string? list, string? id, string? part, string? dim, int rows, string? find)
    {
        Response.Headers.CacheControl = "no-cache, no-store";
        await you.NoteAsync(HttpContext);
        var book = await books.GetAsync(HttpContext.RequestAborted); Ask = Ask.Read(Request, place, list, id); Room = Room.Read(Request);
        var token = guard.GetAndStoreTokens(HttpContext);
        var tabs = (Request.Cookies["bk_tabs"] ?? "").Split('/', StringSplitOptions.RemoveEmptyEntries).Select(t => t.Split(':')).Where(t => t.Length == 2).GroupBy(t => t[0]).ToDictionary(g => g.Key, g => g.Last()[1]);
        var desk = new Screen(book, Ask, Room, settings.Current, HttpContext.RequestServices) { Token = (token.FormFieldName, token.RequestToken ?? ""), Tabs = tabs, Rows = rows is > 0 and < 5000 ? rows : 0 };
        if (part is null or "rows") await Preparations.RunAsync(desk); else if (part == "find") await ExploreActs.KeptAsync(desk);
        if (part == "csv") return ExploreTable.File(desk) is { } file ? File(file.Bytes, "text/csv; charset=utf-8", file.Name) : NotFound();
        if (part != null) return Content((part switch { "values" => Shell.Values(desk, dim ?? ""), "rows" => Shell.Rows(desk, Math.Max(0, rows)), "find" => Finder.Of(desk, find ?? "", dim), _ => await Pieces.OfAsync(part, desk, Math.Max(0, rows)) }).ToString(), "text/html", Encoding.UTF8);

        if (Ask.Id is { } gone && desk.List.Instead?.Invoke(desk.View, gone) is { } next) return LocalRedirect(next.ToString());
        if (!Request.Headers.ContainsKey("Desk-Quiet")) desk.Said = Acts.Read(HttpContext);   // a page that only brings itself up to date leaves the word to the one that pressed
        ListKey = desk.List.Key; Revision = book.Revision; Part = Shell.Part(desk); Side = Shell.Side(desk); Mid = Shell.Mid(desk, desk.Rows); (Heading, Sheet) = Shell.Sheet(desk);
        MidKey = (Ask with { ListKey = ListKey, Id = null, M = null, As = Ask.Place == Place.Today ? null : Ask.As }).ToString(); SheetKey = $"{Ask.Place}/{ListKey}/{Shell.Picked(desk)}";
        // the library stays where it is while its pictures are opened, and a picture while something in it is pressed
        if (Ask.Place == Place.Explore) (MidKey, SheetKey) = ("explore", $"explore/{ListKey}/{(ExplorePlace.Asked(Ask).Own == null ? $"{Ask.M}/{Ask.By}/{Ask.And}" : "")}");
        Bar = Acts.Bar(desk, desk.Said);
        return Page();
    }
}
