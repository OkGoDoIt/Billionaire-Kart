using System.Globalization;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Problems;
using Microsoft.EntityFrameworkCore;

namespace BillionaireKart.Server.Desk;

/// <summary>A problem is fixed, put aside, or open again. Each can be taken back, to exactly what it was before.</summary>
public static class ProblemActs
{
    public static void Add()
    {
        Preparations.Add(TodoPlace.Prepare); Preparations.Add(ProblemPage.Prepare);
        Acts.Add("fixed", a => Mark(a, ProblemStatus.Fixed)); Acts.Add("aside", a => Mark(a, ProblemStatus.Ignored)); Acts.Add("reopen", a => Mark(a, ProblemStatus.Open)); Acts.Add("problem-back", Back);
    }

    static async Task<Problem?> Of(Act a) => long.TryParse(a["id"]?.TrimStart('p'), NumberStyles.None, CultureInfo.InvariantCulture, out long id) ? await a.Db.Problems.AsNoTracking().FirstOrDefaultAsync(p => p.Id == id) : null;
    static async Task<Done> Mark(Act a, ProblemStatus to)
    {
        if (await Of(a) is not { } p) return Done.No("That problem is not here any more."); var title = BookLoader.TroubleOf(p).Title;
        if (p.Status == to && a["in"] == null) return Done.No($"{(to == ProblemStatus.Open ? "It is open already" : to == ProblemStatus.Fixed ? "It is marked fixed already" : "It is put aside already")}: {title}");
        Release? release = null; var say = to == ProblemStatus.Ignored ? "Put aside" : "Open again";
        if (to == ProblemStatus.Fixed) { release = In(a, p.Id); say = release == null ? "Marked fixed in the next release" : $"Marked fixed in the release of {release.Name}"; }
        await a.Get<ProblemBook>().MarkAsync(p.Id, to, release?.Sha);
        static string When(DateTimeOffset? t) => t?.ToString("O", CultureInfo.InvariantCulture) ?? "";
        return new($"{say}: {title}", new("problem-back", new() { ["id"] = p.Id.ToString(CultureInfo.InvariantCulture), ["status"] = p.Status.ToString(), ["from"] = When(p.FixedFrom), ["at"] = When(p.FixedAt), ["again"] = When(p.ReopenedAt) })) { Touched = Touched.Problems };
    }
    /// <summary>The release that was chosen; or, without a choice, the live one where nobody has had the problem on that yet, and else the next: a fix cannot be in a release that still has the problem.</summary>
    static Release? In(Act a, long id)
    {
        if (a["in"] is { } key) return a.Book.Releases.Find(r => r.Key == key);
        return a.Book.Live is { } live && a.Book.Problems.Find(p => p.Id == id) is { } p && !p.Reports.Exists(r => (r.Release ?? ProblemsPlace.LiveAt(a.Book, r.At)) is { } on && on.At >= live.At) ? live : null;
    }

    static async Task<Done> Back(Act a)
    {
        if (await Of(a) is not { } p || !Enum.TryParse<ProblemStatus>(a["status"], out var status) || !Enum.IsDefined(status)) return Done.No("That problem is not here any more.");
        DateTimeOffset? When(string key) => DateTimeOffset.TryParse(a[key], CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var t) ? t : null; DateTimeOffset? from = When("from"), at = When("at"), again = When("again");
        await a.Db.Problems.Where(x => x.Id == p.Id).ExecuteUpdateAsync(u => u.SetProperty(x => x.Status, status).SetProperty(x => x.FixedFrom, from).SetProperty(x => x.FixedAt, at).SetProperty(x => x.ReopenedAt, again));
        return new($"{(status switch { ProblemStatus.Open => "Open again", ProblemStatus.Fixed => "Fixed again", ProblemStatus.Ignored => "Put aside again", _ => throw new InvalidOperationException() })}: {BookLoader.TroubleOf(p).Title}") { Touched = Touched.Problems };
    }
}
