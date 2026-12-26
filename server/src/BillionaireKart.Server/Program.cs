using BillionaireKart.Server.Analytics;
using BillionaireKart.Server.Data;
using BillionaireKart.Server.Pads;
using BillionaireKart.Server.Problems;
using BillionaireKart.Server.Rating;
using BillionaireKart.Server.Rooms;
using BillionaireKart.Server.Settings;
using BillionaireKart.Server.Web;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.FileProviders;

bool migrateOnly = args.Length > 0 && args[0] == "migrate";
var builder = WebApplication.CreateBuilder(args.Where(a => a != "migrate").ToArray());
var config = builder.Configuration;
var env = builder.Environment;

// ---------- configuration (fail fast) ----------

var connectionString = config.GetConnectionString("Kart");
if (string.IsNullOrWhiteSpace(connectionString))
    throw new InvalidOperationException("ConnectionStrings__Kart is not set. Point it at the Postgres database, for example \"Host=localhost;Database=billionaire_kart_dev\".");

var keyDirectory = config["Kart:KeyDirectory"];
if (string.IsNullOrWhiteSpace(keyDirectory) && env.IsProduction() && !migrateOnly)
    throw new InvalidOperationException("Kart__KeyDirectory is not set. Production needs a directory for Data Protection keys so cookies survive restarts.");

// ---------- logging ----------

builder.Logging.ClearProviders();
if (env.IsDevelopment()) builder.Logging.AddSimpleConsole(o => { o.SingleLine = true; o.TimestampFormat = "HH:mm:ss "; });
else builder.Logging.AddJsonConsole(o => o.IncludeScopes = false);

// ---------- services ----------

builder.Services.AddDbContext<KartDb>(o => o.UseNpgsql(connectionString));

var dp = builder.Services.AddDataProtection().SetApplicationName("BillionaireKart");
if (!string.IsNullOrWhiteSpace(keyDirectory)) dp.PersistKeysToFileSystem(new DirectoryInfo(keyDirectory));

builder.Services.AddAuthentication(AdminAuth.Scheme).AddCookie(AdminAuth.Scheme, o =>
{
    o.Cookie.Name = "bk_admin";
    o.Cookie.HttpOnly = true;
    o.Cookie.SameSite = SameSiteMode.Strict;
    o.Cookie.SecurePolicy = env.IsDevelopment() ? CookieSecurePolicy.SameAsRequest : CookieSecurePolicy.Always;
    o.Cookie.Path = "/admin";
    o.ExpireTimeSpan = TimeSpan.FromDays(30);
    o.SlidingExpiration = true;
    o.LoginPath = "/admin/signin";
    o.LogoutPath = "/admin/signout";
    o.AccessDeniedPath = "/admin/signin";
});
builder.Services.AddAuthorization();
builder.Services.AddAntiforgery(o => o.Cookie.SecurePolicy = env.IsDevelopment() ? CookieSecurePolicy.SameAsRequest : CookieSecurePolicy.Always);
builder.Services.AddMemoryCache();
// The native apps run the game from the device, so their pages call this server from their own origins. No credentials:
// they send the player's token in a header (PlayerCookie), never a cookie.
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p.SetIsOriginAllowed(OriginPolicy.IsApp)
    .WithMethods("GET", "POST", "DELETE").WithHeaders("Content-Type", PlayerCookie.Header).SetPreflightMaxAge(TimeSpan.FromHours(1))));
builder.Services.AddRazorPages(o =>
{
    o.Conventions.AuthorizeFolder("/Admin");
    o.Conventions.AllowAnonymousToPage("/Admin/SignIn");
});
builder.Services.Configure<RouteOptions>(o => o.LowercaseUrls = true);
builder.Services.Configure<ForwardedHeadersOptions>(o =>
{
    // nginx on the same machine; KnownProxies defaults to loopback.
    o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
});

builder.Services.AddSingleton<SettingsService>();
builder.Services.AddSingleton<RatingService>();
builder.Services.AddSingleton<RaceVersion>();
builder.Services.AddSingleton<RoomLog>();
builder.Services.AddHostedService(s => s.GetRequiredService<RoomLog>());
builder.Services.AddSingleton<RoomManager>();
builder.Services.AddSingleton<PlayerCookie>();
builder.Services.AddSingleton<OriginPolicy>();
builder.Services.AddSingleton<AdminAuth>();
builder.Services.AddSingleton<NewPlayerLimit>();
builder.Services.AddSingleton<RoomHandoff>();
builder.Services.AddSingleton<InstalledApp>();
builder.Services.AddSingleton<TallyLimit>();
builder.Services.AddSingleton<SourceMaps>();
builder.Services.AddSingleton<Intake>();
builder.Services.AddScoped<ProblemBook>();
builder.Services.AddSingleton<ProblemBook.Word>();
builder.Services.AddSingleton<ReleaseWatch>();
builder.Services.AddHostedService(s => s.GetRequiredService<ReleaseWatch>());
builder.Services.AddScoped<PlayerEraser>();
builder.Services.AddSingleton<StatsService>();
builder.Services.AddSingleton<PadRelay>();
builder.Services.AddSingleton<Cities>();
builder.Services.AddSingleton<BillionaireKart.Server.Desk.DeskBooks>();
builder.Services.AddSingleton<BillionaireKart.Server.Desk.You>();
builder.Services.AddSingleton<BillionaireKart.Server.Desk.Twins>();
builder.Services.AddHttpContextAccessor();
builder.Services.AddHostedService<CityRefresh>();
builder.Services.AddHostedService<Nearby>();
builder.Services.AddSingleton<RoomNews>();
builder.Services.AddHostedService(s => s.GetRequiredService<RoomNews>());
builder.Services.AddHostedService<RoomTicker>();
// After the ticker, so it stops first (see ShutdownDrain). The host's own stop budget covers the longest drain
// plus closing sockets, and stays under systemd's TimeoutStopSec=30.
builder.Services.AddHostedService<ShutdownDrain>();
builder.Services.Configure<HostOptions>(o => o.ShutdownTimeout = TimeSpan.FromSeconds(SettingDef.MaxShutdownDrainSeconds + 3));

var app = builder.Build();
// Development only: the admin's clock held still, to look at a sample made earlier as it was then.
if (env.IsDevelopment() && DateTimeOffset.TryParse(config["Kart:DeskNow"], out var held)) BillionaireKart.Server.Desk.DeskClock.Held = held;

// ---------- database ----------

if (migrateOnly)
{
    using var scope = app.Services.CreateScope();
    var log = scope.ServiceProvider.GetRequiredService<ILogger<Program>>();
    var db = scope.ServiceProvider.GetRequiredService<KartDb>();
    var pending = (await db.Database.GetPendingMigrationsAsync()).ToList();
    log.LogInformation("Applying {Count} migration(s): {Names}", pending.Count, string.Join(", ", pending));
    await db.Database.MigrateAsync();
    log.LogInformation("Database is up to date");
    return;
}

if (env.IsDevelopment())
{
    using var scope = app.Services.CreateScope();
    await scope.ServiceProvider.GetRequiredService<KartDb>().Database.MigrateAsync();
}
await app.Services.GetRequiredService<SettingsService>().LoadAsync();
app.Services.GetRequiredService<RaceVersion>().Refresh(force: true);

// ---------- pipeline ----------

app.UseForwardedHeaders();

var adminAuth = app.Services.GetRequiredService<AdminAuth>();
var origins = app.Services.GetRequiredService<OriginPolicy>();
app.Use(async (ctx, next) =>
{
    var path = ctx.Request.Path;
    // No admin token configured: the admin does not exist.
    if (path.StartsWithSegments("/admin") && !adminAuth.Enabled) { ctx.Response.StatusCode = 404; return; }
    // Cross-site calls to the API are refused; same-origin requests without an Origin header are fine.
    if (path.StartsWithSegments("/api") && ctx.Request.Headers.Origin.Count > 0 && !origins.IsAllowed(ctx.Request.Headers.Origin))
    {
        ctx.Response.StatusCode = 403;
        return;
    }
    await next();
});

var staticRoot = config["Kart:StaticRoot"];
if (!string.IsNullOrWhiteSpace(staticRoot))
{
    var files = new PhysicalFileProvider(Path.GetFullPath(staticRoot, env.ContentRootPath));
    var types = new FileExtensionContentTypeProvider();
    types.Mappings[".webmanifest"] = "application/manifest+json";
    types.Mappings[".glb"] = "model/gltf-binary";
    types.Mappings[".mjs"] = "text/javascript";
    // As nginx does in production (ops/nginx/billionaire-kart.conf): the website's front page at /, the game at /play,
    // and the game at / too for a link that names a room, a challenge, a track, or anything else of the game's.
    string[] gameLinks = ["room", "c", "track", "race", "racer", "go", "get", "app", "view", "r", "fly", "auto", "debug", "install"];
    WayOut.Use(app);
    app.Use((ctx, next) =>
    {
        if (ctx.Request.Path == "/play/") { ctx.Response.Redirect("/play" + ctx.Request.QueryString, permanent: true); return Task.CompletedTask; }
        // a version kept for the store builds, opened at its folder; one that is gone leads to the game as it is now
        if (ctx.Request.Path.StartsWithSegments("/v", out var inKept) && inKept.Value is { } keptPath &&
            keptPath.Count(c => c == '/') == 2 && keptPath.EndsWith('/') && !files.GetFileInfo(ctx.Request.Path + "index.html").Exists)
        { ctx.Response.Redirect("/play" + ctx.Request.QueryString); return Task.CompletedTask; }
        if (ctx.Request.Path == "/play") ctx.Request.Path = "/index.html";
        else if (ctx.Request.Path.StartsWithSegments("/t", out var trackLink) && trackLink.Value is { } trackPath &&
            trackPath.Count(c => c == '/') == 2 && trackPath.EndsWith('/') && ctx.Request.Query.ContainsKey("hl"))
        {
            var tag = LinkLanguage.For(ctx.Request).Tag;
            if (tag == ctx.Request.Query["hl"].ToString() && files.GetFileInfo(ctx.Request.Path + tag + ".html").Exists)
                ctx.Request.Path = ctx.Request.Path + tag + ".html";
        }
        else if (ctx.Request.Path == "/" && !gameLinks.Any(ctx.Request.Query.ContainsKey) && files.GetFileInfo("home.html").Exists) ctx.Request.Path = "/home.html";
        return next(ctx);
    });
    app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = files });
    // always asked for again, as nginx has it for code: a browser's own guess would mix files from before and after an edit
    app.UseStaticFiles(new StaticFileOptions { FileProvider = files, ContentTypeProvider = types, OnPrepareResponse = c => c.Context.Response.Headers.CacheControl = "no-cache" });
}
// the admin's scripts and styles: always asked for again, so that a page never runs with some from before a deploy
app.UseStaticFiles(new StaticFileOptions { OnPrepareResponse = c => c.Context.Response.Headers.CacheControl = "no-cache" });

// A page of the admin that fails says so in the admin's own look (Pages/Admin/Lost.cshtml), and not as an empty one.
app.UseWhen(ctx => ctx.Request.Path.StartsWithSegments("/admin"), admin => admin.UseExceptionHandler("/admin/failed"));

app.UseWebSockets(new WebSocketOptions { KeepAliveInterval = TimeSpan.FromSeconds(20) });
app.UseRouting();
app.UseCors();
app.UseAuthentication();
app.UseAuthorization();

app.MapGet("/healthz", async (RoomManager rooms, RaceVersion version, Cities cities, ProblemBook.Word problems, IConfiguration c) =>
    Results.Json(new { ok = true, sha = c["Kart:Sha"], protocol = Wire.Proto, minProtocol = Wire.MinProto, race = version.Current, kept = version.Kept.Keys, rooms = rooms.Rooms.Count, racing = rooms.RacingCount, players = rooms.ConnectedCount, cities = cities.Month, problems = await problems.GetAsync() }));
PlayerApi.Map(app);
ShareApi.Map(app);
InviteApi.Map(app);
WayOut.Map(app);
TallyApi.Map(app);
ProblemApi.Map(app);
EraseApi.Map(app);
StatsApi.Map(app);
VoiceApi.Map(app);
BillionaireKart.Server.Desk.You.Map(app);
BillionaireKart.Server.Desk.Acts.Map(app);
BillionaireKart.Server.Desk.Live.Map(app);
BillionaireKart.Server.Desk.OldAddresses.Map(app);
BillionaireKart.Server.Desk.VisitPage.Map(app);
RoomNews.Map(app);
app.Map("/ws", PlayerApi.HandleSocket);
app.Map("/ws/pad", (HttpContext ctx, PadRelay pads) => pads.HandleAsync(ctx));   // phones as controllers
app.MapRazorPages();

app.Run();

public partial class Program;
