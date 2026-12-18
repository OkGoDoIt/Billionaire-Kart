using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Rooms;
using BillionaireKart.Server.Settings;
using Microsoft.AspNetCore.Mvc.RazorPages;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Pages.Admin;

public sealed class IndexModel(KartDb db, RoomManager rooms, SettingsService settings) : PageModel
{
    public sealed record Here(Guid? PlayerId, string? Typed, string? Racer, bool Connected);
    public sealed record RoomRow(string Code, bool Public, string Phase, List<Here> Members);

    public int RoomCount { get; private set; }
    public int Online { get; private set; }
    public int RacesDay { get; private set; }
    public int RacesWeek { get; private set; }
    public List<RoomRow> Rooms { get; } = [];
    public List<Player> Newest { get; private set; } = [];
    public Dictionary<Guid, Player> Players { get; private set; } = [];
    public NameBook Book { get; private set; } = new();

    public long Valuation(Player p) => settings.Current.Valuation(p.Mu, p.Sigma);

    public async Task OnGetAsync()
    {
        Online = rooms.ConnectedCount;
        foreach (var room in rooms.Rooms.Values.OrderBy(r => r.Code))
        {
            await RoomManager.WithRoom(room, r =>
            {
                if (!r.Closed)
                    Rooms.Add(new RoomRow(r.Code, r.IsPublic, Fmt.Phase(r.Phase), [.. r.Members.Select(m =>
                        new Here(m.LocalTo == null ? m.Id : null, r.IsPublic ? null : m.Name, m.Racer, m.Connected))]));
                return Task.CompletedTask;
            });
        }
        RoomCount = Rooms.Count;
        var now = DateTimeOffset.UtcNow;
        var day = now.AddDays(-1);
        var week = now.AddDays(-7);
        RacesDay = await db.Races.CountAsync(r => r.EndedAt >= day && r.VoidedAt == null);
        RacesWeek = await db.Races.CountAsync(r => r.EndedAt >= week && r.VoidedAt == null);
        var here = Rooms.SelectMany(r => r.Members).Select(m => m.PlayerId).OfType<Guid>().ToList();
        Players = await db.Players.AsNoTracking().Where(p => here.Contains(p.Id)).ToDictionaryAsync(p => p.Id);
        Book = await NameBook.Load(db);
        Newest = await db.Players.AsNoTracking().Where(p => p.Races > 0 || db.AnalyticsVisits.Any(v => v.PlayerId == p.Id && !v.Automated)).OrderByDescending(p => p.CreatedAt).Take(15).ToListAsync();
    }
}
