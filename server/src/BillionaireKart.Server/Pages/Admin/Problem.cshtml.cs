using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Problems;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Pages.Admin;

/// <summary>One problem: whom it hits, what the player was doing, where in the code it is, and whether it is fixed.</summary>
public sealed class ProblemModel(ProblemBook book, KartDb db, ILogger<ProblemModel> log) : PageModel
{
    public ProblemRow Row { get; private set; } = null!;
    public List<ReportRow> Reports { get; private set; } = [];
    public ReportRow? Shown { get; private set; }
    public List<SiteRelease> Releases { get; private set; } = [];
    public NameBook Names { get; private set; } = new();
    public Dictionary<Guid, Player> Players { get; private set; } = [];
    public bool Tests { get; private set; }
    /// <summary>What the list this was opened from was looking at.</summary>
    [BindProperty(SupportsGet = true)] public int Days { get; set; } = 7;
    [BindProperty(SupportsGet = true)] public bool All { get; set; }
    public string View => ProblemsModel.View(Days, All, Tests);

    public async Task<IActionResult> OnGetAsync(long id, long? report = null, bool tests = false)
    {
        Tests = tests;
        if (await book.OneAsync(id, new(3650, tests), ct: HttpContext.RequestAborted) is not { } found) return NotFound();
        (Row, Reports) = (found.Problem, found.Reports);
        Shown = Reports.FirstOrDefault(r => r.Id == report) ?? Reports.FirstOrDefault();
        Releases = await book.ReleasesAsync();
        Names = await NameBook.Load(db);
        var ids = Reports.Select(r => r.PlayerId).OfType<Guid>().Distinct().ToList();
        Players = await db.Players.AsNoTracking().Where(p => ids.Contains(p.Id)).ToDictionaryAsync(p => p.Id);
        return Page();
    }

    public async Task<IActionResult> OnPostAsync(long id, ProblemStatus status, string? fixedIn, bool tests = false)
    {
        if (!ModelState.IsValid || !Enum.IsDefined(status)) return BadRequest();
        await book.MarkAsync(id, status, fixedIn, HttpContext.RequestAborted);
        log.LogInformation("Admin marked problem {Id} as {Status}", id, status);
        TempData["Notice"] = status switch
        {
            ProblemStatus.Fixed => "Marked as fixed. It comes back by itself when a later version has it.", ProblemStatus.Ignored => "Put aside.", ProblemStatus.Open => "Open again.", _ => throw new ArgumentOutOfRangeException(nameof(status)),
        };
        return Redirect("/admin/problems?" + ProblemsModel.View(Days, All, tests));
    }

    public string Who(ReportRow r) => Names.Of(r.PlayerId is Guid p ? Players.GetValueOrDefault(p) : null, r.Person, r.City, r.Country).Text;
    /// <summary>A line of the code as it was in that version, on GitHub.</summary>
    public static string? Source(string line, string? build) =>
        build is { Length: >= 7 and <= 64 } && build.All(char.IsAsciiHexDigitLower) && !line.Contains("..", StringComparison.Ordinal) && !line.Contains("(column ", StringComparison.Ordinal) && System.Text.RegularExpressions.Regex.Match(line, @"^([\w./-]+\.(?:js|html)):(\d+)") is { Success: true } m
            ? $"https://github.com/OkGoDoIt/Billionaire-Kart/blob/{build}/{m.Groups[1].Value}#L{m.Groups[2].Value}" : null;
}
