using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Unicode;
using Microsoft.AspNetCore.Html;

namespace BillionaireKart.Server.Desk;

/// <summary>A piece of a page made in code. <c>Markup.Of($"&lt;b&gt;{name}&lt;/b&gt;")</c> encodes every value put into it, unless the value is
/// markup itself, so nothing that a person typed can become a part of the page. Razor writes it as it is.</summary>
public sealed class Markup : IHtmlContent
{
    // the admin's texts are full of ’ · “ and letters with accents: only what means something to a browser is encoded
    static readonly HtmlEncoder Encoder = HtmlEncoder.Create(UnicodeRanges.All);
    readonly string _html;
    Markup(string html) => _html = html;

    public static readonly Markup Empty = new("");
    public static Markup Of(MarkupHandler handler) => new(handler.Done());
    /// <summary>For text that is markup already, and never for anything a person or a device said.</summary>
    public static Markup Raw(string html) => new(html);
    public static Markup Join(IEnumerable<Markup> parts) => new(string.Concat(parts.Select(p => p._html)));
    public static string Encode(string? text) => text == null ? "" : Encoder.Encode(text);
    public bool IsEmpty => _html.Length == 0;
    public override string ToString() => _html;
    public void WriteTo(TextWriter writer, HtmlEncoder encoder) => writer.Write(_html);
    public static Markup operator +(Markup a, Markup b) => new(a._html + b._html);
}

[InterpolatedStringHandler]
public readonly ref struct MarkupHandler(int literal, int holes)
{
    readonly StringBuilder _s = new(literal + holes * 24);
    public void AppendLiteral(string s) => _s.Append(s);
    public void AppendFormatted(Markup? m) => _s.Append(m?.ToString());
    public void AppendFormatted(IEnumerable<Markup> parts) { foreach (var p in parts) _s.Append(p); }
    public void AppendFormatted(string? text) => _s.Append(Markup.Encode(text));
    public void AppendFormatted(int n) => _s.Append(n);
    public void AppendFormatted(double n) => _s.Append(Math.Round(n, 3).ToString(System.Globalization.CultureInfo.InvariantCulture));
    /// <summary>Anything else. A List or an array of pieces comes here too, as its own type fits better than the interface above.</summary>
    public void AppendFormatted<T>(T value) { if (value is IEnumerable<Markup> parts) AppendFormatted(parts); else Other(value); }
    void Other<T>(T value) => _s.Append(Markup.Encode(value is IFormattable f ? f.ToString(null, System.Globalization.CultureInfo.InvariantCulture) : value?.ToString()));
    internal string Done() => _s.ToString();
}
