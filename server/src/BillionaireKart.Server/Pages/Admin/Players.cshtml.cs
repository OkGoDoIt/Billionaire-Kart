using BillionaireKart.Server.Data;
using BillionaireKart.Server.Rating;
using BillionaireKart.Server.Rooms;
using BillionaireKart.Server.Settings;
using BillionaireKart.Server.Web;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Pages.Admin;

public sealed class PlayersModel(KartDb db, SettingsService settings, RoomManager rooms, PlayerEraser eraser, ILogger<PlayersModel> log) : PageModel
{
    [BindProperty(SupportsGet = true)] public Guid? PlayerId { get; set; }
    [BindProperty(SupportsGet = true)] public int? Number { get; set; }
    public List<Player> Rows { get; private set; } = [];
    public HashSet<Guid> Profiles { get; private set; } = [];

    public long Valuation(Player p) => settings.Current.Valuation(p.Mu, p.Sigma);

    public Analytics.NameBook Book { get; private set; } = new();

    public async Task OnGetAsync()
    {
        Book = await Analytics.NameBook.Load(db);
        var q = db.Players.AsNoTracking();
        Rows = PlayerId is Guid id ? await q.Where(p => p.Id == id).ToListAsync() : Number is int n
            ? await q.Where(p => p.HandleNumber == n).OrderByDescending(p => p.LastSeenAt).ToListAsync()
            : await q.Where(p => p.Races > 0 || db.AnalyticsVisits.Any(v => v.PlayerId == p.Id && !v.Automated)).OrderByDescending(p => p.LastSeenAt)   // players the tests made can still be found by number
                .Take(25).ToListAsync();
        var ids = Rows.Select(p => p.Id).ToArray();
        Profiles = await db.AnalyticsVisits.Where(v => v.PlayerId != null && ids.Contains(v.PlayerId.Value))
            .Select(v => v.PlayerId!.Value).Distinct().ToHashSetAsync();
    }

    public async Task<IActionResult> OnPostResetAsync(Guid id)
    {
        if (await db.Players.FindAsync(id) is not { } p) return NotFound();
        p.Mu = OpenSkill.Mu;
        p.Sigma = OpenSkill.Sigma;
        await db.SaveChangesAsync();
        log.LogInformation("Admin reset the rating of player {PlayerId}", id);
        TempData["Notice"] = $"Reset the rating of {Fmt.Handle(p.HandleTitle, p.HandleNumber)}.";
        return Back();
    }

    public async Task<IActionResult> OnPostBanAsync(Guid id)
    {
        if (await db.Players.FindAsync(id) is not { } p) return NotFound();
        p.BannedAt ??= DateTimeOffset.UtcNow;
        await db.SaveChangesAsync();
        rooms.Kick(id);
        log.LogInformation("Admin banned player {PlayerId}", id);
        TempData["Notice"] = $"Banned {Fmt.Handle(p.HandleTitle, p.HandleNumber)}.";
        return Back();
    }

    public async Task<IActionResult> OnPostUnbanAsync(Guid id)
    {
        if (await db.Players.FindAsync(id) is not { } p) return NotFound();
        p.BannedAt = null;
        await db.SaveChangesAsync();
        log.LogInformation("Admin unbanned player {PlayerId}", id);
        TempData["Notice"] = $"Unbanned {Fmt.Handle(p.HandleTitle, p.HandleNumber)}.";
        return Back();
    }

    /// <summary>For someone who asks to have their data deleted and no longer has the device it was made on.</summary>
    public async Task<IActionResult> OnPostDeleteAsync(Guid id)
    {
        if (await db.Players.AsNoTracking().FirstOrDefaultAsync(p => p.Id == id) is not { } p) return NotFound();
        await eraser.EraseAsync(id, null);
        TempData["Notice"] = $"Deleted {Fmt.Handle(p.HandleTitle, p.HandleNumber)} and everything that was theirs.";
        return Redirect("/admin/players");
    }

    IActionResult Back() => Redirect(PlayerId is Guid id ? $"/admin/players?playerId={id}" : Number is int n ? $"/admin/players?number={n}" : "/admin/players");
}
