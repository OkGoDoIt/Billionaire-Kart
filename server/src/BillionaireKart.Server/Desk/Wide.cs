namespace BillionaireKart.Server.Desk;

/// <summary>How wide a text will be, near enough to give it its place in a picture. The system's own font is measured here once, in thousandths of its size,
/// and every other script counts as a full or a half letter. What it says is a little more than the truth, so nothing is ever cut off.</summary>
public static class Wide
{
    static readonly int[] Plain = [271, 300, 467, 619, 619, 915, 701, 286, 371, 371, 461, 619, 286, 461, 286, 294, 619, 453, 593, 616, 633, 607, 626, 559, 628, 626, 286, 286, 619, 619, 619, 502, 907, 663, 646, 705, 716, 585, 562, 736, 731, 257, 527, 648, 557, 863, 731, 761, 625, 761, 643, 626, 623, 727, 663, 957, 668, 645, 651, 371, 294, 371, 619, 573, 489, 541, 604, 549, 604, 561, 351, 599, 578, 236, 236, 532, 242, 859, 573, 580, 600, 599, 370, 513, 353, 573, 531, 764, 514, 532, 528, 371, 248, 371, 619];
    static readonly int[] Heavy = [255, 331, 528, 647, 647, 988, 723, 320, 402, 402, 469, 647, 320, 469, 320, 314, 656, 485, 619, 644, 662, 638, 657, 582, 665, 657, 320, 320, 647, 647, 647, 532, 913, 702, 670, 722, 729, 603, 578, 745, 759, 291, 569, 682, 575, 885, 749, 771, 650, 771, 670, 652, 641, 742, 695, 985, 702, 680, 660, 402, 314, 402, 647, 602, 489, 566, 628, 567, 628, 580, 382, 623, 607, 263, 263, 571, 270, 901, 602, 599, 624, 624, 406, 542, 385, 602, 559, 812, 551, 568, 546, 402, 275, 402, 647];

    public static int Of(string text, double size, bool bold = false)
    {
        double n = 0; var table = bold ? Heavy : Plain;
        foreach (var r in text.EnumerateRunes()) n += r.Value is >= 32 and < 127 ? table[r.Value - 32] : r.Value is >= 0x1100 and < 0x1200 or >= 0x2E80 and < 0xFE00 and not (>= 0xFB1D and < 0xFE00) or >= 0xFF00 and < 0xFF61 ? 1000 : r.Value > 0x1F000 ? 1300 : r.Value is 0x2019 or 0xB7 ? 300 : 680;
        return (int)Math.Ceiling(n / 1000 * size * 1.015) + 1;
    }
    /// <summary>A figure, where all digits are as wide as each other so that they stand below one another.</summary>
    public static int Figure(string text, double size, bool bold = false) => Of(string.Create(text.Length, text, (to, s) => { for (int i = 0; i < s.Length; i++) to[i] = char.IsAsciiDigit(s[i]) ? '3' : s[i]; }), size, bold);
    /// <summary>The longest part of a text that is never broken: a word, or the piece of an address up to its dot.</summary>
    public static int Word(string text, double size, bool bold = false) => Pieces(text).Max(w => Of(w.Trim(), size, bold));
    /// <summary>A text in pieces between which a line may end.</summary>
    public static IEnumerable<string> Pieces(string text)
    {
        int from = 0; for (int i = 1; i < text.Length; i++) if (text[i] == ' ' && i > from || i > from + 2 && i < text.Length - 2 && text[i] is '.' or '/' or '_' && text[i - 1] != ' ' && text[i + 1] != ' ') { yield return text[from..i]; from = i; }
        yield return text[from..];
    }
    /// <summary>The least width that holds a text in one line, or in two. A long one without a space is broken in the middle.</summary>
    public static int Fit(string text, int lines, double size, bool bold = false)
    {
        int whole = Of(text, size, bold); if (lines == 1) return whole; var words = text.Split(' '); int half = Math.Max((int)(size * 11), whole / 2 + (int)size);
        return Math.Min(half, words.Length == 1 ? whole : Enumerable.Range(1, words.Length - 1).Min(i => Math.Max(Of(string.Join(' ', words[..i]), size, bold), Of(string.Join(' ', words[i..]), size, bold))));
    }
    /// <summary>How many lines a text takes in a width, broken at its spaces, and inside a word only where that is longer than a line.</summary>
    public static int Lines(string text, double width, double size, bool bold = false)
    {
        int lines = 1; double at = 0, space = Of(" ", size, bold) - 1;
        foreach (var word in text.Split(' '))
        {
            double w = Of(word, size, bold); if (at > 0 && at + space + w > width) { lines++; at = 0; } else if (at > 0) at += space;
            if (w > width) { int more = (int)Math.Ceiling(w / Math.Max(1, width - size)) - 1; lines += more; w -= more * (width - size); } at += w;
        }
        return lines;
    }
}
