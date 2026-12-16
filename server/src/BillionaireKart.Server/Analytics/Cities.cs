using System.Globalization;
using System.IO.Compression;
using System.Net;
using MaxMind.Db;

namespace BillionaireKart.Server.Analytics;

/// <summary>Where a network address is, as far as the city database can say. The point is the city's, to a tenth of a degree.</summary>
public sealed record Place(string? Country, string? Region, string? City, double? Latitude, double? Longitude);

/// <summary>Whose network an address is on ("Comcast Cable Communications"), and whether that network is mainly a phone carrier's.</summary>
public sealed record Provider(string Name, bool Mobile);

/// <summary>
/// Which city and whose network an address is in, from database files on this machine: no address is sent anywhere or
/// stored. The files are DB-IP's free City Lite and ASN Lite (db-ip.com, CC BY 4.0: pages that show their answers credit
/// them), published on the first of each month and kept current by <see cref="CityRefresh"/>. Until there is one, every
/// answer is null.
/// </summary>
public sealed class Cities : IDisposable
{
    /// <summary>Networks the big phone carriers keep for phones (by number: the names say little). A phone on one of them
    /// is probably on mobile data, for browsers that do not say. Some carriers sell home internet on the same network.</summary>
    static readonly HashSet<long> PhoneNetworks = [21928, 6167, 22394, 20057, 206067, 25135, 44034, 51207, 9605, 45143, 45609, 38266, 55836, 131445, 133481, 26615];

    volatile Reader? _places, _networks;

    /// <summary>The month of the city database in use ("2026-12"), or null when there is none.</summary>
    public string? Month => MonthOf(Edition.Cities);
    readonly Dictionary<Edition, string> _months = [];

    internal enum Edition { Cities, Networks }
    internal string? MonthOf(Edition e) { lock (_months) return _months.GetValueOrDefault(e); }

    public Place? Find(IPAddress? address)
    {
        if (Look(_places, address) is not { } found) return null;
        var region = found.GetValueOrDefault("subdivisions") is List<object> { Count: > 0 } parts ? parts[0] : null;
        var point = found.GetValueOrDefault("location") as Dictionary<string, object>;
        return new Place(
            found.GetValueOrDefault("country") is Dictionary<string, object> country && country.GetValueOrDefault("iso_code") is string { Length: 2 } code ? code.ToUpperInvariant() : null,
            EnglishName(region), EnglishName(found.GetValueOrDefault("city")), Tenth(point, "latitude"), Tenth(point, "longitude"));
    }

    public Provider? Network(IPAddress? address)
    {
        if (Look(_networks, address) is not { } found || found.GetValueOrDefault("autonomous_system_organization") is not string name || name.Trim() is not { Length: > 0 } clean) return null;
        long number = found.GetValueOrDefault("autonomous_system_number") is IConvertible n ? Convert.ToInt64(n, CultureInfo.InvariantCulture) : 0;
        return new Provider(clean.Length > 80 ? clean[..80] : clean, PhoneNetworks.Contains(number));
    }

    static Dictionary<string, object>? Look(Reader? reader, IPAddress? address)
    {
        if (address == null || reader == null) return null;
        if (address.IsIPv4MappedToIPv6) address = address.MapToIPv4();
        try { return reader.Find<Dictionary<string, object>>(address); }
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
    internal IDisposable? Use(Edition edition, string file, string month)
    {
        var fresh = new Reader(file, FileAccessMode.MemoryMapped);   // the file stays on disk; the system keeps the parts in use in memory
        var kind = edition == Edition.Cities ? "City" : "ASN";
        if (!fresh.Metadata.DatabaseType.Contains(kind, StringComparison.OrdinalIgnoreCase)) { fresh.Dispose(); throw new InvalidDataException($"{file} is not a database of that kind ({fresh.Metadata.DatabaseType})."); }
        Reader? old;
        if (edition == Edition.Cities) { old = _places; _places = fresh; } else { old = _networks; _networks = fresh; }
        lock (_months) _months[edition] = month;
        return old;
    }

    public void Dispose() { _places?.Dispose(); _networks?.Dispose(); }
}

/// <summary>Opens the databases when the server starts, and fetches each month's new ones. A failed fetch keeps the
/// one in use and is tried again later. Off unless Kart:CityDirectory says where the files live.</summary>
public sealed class CityRefresh(Cities cities, IConfiguration config, ILogger<CityRefresh> log) : BackgroundService
{
    static readonly TimeSpan CheckEvery = TimeSpan.FromHours(12), RetryAfter = TimeSpan.FromMinutes(30), LookupsDone = TimeSpan.FromMinutes(1);

    /// <summary>What each edition's files are called here, and where DB-IP keeps it.</summary>
    static readonly (Cities.Edition Edition, string Name, string Address)[] Editions =
    [
        (Cities.Edition.Cities, "cities", "https://download.db-ip.com/free/dbip-city-lite-{0}.mmdb.gz"),       // about 60 MB, 125 MB unpacked
        (Cities.Edition.Networks, "networks", "https://download.db-ip.com/free/dbip-asn-lite-{0}.mmdb.gz"),    // about 5 MB, 10 MB unpacked
    ];

    static string MonthOf(DateTimeOffset t) => t.UtcDateTime.ToString("yyyy-MM", CultureInfo.InvariantCulture);

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        var directory = config["Kart:CityDirectory"];
        if (string.IsNullOrWhiteSpace(directory)) return;
        await Task.Yield();   // the server does not wait for any of this to start
        try { Directory.CreateDirectory(directory); foreach (var e in Editions) OpenNewest(directory, e.Edition, e.Name); }
        catch (Exception e) { log.LogWarning(e, "The databases in {Directory} could not be opened", directory); }

        while (!stop.IsCancellationRequested)
        {
            bool ok = true;
            foreach (var (edition, name, address) in Editions)
            {
                try { await Refresh(directory, edition, name, address, stop); }
                catch (OperationCanceledException) when (stop.IsCancellationRequested) { return; }
                catch (Exception e) { ok = false; log.LogWarning(e, "The {Name} database could not be fetched; still using {Month}", name, cities.MonthOf(edition) ?? "none"); }
            }
            try { await Task.Delay(ok ? CheckEvery : RetryAfter, stop); } catch (OperationCanceledException) { return; }
        }
    }

    /// <summary>Opens the newest file that can be opened; one that cannot (a disk that filled, say) is removed and fetched again.</summary>
    void OpenNewest(string directory, Cities.Edition edition, string name)
    {
        foreach (var file in Directory.GetFiles(directory, $"{name}-????-??.mmdb").OrderDescending())
        {
            try { cities.Use(edition, file, Path.GetFileNameWithoutExtension(file)[(name.Length + 1)..]); log.LogInformation("The {Name} database of {Month} is in use", name, cities.MonthOf(edition)); return; }
            catch (Exception e) { log.LogWarning(e, "Removing {File}, which could not be opened", file); File.Delete(file); }
        }
    }

    async Task Refresh(string directory, Cities.Edition edition, string name, string address, CancellationToken stop)
    {
        var now = DateTimeOffset.UtcNow;
        // this month's, or last month's while this month's is not out yet and there is nothing to use meanwhile
        foreach (var month in new[] { MonthOf(now), MonthOf(new DateTimeOffset(now.Year, now.Month, 1, 0, 0, 0, TimeSpan.Zero).AddDays(-1)) })
        {
            if (string.CompareOrdinal(cities.MonthOf(edition), month) >= 0) return;
            var file = Path.Combine(directory, $"{name}-{month}.mmdb");
            if (!await Fetch(string.Format(CultureInfo.InvariantCulture, address, month), file, stop)) continue;
            var old = cities.Use(edition, file, month);
            log.LogInformation("The {Name} database of {Month} is in use", name, month);
            if (old != null) { await Task.Delay(LookupsDone, stop); old.Dispose(); }
            foreach (var other in Directory.GetFiles(directory, name + "-*")) if (other != file) File.Delete(other);
            return;
        }
    }

    /// <summary>Fetches and unpacks one month's file. False when that month is not published.</summary>
    static async Task<bool> Fetch(string address, string file, CancellationToken stop)
    {
        using var http = new HttpClient();
        using var res = await http.GetAsync(address, HttpCompletionOption.ResponseHeadersRead, stop);
        if (res.StatusCode == HttpStatusCode.NotFound) return false;
        res.EnsureSuccessStatusCode();
        var part = file + ".part";
        await using (var packed = new GZipStream(await res.Content.ReadAsStreamAsync(stop), CompressionMode.Decompress))
        await using (var to = File.Create(part)) await packed.CopyToAsync(to, stop);
        using (var check = new Reader(part, FileAccessMode.MemoryMapped))
            if (check.Find<Dictionary<string, object>>(IPAddress.Parse("8.8.8.8")) == null) throw new InvalidDataException("The fetched database does not know a well-known address.");
        File.Move(part, file, overwrite: true);
        return true;
    }
}
