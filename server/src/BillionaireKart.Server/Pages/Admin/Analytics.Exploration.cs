using BillionaireKart.Server.Analytics;

namespace BillionaireKart.Server.Pages.Admin;

public sealed partial class AnalyticsModel
{
    public static readonly (string Key, string Label)[] Measures =
        [("people", "People"), ("visits", "Game visits"), ("races", "Races started"), ("finish", "Finish rate"), ("quit", "Quit rate")];

    public Dimension? Pick { get; private set; }
    public List<Cut> Choices { get; private set; } = [];
    public Dimension Row { get; private set; } = Dimension.ByKey["device"];
    public Dimension Column { get; private set; } = Dimension.ByKey["via"];
    public string Measure { get; private set; } = "races";
    public bool IsRate => Measure is "finish" or "quit";
    public bool Comparing { get; private set; }
    public string[] RowKeys { get; private set; } = [];
    public string[] ColumnKeys { get; private set; } = [];
    public Dictionary<(string Row, string Column), Cut> Cells { get; private set; } = [];
    public double Peak { get; private set; }
    public bool Limited { get; private set; }

    async Task Explore()
    {
        Pick = Open.FirstOrDefault(d => d.Key == Request.Query["pick"]);
        if (Pick != null) Choices = await Slice.Choices(db, Pick);

        var rows = Open.FirstOrDefault(d => d.Key == Request.Query["rows"]);
        var cols = Open.FirstOrDefault(d => d.Key == Request.Query["cols"]);
        if (rows == null || cols == null || rows == cols) return;
        Comparing = true;
        (Row, Column) = (rows, cols);
        if (Measures.Any(m => m.Key == Request.Query["measure"])) Measure = Request.Query["measure"].ToString();
        var cells = await Slice.Pivot(db, Row, Column, Measure);
        Cells = cells.ToDictionary(c => (c.K, c.K2));
        // Rank by activity, never by a rate from a single race. Limit the axes only
        // after grouping so no missing pair can look like a zero inside the table.
        string[] Axis(Dimension dim, Func<Cut, string> key, int limit)
        {
            var groups = cells.GroupBy(key).OrderByDescending(g => g.Sum(c => IsRate ? c.A : c.N)).ThenBy(g => g.Key).ToList();
            Limited |= groups.Count > limit;
            var keys = groups.Take(limit).Select(g => g.Key);
            return (dim.Key is "week" or "firstweek" ? keys.Order() : keys).ToArray();
        }
        RowKeys = Axis(Row, c => c.K, 20);
        ColumnKeys = Axis(Column, c => c.K2, 10);
        Peak = IsRate ? 1 : Math.Max(1, cells.Select(c => c.N).DefaultIfEmpty().Max());
    }

    public IEnumerable<KeyValuePair<string, string?>> PivotState()
    {
        if (!Comparing) yield break;
        yield return new("rows", Row.Key);
        yield return new("cols", Column.Key);
        yield return new("measure", Measure);
    }

    public string StartComparison()
    {
        var row = Open.FirstOrDefault(d => d.Key == "device") ?? Open.First();
        var col = Open.FirstOrDefault(d => d.Key == "via" && d != row) ?? Open.First(d => d != row);
        return Link() + $"&rows={row.Key}&cols={col.Key}&measure=races#explore";
    }
}
