namespace BillionaireKart.Server.Desk;
// Not built yet. The real one comes in a file of its own beside the others, and this file goes.
/// <summary>A picture of Explore that is drawn in its own way: how its row in the library looks and what it says, and the picture itself.</summary>
/// <param name="Says">The short true figure under its name in the library: "26 of 63 came back".</param>
/// <param name="Small">88 by 34 pixels, for the library: an svg of class "th".</param>
/// <param name="Large">Below the title, the filters, and the period, which Explore draws.</param>
public sealed record Picture(Func<View, Markup> Says, Func<View, Markup> Small, Func<View, Markup> Large);
/// <summary>The pictures that are not a figure by something. The view has the filters and the period of the address.</summary>
public static class Pictures
{
    static readonly Picture None = new(_ => Markup.Empty, _ => Markup.Empty, _ => Markup.Empty);
    /// <summary>How far people get, as a road with exits.</summary>
    public static readonly Picture Road = None;
    /// <summary>Where races end, lap by lap, for each track.</summary>
    public static readonly Picture Ends = None;
    /// <summary>Of those who came on a day or in a week, how many came back later.</summary>
    public static readonly Picture Returning = None;
    /// <summary>Any steps, one after another, that the owner chooses: how many people did each after the one before.</summary>
    public static readonly Picture Steps = None;
    /// <summary>What people did next after something, and what they did before it.</summary>
    public static readonly Picture Next = None;
    /// <summary>Who knows whom.</summary>
    public static readonly Picture Map = None;
}
