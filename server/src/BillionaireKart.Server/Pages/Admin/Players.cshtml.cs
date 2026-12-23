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
    /// <summary>For each row, how many online names the person behind it has, and what "Delete data" would take.</summary>
    public Dictionary<Guid, (int Names, PlayerEraser.Everything? All)> Whole { get; } = [];

    public long Valuation(Player p) => settings.Current.Valuation(p.Mu, p.Sigma);
    public long FreshValuation => settings.Current.Valuation(OpenSkill.Mu, OpenSkill.Sigma);

    public Analytics.NameBook Book { get; private set; } = new();

    public async Task OnGetAsync()
    {
        await Analytics.SamePerson.RefreshAsync(db);
        Book = await Analytics.NameBook.Load(db);
        var q = db.Players.AsNoTracking();
        // one player is shown with every other the same person plays as: a ban or a deletion is of them all
        var chosen = PlayerId is Guid id ? (await Analytics.Whole.OfAsync(db, null, id))?.Players ?? [] : null;
        Rows = chosen != null ? await q.Where(p => chosen.Contains(p.Id)).OrderByDescending(p => p.Id == PlayerId).ThenByDescending(p => p.LastSeenAt).ToListAsync() : Number is int n
            ? await q.Where(p => p.HandleNumber == n).OrderByDescending(p => p.LastSeenAt).ToListAsync()
            : await q.Where(p => p.Races > 0 || db.AnalyticsVisits.Any(v => v.PlayerId == p.Id && !v.Automated)).OrderByDescending(p => p.LastSeenAt)   // players the tests made can still be found by number
                .Take(25).ToListAsync();
        var ids = Rows.Select(p => p.Id).ToArray();
        Profiles = await db.AnalyticsVisits.Where(v => v.PlayerId != null && ids.Contains(v.PlayerId.Value))
            .Select(v => v.PlayerId!.Value).Distinct().ToHashSetAsync();
        foreach (var p in ids) if (await Analytics.Whole.OfAsync(db, null, p) is { } whole) Whole[p] = (whole.Players.Length, await eraser.CountAsync(whole));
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

    /// <summary>A ban is the person's: every online player of theirs, on whichever device. One they make later follows (SamePerson.cs).</summary>
    public async Task<IActionResult> OnPostBanAsync(Guid id) => await SetBan(id, DateTimeOffset.UtcNow);
    public async Task<IActionResult> OnPostUnbanAsync(Guid id) => await SetBan(id, null);

    async Task<IActionResult> SetBan(Guid id, DateTimeOffset? at)
    {
        await Analytics.SamePerson.RefreshAsync(db);
        if (await Analytics.Whole.OfAsync(db, null, id) is not { } whole) return NotFound();
        var all = await db.Players.Where(p => whole.Players.Contains(p.Id)).OrderByDescending(p => p.Id == id).ThenByDescending(p => p.LastSeenAt).ToListAsync();
        foreach (var p in all)
        {
            p.BannedAt = at == null ? null : p.BannedAt ?? at;
            log.LogInformation("Admin {What} player {PlayerId}", at == null ? "unbanned" : "banned", p.Id);
        }
        await db.SaveChangesAsync();
        if (at != null) foreach (var p in all) rooms.Kick(p.Id);
        TempData["Notice"] = $"{(at == null ? "Unbanned" : "Banned")} {Who.List(all.Select(p => Fmt.Handle(p.HandleTitle, p.HandleNumber)))}.";
        return Back();
    }

    /// <summary>For someone who asks to have their data deleted and no longer has the device it was made on. The whole person goes, not only this player.</summary>
    public async Task<IActionResult> OnPostDeleteAsync(Guid id)
    {
        if (await db.Players.AsNoTracking().FirstOrDefaultAsync(p => p.Id == id) is not { } p) return NotFound();
        var name = (await Analytics.NameBook.Load(db)).Of(p).Text;
        if (await eraser.ErasePersonAsync(null, id) is not { } gone) return NotFound();
        TempData["Notice"] = $"Deleted {name}: {gone}.";
        return Redirect("/admin/players");
    }

    IActionResult Back() => Redirect(PlayerId is Guid id ? $"/admin/players?playerId={id}" : Number is int n ? $"/admin/players?number={n}" : "/admin/players");
}
