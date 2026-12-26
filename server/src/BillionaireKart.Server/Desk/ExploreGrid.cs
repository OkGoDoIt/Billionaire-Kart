using System.Globalization;

namespace BillionaireKart.Server.Desk;

/// <summary>Two things crossed. The shade is the figure, and the figure is written in it. Everything in it gets its width here, from what it says: no word of a
/// name or of a figure is ever broken, and a figure without room is left out rather than cut off.</summary>
public static class ExploreGrid
{
    /// <summary>Between two fields; beside a figure, as it should be and at the least; beside a heading; and after a name.</summary>
    const int Gap = 2, Beside = 6, Close = 1, Above = 12, After = 6;

    /// <param name="Cols">The parts that have room.</param>
    /// <param name="Glyphs">The small pictures stand before the names.</param>
    /// <param name="Sums">What each row comes to stands at its end.</param>
    /// <param name="Wide">How wide the names, each field, and what a row comes to are.</param>
    /// <param name="Written">The share of the figures that have room in their fields.</param>
    /// <param name="Roomy">Every column has at least what it needs.</param>
    public sealed record Plan(IReadOnlyList<Slot> Cols, bool Glyphs, bool Sums, IReadOnlyList<int> Wide, double Written, bool Roomy)
    {
        public int Field(int i) => Wide[i + 1];
    }

    /// <summary>A figure as it may take two lines: "5.8 | min", "13 | of 14", "1 h | 20 min", "2 min | 14 s".</summary>
    static string InTwo(string said) => said.Contains(" h ", StringComparison.Ordinal) ? said.Replace(" h", "\u00a0h").Replace(" min", "\u00a0min") : said.Contains(" min ", StringComparison.Ordinal) ? said.Replace(" min", "\u00a0min").Replace(" s", "\u00a0s") : said.Replace(" of ", " of\u00a0");
    static int Least(string said) => InTwo(said).Split(' ').Max(x => Wide.Figure(x.Replace('\u00a0', ' '), 13));

    /// <param name="glyph">How wide the small picture before a name is, with the space after it. 0 where there is none.</param>
    /// <param name="ranked">The parts, those first that are kept where there is no room for all of them.</param>
    /// <param name="whole">None of them may be left out: a week without its Sunday, or a day without its evening, is not one.</param>
    public static Plan Fit(Counted c, double width, int glyph, IReadOnlyList<Slot> ranked, bool whole)
    {
        var all = Of(c, width, glyph, true, ranked, whole); var bare = Of(c, width, glyph, false, ranked, whole);
        var plain = Of(c, width, 0, false, ranked, whole); int n = all.Cols.Count, most = bare.Cols.Count;
        // the sums stand there where they cost nothing, or one of many; the small pictures give way where all parts can be seen without them
        if (!whole) return all.Roomy && (n == most || n >= 3 && most < c.Parts.Count && n == most - 1) && !(n < c.Parts.Count && plain.Cols.Count == c.Parts.Count) ? all : most < c.Parts.Count && plain.Cols.Count == c.Parts.Count ? plain : bare;
        // of the seven days or the 24 hours, first the sums give way to the figures and then the small pictures
        Plan[] ways = [all, bare, plain]; double best = ways.Max(Worth); return ways.First(w => Worth(w) >= best - .001);
    }
    /// <summary>First the figures count, and then that a field can be seen and pressed.</summary>
    static double Worth(Plan p) => p.Written * 10 + Math.Min(1, p.Wide[1] / (p.Cols.Count > 12 ? 11.0 : 30));

    static Plan Of(Counted c, double width, int glyph, bool sums, IReadOnlyList<Slot> ranked, bool whole)
    {
        bool tight = c.Parts.Count > 12 && whole; int size = tight ? 13 : 14; var rows = c.Items; string Said(Slot p) => Measures.Write(c.M, p.F);
        double names = Math.Min(rows.Max(i => whole ? Wide.Word(i.Label, size) : Math.Max(Wide.Word(i.Label, size), Wide.Fit(i.Label, 2, size))) + glyph + After, width * .45), line = rows.Max(i => Wide.Of(i.Label, size)) + glyph + After, end = sums ? Math.Max(24, rows.Max(i => Wide.Figure(Said(i), 14, true))) + Above : 0;
        List<Slot> In(Slot p) => [.. rows.Select(i => i.Part(p.Key)).Where(x => x.F.N > 0)];
        double Need(Slot p, bool one) => tight ? 14 : Math.Max(whole ? Wide.Of(p.Label[..3], 13) + 2 : Wide.Fit(p.Label, 2, 13) + Above, In(p).Select(x => one ? Wide.Figure(Said(x), 13) + Beside : Least(Said(x)) + Beside).Append(28).Max());
        double left = width - names - end - Gap * (sums ? 3 : 2); var need = new Dictionary<string, double>();
        foreach (var p in ranked) { double x = Need(p, false) + Gap; if (!whole && need.Count >= 2 && (left < x || need.Count == 12)) break; need[p.Key] = x; left -= x; }
        var cols = c.Parts.Where(p => need.ContainsKey(p.Key)).ToList(); int n = Math.Max(1, cols.Count);
        // what is left over goes to the figures if all of them can stand in one line, then to the names, until each has one, and the rest to all fields
        var one = cols.ToDictionary(p => p.Key, p => Need(p, true) + Gap); if (whole) { need = need.ToDictionary(x => x.Key, _ => need.Values.Max()); one = one.ToDictionary(x => x.Key, _ => one.Values.Max()); left = width - names - end - Gap * (sums ? 3 : 2) - need.Values.Sum(); }
        bool roomy = left >= 0;
        if (one.Values.Sum() - need.Values.Sum() is var more && more <= left) { need = one; left -= more; }
        double first = Math.Max(names, Math.Min(names + left, Math.Min(line, Math.Max(names, width * .45)))); left -= first - names; double same = (need.Values.Sum() + left) / n; bool alike = left < 0 || same >= need.Values.DefaultIfEmpty().Max();
        int[] fields = [.. cols.Select(p => (int)((alike ? same : need[p.Key] + left / n) - Gap))];
        var figures = tight ? [] : cols.SelectMany((p, i) => In(p).Select(x => Least(Said(x)) + Close <= fields[i])).ToList();
        return new(cols, glyph > 0, sums, [(int)first, .. fields, .. sums ? new[] { (int)end } : []], figures.Count == 0 ? 0 : figures.Count(x => x) / (double)figures.Count, roomy);
    }

    /// <param name="to">Where a press on a field leads.</param>
    /// <param name="glyph">The small picture before a name.</param>
    public static Markup Draw(Counted c, Plan plan, Func<string, string, Ask?> to, string? chosen, Func<Slot, Markup> glyph, int every)
    {
        var m = c.M; var cols = plan.Cols; bool share = m.Unit == Unit.Share, tight = cols.Count > 12, brief = !tight && c.And!.Key == "weekday" && cols.Select((p, i) => Wide.Of(p.Label, 13) + Above > plan.Field(i)).Any(x => x);
        // a share of one or two cases is no strong color
        double Weight(Slot p) => (p.F.V ?? 0) * (share ? Math.Min(1, p.F.N / 5.0) : 1); double top = c.Items.SelectMany(i => i.Parts).Select(Weight).DefaultIfEmpty(0).Max(); if (top <= 0) top = 1;
        string Head(Slot p) => brief ? p.Label[..3] : tight && int.TryParse(p.Key, out int h) && h % every != 0 ? "" : p.Label;
        // a few figures here and there would look as if the others were nothing
        bool written = !tight && plan.Written >= .5; Markup Figure(string said, int i) => written && Least(said) + Close <= plan.Field(i) ? Markup.Of($"{InTwo(said)}") : Markup.Empty;
        return Markup.Of($"<div class=\"gr-w\"><table class=\"gr{(tight ? " tight" : brief ? " brief" : "")}\"><colgroup>{plan.Wide.Select(w => Markup.Of($"<col style=\"width:{w.ToString(CultureInfo.InvariantCulture)}px\">"))}</colgroup><thead><tr><th></th>{cols.Select(p => Markup.Of($"<th scope=\"col\"{(Head(p) != p.Label ? Markup.Of($" aria-label=\"{p.Label}\"") : null)}>{Head(p)}</th>"))}{(plan.Sums ? Markup.Raw("<th scope=\"col\" class=\"all\">All</th>") : null)}</tr></thead><tbody>{c.Items.Select(it => Markup.Of($"<tr><th scope=\"row\"><span class=\"gn\">{(plan.Glyphs ? glyph(it) : null)}<span>{Desk.Draw.Broken(it.Label)}</span></span></th>{cols.Select((col, i) =>
        {
            var p = it.Part(col.Key); if (p.F.N == 0) return Markup.Raw("<td><span></span></td>"); double a = Weight(p) / top; var said = Measures.Write(m, p.F);
            return Markup.Of($"<td><a href=\"{to(it.Key, col.Key)}\" data-k=\"gr-{it.Key}~{col.Key}\" style=\"--a:{Math.Round(.1 + a * .9, 2).ToString(CultureInfo.InvariantCulture)}\"{(chosen == $"{it.Key}~{col.Key}" ? Markup.Raw(" data-on=\"true\"") : null)} class=\"{(m.Bad ? "badly" : "")}\" {Desk.Draw.Tip($"{it.Label}, {col.Label}", $"{m.Name}: {said}")} aria-label=\"{it.Label}, {col.Label}: {said}\">{Figure(said, i)}</a></td>");
        })}{(plan.Sums ? Markup.Of($"<td class=\"all n\">{Measures.Write(m, it.F)}</td>") : null)}</tr>"))}</tbody></table></div>");
    }
}
