using System.Collections.Concurrent;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace BillionaireKart.Server.Problems;

/// <summary>One line of a stack. <paramref name="File"/> is a path in the repository; <paramref name="Found"/>: the line is the
/// repository's, not the one of the file made small.</summary>
public sealed record Frame(string Function, string? File, int Line, int Column, bool Found)
{
    public override string ToString() => File == null ? Function : $"{File}:{Line}{(Function.Length > 0 ? "  " + Function : "")}{(Found ? "" : $"  (column {Column} of the published file)")}";
}

/// <summary>
/// Reads a stack from any version that was ever live. The site's code is made small (tools/build-site.mjs), so a stack
/// names a line and column of the small file. The map back is published beside each file, and the host keeps only the last
/// few versions, so every version's maps are put away here (Kart:MapDirectory), and the App Store edition's with them
/// (maps/store/ in the published site: the same commit with other words, so other columns). Files that did not change
/// between two versions are kept once. Nothing in them is secret: the repository is public.
/// </summary>
public sealed partial class SourceMaps(IConfiguration config, ILogger<SourceMaps> log)
{
    readonly string? _dir = config["Kart:MapDirectory"] is { Length: > 0 } d ? Path.GetFullPath(d) : null;
    readonly ConcurrentDictionary<string, Dictionary<string, Dictionary<string, string>>?> _releases = new();
    readonly ConcurrentDictionary<string, Map?> _maps = new();

    /// <summary>For each line of the small file, where each stretch of it begins and which line of the source that is.</summary>
    sealed record Map((int Column, int Line)[][] Lines);

    [GeneratedRegex("^[0-9a-f]{7,64}$")]
    private static partial Regex Sha();
    [GeneratedRegex(@"^\s*(?:at\s+)?(?:async\s+)?(?:(?<fn>[^@(]*?)\s*[@(]\s*)?(?<url>[a-z][\w+.-]*://[^\s)]+?):(?<line>\d+):(?<col>\d+)\)?\s*$", RegexOptions.IgnoreCase)]
    private static partial Regex Line();
    [GeneratedRegex(@"^v/[0-9a-f]+/")]
    private static partial Regex Kept();

    public bool Has(string sha) => _dir != null && Sha().IsMatch(sha) && File.Exists(ReleaseFile(sha));
    string ReleaseFile(string sha) => Path.Combine(_dir!, "releases", sha + ".json");
    string BlobFile(string hash) => Path.Combine(_dir!, "files", hash[..2], hash + ".gz");

    /// <summary>Puts the maps of the version in this folder away. Does nothing when that is done already.</summary>
    public async Task KeepAsync(string sha, string root, CancellationToken ct)
    {
        if (_dir == null || !Sha().IsMatch(sha) || Has(sha)) return;
        var editions = new Dictionary<string, Dictionary<string, string>>();
        foreach (var (edition, folder) in new[] { ("", root), ("store", Path.Combine(root, "maps", "store")) })
        {
            if (!Directory.Exists(folder)) continue;
            var files = editions[edition] = [];
            foreach (var sub in new[] { "src", "vendor" })
            {
                var at = Path.Combine(folder, sub);
                if (!Directory.Exists(at)) continue;
                foreach (var path in Directory.EnumerateFiles(at, "*.js.map", SearchOption.AllDirectories))
                {
                    if (await SlimAsync(path, ct) is not { } slim) continue;
                    var hash = Convert.ToHexStringLower(SHA256.HashData(slim))[..32];
                    files[Path.GetRelativePath(folder, path).Replace('\\', '/')[..^4]] = hash;
                    var blob = BlobFile(hash);
                    if (File.Exists(blob)) continue;
                    Directory.CreateDirectory(Path.GetDirectoryName(blob)!);
                    var part = blob + ".part";
                    await using (var gz = new GZipStream(File.Create(part), CompressionLevel.Optimal)) await gz.WriteAsync(slim, ct);
                    File.Move(part, blob, overwrite: true);
                }
            }
        }
        if (editions.Values.Sum(e => e.Count) == 0) return;   // a working tree has none
        Directory.CreateDirectory(Path.Combine(_dir, "releases"));
        var file = ReleaseFile(sha);
        await File.WriteAllTextAsync(file + ".part", JsonSerializer.Serialize(editions), ct);
        File.Move(file + ".part", file, overwrite: true);
        _releases.TryRemove(sha, out _);
        log.LogInformation("Kept the source maps of {Sha}: {Count} files", sha, editions.Values.Sum(e => e.Count));
    }

    /// <summary>The map without the sources in it: those are in the repository.</summary>
    static async Task<byte[]?> SlimAsync(string path, CancellationToken ct)
    {
        try
        {
            using var doc = JsonDocument.Parse(await File.ReadAllBytesAsync(path, ct));
            return JsonSerializer.SerializeToUtf8Bytes(new { mappings = doc.RootElement.GetProperty("mappings") });
        }
        catch (Exception e) when (e is JsonException or KeyNotFoundException or InvalidOperationException) { return null; }
    }

    /// <summary>Versions older than this go, and then the files that no version names any more.</summary>
    public void Prune(DateTimeOffset before)
    {
        if (_dir == null || !Directory.Exists(Path.Combine(_dir, "releases"))) return;
        int gone = 0;
        foreach (var f in Directory.EnumerateFiles(Path.Combine(_dir, "releases"), "*.json")) if (File.GetLastWriteTimeUtc(f) < before.UtcDateTime) { File.Delete(f); gone++; }
        if (gone == 0) return;
        var used = Directory.EnumerateFiles(Path.Combine(_dir, "releases"), "*.json").SelectMany(f => Read(f)?.Values.SelectMany(e => e.Values) ?? []).ToHashSet();
        foreach (var f in Directory.EnumerateFiles(Path.Combine(_dir, "files"), "*.gz", SearchOption.AllDirectories)) if (!used.Contains(Path.GetFileNameWithoutExtension(f))) File.Delete(f);
    }

    static Dictionary<string, Dictionary<string, string>>? Read(string file)
    {
        try { return JsonSerializer.Deserialize<Dictionary<string, Dictionary<string, string>>>(File.ReadAllText(file)); }
        catch (Exception e) when (e is IOException or JsonException or UnauthorizedAccessException) { return null; }
    }

    /// <summary>The stack's lines, read back through the version's maps where there are any. Lines that name no file stay as they are.</summary>
    public List<Frame> Parse(string? stack, string? sha, string? edition)
    {
        var frames = new List<Frame>();
        foreach (var line in (stack ?? "").Split('\n'))
        {
            if (frames.Count >= 30) break;
            if (Line().Match(line) is not { Success: true } m) { if (line.Trim() is { Length: > 0 } other && frames.Count > 0) frames.Add(new(Cut(other, 200), null, 0, 0, false)); continue; }
            var file = Uri.TryCreate(m.Groups["url"].Value, UriKind.Absolute, out var u) ? Kept().Replace(u.AbsolutePath.TrimStart('/'), "") : "";
            if (file is "" or "play") file = "index.html";
            int row = int.TryParse(m.Groups["line"].Value, out var r) ? r : 0, column = int.TryParse(m.Groups["col"].Value, out var c) ? c : 0;
            var name = m.Groups["fn"].Value.Replace("async ", "").Trim();
            if (name.Split('.')[^1].Length <= 2) name = "";   // a name made short says nothing
            frames.Add(Find(sha, edition, file, row, column) is { } at ? new(Cut(name, 80), file, at, column, true) : new(Cut(name, 80), file, row, column, file == "index.html"));
        }
        return frames;
    }
    static string Cut(string s, int max) => s.Length > max ? s[..max] : s;

    int? Find(string? sha, string? edition, string file, int line, int column)
    {
        if (_dir == null || sha == null || !Sha().IsMatch(sha) || line < 1) return null;
        if (!_releases.TryGetValue(sha, out var release)) { release = Read(ReleaseFile(sha)); if (release != null) _releases[sha] = release; }
        if (release?.GetValueOrDefault(edition ?? "")?.GetValueOrDefault(file) is not { } hash) return null;
        if (_maps.Count > 40) _maps.Clear();
        var map = _maps.GetOrAdd(hash, Load);
        if (map == null || line > map.Lines.Length) return null;
        var row = map.Lines[line - 1];
        int lo = 0, hi = row.Length - 1, best = -1;
        while (lo <= hi) { int mid = (lo + hi) / 2; if (row[mid].Column <= column - 1) { best = mid; lo = mid + 1; } else hi = mid - 1; }
        return best < 0 ? null : row[best].Line + 1;
    }

    Map? Load(string hash)
    {
        try
        {
            using var gz = new GZipStream(File.OpenRead(BlobFile(hash)), CompressionMode.Decompress);
            using var doc = JsonDocument.Parse(gz);
            return new Map(Decode(doc.RootElement.GetProperty("mappings").GetString() ?? ""));
        }
        catch (Exception e) when (e is IOException or JsonException or KeyNotFoundException or InvalidOperationException or FormatException or InvalidDataException) { log.LogWarning("A source map could not be read: {Why}", e.Message); return null; }
    }

    /// <summary>The map format's numbers: base 64, five bits at a time, the lowest bit of the first for the sign, each the difference from the one before.</summary>
    internal static (int Column, int Line)[][] Decode(string mappings)
    {
        const string Digits = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        int line = 0;   // (each map has one source)
        var rows = new List<(int, int)[]>();
        Span<int> v = stackalloc int[5];
        foreach (var row in mappings.Split(';'))
        {
            int column = 0;
            var cells = new List<(int, int)>();
            foreach (var part in row.Split(',', StringSplitOptions.RemoveEmptyEntries))
            {
                int n = 0, shift = 0, value = 0;
                foreach (var ch in part)
                {
                    int digit = Digits.IndexOf(ch);
                    if (digit < 0 || n >= 5) throw new FormatException("not a source map");
                    value |= (digit & 31) << shift; shift += 5;
                    if ((digit & 32) != 0) continue;
                    v[n++] = (value & 1) != 0 ? -(value >> 1) : value >> 1; value = shift = 0;
                }
                if (n == 0) continue;
                column += v[0];
                if (n < 4) continue;
                line += v[2];
                cells.Add((column, line));
            }
            rows.Add([.. cells]);
        }
        return [.. rows];
    }
}
