using BillionaireKart.Server.Problems;
using Microsoft.AspNetCore.Mvc.RazorPages;

namespace BillionaireKart.Server.Pages.Admin;

/// <summary>Is anything broken, how bad is it and for whom, and what is it (docs/problems.md).</summary>
public sealed class ProblemsModel(ProblemBook book) : PageModel
{
    public static readonly (int Days, string Label)[] Ranges = [(1, "24 hours"), (7, "7 days"), (30, "30 days"), (90, "90 days")];
    public ProblemOverview Seen { get; private set; } = null!;
    public int Days { get; private set; }
    public bool All { get; private set; }
    public bool Tests { get; private set; }

    public async Task OnGetAsync(int days = 7, bool all = false, bool tests = false)
    {
        (Days, All, Tests) = (Ranges.Any(r => r.Days == days) ? days : 7, all, tests);
        Seen = await book.OverviewAsync(new(Days, Tests), All, HttpContext.RequestAborted);
    }
    /// <summary>What the list is looking at, as an address has it. A problem's page keeps it, and leads back to the same list.</summary>
    public static string View(int days, bool all, bool tests) => $"days={days}{(all ? "&all=true" : "")}{(tests ? "&tests=true" : "")}";
    public string Link(int? days = null, bool? all = null, bool? tests = null) => "/admin/problems?" + View(days ?? Days, all ?? All, tests ?? Tests);
    public string Open(long id) => $"/admin/problem?id={id}&{View(Days, All, Tests)}";

    /// <summary>A kind in one or two words, for its tag.</summary>
    public static string Word(ProblemKind k) => k switch
    {
        ProblemKind.Crash => "Crash", ProblemKind.Vanished => "Gone", ProblemKind.Start => "No start", ProblemKind.Late => "Slow race", ProblemKind.Error => "Error", ProblemKind.Picture => "Picture lost",
        ProblemKind.Shader => "Shader", ProblemKind.File => "File", ProblemKind.Freeze => "Freeze", ProblemKind.Online => "Connection", ProblemKind.Refused => "Refused", ProblemKind.App => "App", ProblemKind.Tv => "TV",
        _ => throw new ArgumentOutOfRangeException(nameof(k)),
    };
}
