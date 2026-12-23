using BillionaireKart.Server.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Pages.Admin;

/// <summary>One visit, event by event: what the game sent, in the order it happened.</summary>
public sealed class AnalyticsVisitModel(KartDb db) : PageModel
{
    public AnalyticsVisit Visit { get; private set; } = null!;
    public List<AnalyticsEvent> Events { get; private set; } = [];
    /// <summary>The same in words, as on the person's page.</summary>
    public List<Analytics.StoryLine> Lines { get; private set; } = [];
    public Player? Player { get; private set; }
    public Analytics.NameBook Book { get; private set; } = new();
    public int VisitsByVisitor { get; private set; }

    public async Task<IActionResult> OnGetAsync(Guid id)
    {
        var visit = await db.AnalyticsVisits.AsNoTracking().FirstOrDefaultAsync(v => v.Id == id);
        if (visit == null) return NotFound();
        Visit = visit;
        Events = await db.AnalyticsEvents.AsNoTracking().Where(e => e.VisitId == id).OrderBy(e => e.Seq).Take(2000).ToListAsync();
        Lines = Analytics.Story.Tell(Events, visit.StartedAt);
        if (visit.PlayerId is Guid pid) Player = await db.Players.AsNoTracking().FirstOrDefaultAsync(p => p.Id == pid);
        Book = await Analytics.NameBook.Load(db);
        VisitsByVisitor = await db.AnalyticsVisits.CountAsync(v => v.VisitorId == visit.VisitorId);
        return Page();
    }
}
