namespace BillionaireKart.Server.Desk;

/// <summary>Whether people get into online play at all. Who does not is in no race, so it is said beside the races.</summary>
public static class OnlineTries
{
    /// <summary>After the sentence of the list. A try belongs to no race, so it is left out where the list is narrowed to some.</summary>
    public static Gathered Told(View v, Gathered g)
    {
        if (v.Q.Length > 0 || v.F.Any(f => Dims.All[f.Key].At is Knows.Race or Knows.Report)) return g;
        var visits = new Scope(v.Book, v.Span, v.F, v.You).Rows(From.Visits).ToHashSet(); var all = v.Book.OnlineTries.Where(t => v.Span.Has(t.Day) && visits.Contains(t.V)).ToList(); if (all.Count == 0) return g;
        int failed = all.Count(t => !t.Worked); var how = failed == 0 ? all.Count == 1 ? "it worked" : all.Count == 2 ? "both worked" : "all of them worked" : failed == all.Count ? all.Count == 1 ? "it failed" : all.Count == 2 ? "both failed" : "all of them failed" : $"{Say.Num(failed)} failed";
        return g with { Say = Markup.Of($"{(g.Say.IsEmpty ? null : Markup.Of($"{g.Say} "))}{Say.Cap(Say.Many(all.Count, "try", "tries"))} to get into online play, and {how}.") };
    }
}
