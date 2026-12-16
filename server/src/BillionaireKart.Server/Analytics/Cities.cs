using System.Globalization;
using System.IO.Compression;
using System.Net;
using MaxMind.Db;

namespace BillionaireKart.Server.Analytics;

/// <summary>Where a network address is, as far as the city database can say. The point is the city's, to a tenth of a degree.</summary>
public sealed record Place(string? Country, string? Region, string? City, double? Latitude, double? Longitude);

/// <summary>
/// Which city a network address is in, from a database file on this machine: no address is sent anywhere or stored.
/// The file is DB-IP's free City Lite (db-ip.com, CC BY 4.0: pages that show its answers credit it), published on the
/// first of each month and kept current by <see cref="CityRefresh"/>. Until there is one, every answer is null.
/// </summary>
public sealed class Cities : IDisposable
{
    volatile Reader? _reader;

    /// <summary>The month of the database in use ("2026-12"), or null when there is none.</summary>
    public string? Month { get; private set; }

    public Place? Find(IPAddress? address)
    {
        if (address == null || _reader is not { } reader) return null;
        if (address.IsIPv4MappedToIPv6) address = address.MapToIPv4();
        try
        {
            if (reader.Find<Dictionary<string, object>>(address) is not { } found) return null;
            var region = found.GetValueOrDefault("subdivisions") is List<object> { Count: > 0 } parts ? parts[0] : null;
            var point = found.GetValueOrDefault("location") as Dictionary<string, object>;
            return new Place(
                found.GetValueOrDefault("country") is Dictionary<string, object> country && country.GetValueOrDefault("iso_code") is string { Length: 2 } code ? code.ToUpperInvariant() : null,
                EnglishName(region), EnglishName(found.GetValueOrDefault("city")), Tenth(point, "latitude"), Tenth(point, "longitude"));
        }
        catch (Exception e) when (e is InvalidDatabaseException or ObjectDisposedException or InvalidOperationException) { return null; }   // best effort, like the rest of the analytics
    }

    /// <summary>A place's English name. The database adds a neighborhood in brackets to many cities ("Cambridge (Area 2/MIT)"):
    /// more than an address can really say, and it would make one city many, so it is left off.</summary>
    static string? EnglishName(object? place)
    {
        if (place is not Dictionary<string, object> p || p.GetValueOrDefault("names") is not Dictionary<string, object> names || names.GetValueOrDefault("en") is not string name) return null;
        int bracket = name.IndexOf('(');
        name = (bracket > 0 ? name[..bracket] : name).Replace('|', ' ').Trim();
        return name.Length == 0 ? null : name.Length > 80 ? name[..80] : name;
    }

    static double? Tenth(Dictionary<string, object>? point, string key) => point?.GetValueOrDefault(key) switch
    {
        double d => Math.Round(d, 1),
        float f => Math.Round(f, 1),
        _ => null,
    };

    /// <summary>Opens a database file and answers from it from now on. Returns the reader it replaced, for the caller to
    /// close once lookups under way are done.</summary>
    internal IDisposable? Use(string file, string month)
    {
        var fresh = new Reader(file, FileAccessMode.MemoryMapped);   // the file stays on disk; the system keeps the parts in use in memory
        if (!fresh.Metadata.DatabaseType.Contains("City", StringComparison.OrdinalIgnoreCase)) { fresh.Dispose(); throw new InvalidDataException($"{file} is not a city database ({fresh.Metadata.DatabaseType})."); }
        var old = _reader;
        _reader = fresh; Month = month;
        return old;
    }

    public void Dispose() => _reader?.Dispose();
}

/// <summary>Opens the city database when the server starts, and fetches each month's new one. A failed fetch keeps the
/// one in use and is tried again later. Off unless Kart:CityDirectory says where the files live.</summary>
public sealed class CityRefresh(Cities cities, IConfiguration config, ILogger<CityRefresh> log) : BackgroundService
{
    static readonly TimeSpan CheckEvery = TimeSpan.FromHours(12), RetryAfter = TimeSpan.FromMinutes(30), LookupsDone = TimeSpan.FromMinutes(1);
    const string Address = "https://download.db-ip.com/free/dbip-city-lite-{0}.mmdb.gz";

    static string MonthOf(DateTimeOffset t) => t.UtcDateTime.ToString("yyyy-MM", CultureInfo.InvariantCulture);
    static string FileFor(string directory, string month) => Path.Combine(directory, $"cities-{month}.mmdb");

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        var directory = config["Kart:CityDirectory"];
        if (string.IsNullOrWhiteSpace(directory)) return;
        await Task.Yield();   // the server does not wait for any of this to start
        try { Directory.CreateDirectory(directory); OpenNewest(directory); }
        catch (Exception e) { log.LogWarning(e, "The city database in {Directory} could not be opened", directory); }

        while (!stop.IsCancellationRequested)
        {
            bool ok = true;
            try { await Refresh(directory, stop); }
            catch (OperationCanceledException) when (stop.IsCancellationRequested) { return; }
            catch (Exception e) { ok = false; log.LogWarning(e, "The city database could not be fetched; still using {Month}", cities.Month ?? "none"); }
            try { await Task.Delay(ok ? CheckEvery : RetryAfter, stop); } catch (OperationCanceledException) { return; }
        }
    }

    /// <summary>Opens the newest file that can be opened; one that cannot (a disk that filled, say) is removed and fetched again.</summary>
    void OpenNewest(string directory)
    {
        foreach (var file in Directory.GetFiles(directory, "cities-????-??.mmdb").OrderDescending())
        {
            try { cities.Use(file, Path.GetFileNameWithoutExtension(file)["cities-".Length..]); log.LogInformation("City database {Month} in use", cities.Month); return; }
            catch (Exception e) { log.LogWarning(e, "Removing {File}, which could not be opened", file); File.Delete(file); }
        }
    }

    async Task Refresh(string directory, CancellationToken stop)
    {
        var now = DateTimeOffset.UtcNow;
        // this month's, or last month's while this month's is not out yet and there is nothing to use meanwhile
        foreach (var month in new[] { MonthOf(now), MonthOf(new DateTimeOffset(now.Year, now.Month, 1, 0, 0, 0, TimeSpan.Zero).AddDays(-1)) })
        {
            if (string.CompareOrdinal(cities.Month, month) >= 0) return;
            if (!await Fetch(month, FileFor(directory, month), stop)) continue;
            var old = cities.Use(FileFor(directory, month), month);
            log.LogInformation("City database {Month} in use", month);
            if (old != null) { await Task.Delay(LookupsDone, stop); old.Dispose(); }
            foreach (var file in Directory.GetFiles(directory)) if (file != FileFor(directory, month)) File.Delete(file);
            return;
        }
    }

    /// <summary>Fetches and unpacks one month's file (about 60 MB, 125 MB unpacked). False when that month is not published.</summary>
    static async Task<bool> Fetch(string month, string file, CancellationToken stop)
    {
        using var http = new HttpClient();
        using var res = await http.GetAsync(string.Format(CultureInfo.InvariantCulture, Address, month), HttpCompletionOption.ResponseHeadersRead, stop);
        if (res.StatusCode == HttpStatusCode.NotFound) return false;
        res.EnsureSuccessStatusCode();
        var part = file + ".part";
        await using (var packed = new GZipStream(await res.Content.ReadAsStreamAsync(stop), CompressionMode.Decompress))
        await using (var to = File.Create(part)) await packed.CopyToAsync(to, stop);
        using (var check = new Reader(part, FileAccessMode.MemoryMapped))
            if (check.Find<Dictionary<string, object>>(IPAddress.Parse("8.8.8.8")) == null) throw new InvalidDataException("The fetched city database does not know a well-known address.");
        File.Move(part, file, overwrite: true);
        return true;
    }
}
