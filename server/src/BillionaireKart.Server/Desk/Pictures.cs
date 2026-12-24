using System.Globalization;

namespace BillionaireKart.Server.Desk;

/// <summary>A picture of Explore that is drawn in its own way: how its row in the library looks and what it says, and the picture itself.</summary>
/// <param name="Says">The short true figure under its name in the library: "26 of 63 came back".</param>
/// <param name="Small">88 by 34 pixels, for the library: an svg of class "th".</param>
/// <param name="Large">Below the title, the filters, and the period, which Explore draws.</param>
public sealed record Picture(Func<View, Markup> Says, Func<View, Markup> Small, Func<View, Markup> Large);

/// <summary>The pictures that are not a figure by something. The view has the filters and the period of the address. What is chosen inside one of them (the steps,
/// a circle of friends) stands in the address as "and", which means nothing else in these pictures.</summary>
public static class Pictures
{
    /// <summary>How far people get, as a road with exits.</summary>
    public static readonly Picture Road = Kept("road", Desk.Road.Says, Desk.Road.Small, Desk.Road.Large);
    /// <summary>Where races end, lap by lap, for each track.</summary>
    public static readonly Picture Ends = Kept("ends", RaceEnds.Says, RaceEnds.Small, RaceEnds.Large);
    /// <summary>Of those who came on a day or in a week, how many came back later.</summary>
    public static readonly Picture Returning = Kept("return", Desk.Returning.Says, Desk.Returning.Small, Desk.Returning.Large);
    /// <summary>Any steps, one after another, that the owner chooses: how many people did each after the one before.</summary>
    public static readonly Picture Steps = Kept("steps", StepsPicture.Says, StepsPicture.Small, StepsPicture.Large);
    /// <summary>What people did next after something, and what they did before it.</summary>
    public static readonly Picture Next = Kept("next", NextPicture.Says, NextPicture.Small, NextPicture.Large);
    /// <summary>Who knows whom.</summary>
    public static readonly Picture Map = Kept("map", PeopleMap.Says, PeopleMap.Small, PeopleMap.Large);

    /// <summary>The row in the library is on the screen with every picture, so it is worked out once for each book, period, set of filters, and choice inside the picture.</summary>
    static Picture Kept(string key, Func<View, Markup> says, Func<View, Markup> small, Func<View, Markup> large) =>
        new(v => v.Book.Keep($"says:{key}:{v.Room.Mid}:{v.Ask.And}:{KeyOf(v)}", () => says(v)), v => v.Book.Keep($"small:{key}:{v.Ask.And}:{KeyOf(v)}", () => small(v)), large);
    /// <summary>Everything that figures depend on.</summary>
    public static string KeyOf(View v) => $"{v.Span.Key}:{v.You}:{string.Join('&', v.F.Select(f => f.Key + "=" + f.Value))}";

    // ---- what several of them need ----
    public const string Nothing = "Nothing here";
    /// <summary>"80 found it · 63 opened", as many as fit in one line of the library.</summary>
    public static Markup Some(View v, params IEnumerable<(int N, string What)> parts)
    {
        int most = (v.Room.Mid - 104) * 10 / 63, n = -3; var s = Markup.Empty;
        foreach (var (k, what) in parts) { n += Say.Num(k).Length + what.Length + 4; if (!s.IsEmpty && n > most) break; s += Markup.Of($"{(s.IsEmpty ? "" : " · ")}<b>{Say.Num(k)}</b> {what}"); }
        return s;
    }
    public static Markup Thumb(IEnumerable<Markup> inner) => Markup.Of($"<svg class=\"th\" viewBox=\"0 0 88 34\" aria-hidden=\"true\">{inner}</svg>");
    public static Markup Box(double x, double y, double w, double h, string fill, double opacity = 1, double r = 1) => Markup.Of($"<rect x=\"{N(x)}\" y=\"{N(y)}\" width=\"{N(Math.Max(.6, w))}\" height=\"{N(Math.Max(.6, h))}\" rx=\"{N(r)}\" fill=\"{fill}\" opacity=\"{N(opacity)}\"/>");
    /// <summary>How many are left at each step, as a road that gets narrower, and what turns off it.</summary>
    public static Markup Narrowing(IReadOnlyList<int> left)
    {
        const double H = 26; double step = 88.0 / left.Count, all = Math.Max(1, left[0]);
        return Thumb(left.Select((v, i) =>
        {
            double h = v / all * H, gone = i + 1 < left.Count ? (v - left[i + 1]) / all * H : 0, x = i * step; if (v == 0) return Markup.Empty;
            return Box(x, 1, step + .4, h - gone, "var(--accent)", r: 0) + (gone > .4 ? Markup.Of($"<path d=\"M{N(x)} {N(1 + h - gone)}h{N(step * .35)}q{N(step * .3)} 0 {N(step * .3)} {N(Math.Min(gone, 9))}V34h{N(-Math.Max(1.5, gone * .5))}V{N(1 + h)}H{N(x)}z\" fill=\"var(--other)\"/>") : Markup.Empty);
        }));
    }
    /// <summary>A share that is not nothing is never said to be 0%, and one that is not all never 100%.</summary>
    public static string Share(int part, int of) => Say.Share(part, of) is var s && s == "0%" && part > 0 ? "under 1%" : s == "100%" && part < of ? "over 99%" : s;
    public static string N(double x) => Math.Round(x, 2).ToString(CultureInfo.InvariantCulture);

    /// <summary>Nothing to draw: said plainly, with the way back to where there is something.</summary>
    public static Markup None(View v, string text, string ever)
    {
        bool narrowed = v.F.Count > 0 || !v.Span.IsAll;
        return Markup.Of($"<div class=\"none-here flush\"><h2>{(narrowed ? text : ever)}</h2>{(narrowed ? Markup.Of($"<p><a class=\"lk\" href=\"{v.Ask with { F = [], In = null, And = null }}\">Show everything since the beginning</a></p>") : null)}</div>");
    }
    /// <summary>The list of people, narrowed as the picture is and by something more. Null lets go of a filter.</summary>
    public static Ask People(View v, params (string Dim, string? Value)[] more) => To(v, Place.People, more);
    public static Ask Races(View v, params (string Dim, string? Value)[] more) => To(v, Place.Racing, more);
    static Ask To(View v, Place place, (string Dim, string? Value)[] more)
    {
        var ask = v.Ask.Go(place, "all", v.F); foreach (var (dim, value) in more) ask = ask.With(dim, value == null ? null : Dims.Both(Dims.All[dim], v[dim], value) ?? value); return ask;
    }
    /// <summary>Some people, each a way to their page, and more of them each time that is asked for.</summary>
    public static Markup Folk(View v, IReadOnlyList<Person> people, Func<int, Ask> more, int asked = 0, Func<Person, string?>? note = null)
    {
        int shown = Math.Clamp(asked, 24, 5000), next = Math.Min(people.Count, shown * 5);
        return Markup.Of($"<div class=\"folk even\">{people.Take(shown).Select(p => Draw.PersonRow(v.Screen, p, note?.Invoke(p) is { } n ? Markup.Of($"{n}") : null))}</div>{(people.Count > shown ? Markup.Of($"<a class=\"br-more\" href=\"{more(shown * 5)}\" data-stay data-k=\"more-folk\">Show {Say.Num(next - shown)} more</a>") : null)}");
    }
}
