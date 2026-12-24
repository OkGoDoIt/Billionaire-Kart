using System.Text;

namespace BillionaireKart.Server.Desk;

/// <summary>Words as they are searched: small letters, without accents or apostrophes, so that "Sao" finds São and "friends" finds friend’s. The server
/// runs without the system's own language tables, so the letters are listed here.</summary>
public static class Plain
{
    // U+00C0 to U+017F, one for each letter: a capital stands for two letters, and "." for a sign that is none
    const string Latin = "aaaaaaAceeeeiiiidnooooo.ouuuuyTSaaaaaaAceeeeiiiidnooooo.ouuuuyTy" + "aaaaaaccccccccddddeeeeeeeeeegggggggghhhhiiiiiiiiiiIIjjkkklllllllllln" + "nnnnnnnnooooooOOrrrrrrssssssssttttttuuuuuuuuuuuuwwyyyzzzzzzs";

    // U+1E00 to U+1E9F, the letters of names such as Ḍhākā, in the same way
    const string Dotted = "aabbbbbbccddddddddddeeeeeeeeeeffgghhhhhhhhhhiiiikkkkkkllllllllmmmmmmnnnnnnnnoooooooopppprrrrrrrr" + "ssssssssssttttttttuuuuuuuuuuvvvvwwwwwwwwwwxxxxyyzzzzzzhtwyasssS.";

    public static string Of(string? text)
    {
        if (string.IsNullOrEmpty(text)) return "";
        foreach (char c in text) if (c > 127 || c == '\'') return Slowly(text);
        return text.ToLowerInvariant();
    }
    static string Slowly(string text) { var s = new StringBuilder(text.Length + 4); foreach (char c in text) Add(s, c); return s.ToString(); }
    static void Add(StringBuilder s, char c)
    {
        if (c is '\'' or '’' or '‘' or 'ʼ' || c is >= '\u0300' and <= '\u036f') return;
        if (c < 128) { s.Append(char.ToLowerInvariant(c)); return; }
        if ((c is >= '\u00c0' and <= '\u017f' ? Latin[c - 0xc0] : c is >= '\u1e00' and <= '\u1e9f' ? Dotted[c - 0x1e00] : '.') is var l && l != '.') { s.Append(l switch { 'A' => "ae", 'T' => "th", 'S' => "ss", 'I' => "ij", 'O' => "oe", _ => l.ToString() }); return; }
        s.Append(c switch
        {
            >= '\u1ea0' and <= '\u1eb7' => 'a', >= '\u1eb8' and <= '\u1ec7' => 'e', >= '\u1ec8' and <= '\u1ecb' => 'i', >= '\u1ecc' and <= '\u1ee3' => 'o', >= '\u1ee4' and <= '\u1ef1' => 'u', >= '\u1ef2' and <= '\u1ef9' => 'y',
            'Ơ' or 'ơ' => 'o', 'Ư' or 'ư' => 'u', 'Ș' or 'ș' => 's', 'Ț' or 'ț' => 't', 'Ǎ' or 'ǎ' => 'a', 'Ǐ' or 'ǐ' => 'i', 'Ǒ' or 'ǒ' => 'o', >= '\u01d3' and <= '\u01dc' => 'u', _ => char.ToLowerInvariant(c),
        });
    }

    /// <summary>What was typed, as the words to look for.</summary>
    public static string[] Words(string q) => Of(q).Split([' ', ',', '“', '”', '"', '\t'], StringSplitOptions.RemoveEmptyEntries).Take(12).ToArray();
    /// <summary>A word begins here: one or two letters are only looked for where one does, or they would find everything.</summary>
    static bool Begins(string text, int i) => i == 0 || !char.IsLetterOrDigit(text[i - 1]);
    static bool Has(string text, string word)
    {
        if (word.Length > 2 || word[0] > 127) return text.Contains(word, StringComparison.Ordinal);
        return Starts(text, word);
    }
    static bool Starts(string text, string word)
    {
        for (int i = text.IndexOf(word, StringComparison.Ordinal); i >= 0; i = text.IndexOf(word, i + 1, StringComparison.Ordinal)) if (Begins(text, i)) return true;
        return false;
    }
    /// <summary>How well something fits what is looked for, from 0 for not at all to 100 for its very name. Every word has to be in it, in any order.</summary>
    /// <param name="name">Its name, and <paramref name="more"/> what else is known of it, both already plain.</param>
    public static int Fit(string[] words, string name, string more = "")
    {
        bool named = true, starts = true;
        foreach (var w in words) { if (!Has(name, w)) { if (!Has(more, w)) return 0; named = false; starts &= Starts(more, w); } else starts &= Starts(name, w); }
        if (!named) return starts ? 25 : 15;
        var all = string.Join(' ', words); return name == all ? 100 : name.StartsWith(all, StringComparison.Ordinal) ? 80 : starts ? 60 : 40;
    }

    /// <summary>The text with the words that were looked for marked in it.</summary>
    public static Markup Mark(string text, string[] words)
    {
        if (words.Length == 0) return Markup.Of($"{text}");
        // where in the text each letter of its plain form stands
        var s = new StringBuilder(text.Length); var at = new List<int>(text.Length); for (int i = 0; i < text.Length; i++) { int n = s.Length; Add(s, text[i]); for (; n < s.Length; n++) at.Add(i); }
        var plain = s.ToString(); var on = new bool[text.Length];
        foreach (var w in words) { int i = plain.IndexOf(w, StringComparison.Ordinal); while (i > 0 && !Begins(plain, i) && plain.IndexOf(w, i + 1, StringComparison.Ordinal) is > 0 and var next) i = next; if (i >= 0 && (w.Length > 2 || Begins(plain, i))) for (int k = i; k < i + w.Length; k++) on[at[k]] = true; }
        var parts = new List<Markup>(); for (int i = 0; i < text.Length;) { int k = i; while (k < text.Length && on[k] == on[i]) k++; var part = text[i..k]; parts.Add(on[i] ? Markup.Of($"<mark>{part}</mark>") : Markup.Of($"{part}")); i = k; }
        return Markup.Join(parts);
    }
}
