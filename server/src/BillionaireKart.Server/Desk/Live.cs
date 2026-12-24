using BillionaireKart.Server.Web;

namespace BillionaireKart.Server.Desk;

/// <summary>Tells an open admin page that something happened, over Server-Sent Events, so that it asks for itself again.</summary>
public static class Live
{
    static readonly TimeSpan Look = TimeSpan.FromSeconds(10);
    public static void Map(WebApplication app) => app.MapGet("/admin/live", async (HttpContext ctx, DeskBooks books, IHostApplicationLifetime life) =>
    {
        ctx.Response.Headers.ContentType = "text/event-stream"; ctx.Response.Headers.CacheControl = "no-store"; ctx.Response.Headers["X-Accel-Buffering"] = "no";
        using var both = CancellationTokenSource.CreateLinkedTokenSource(ctx.RequestAborted, life.ApplicationStopping); var ct = both.Token; long told = -1;
        try
        {
            while (!ct.IsCancellationRequested)
            {
                var now = (await books.FreshAsync()).Revision;
                await ctx.Response.WriteAsync(now != told ? $"data: {now}\n\n" : ": still here\n\n", ct); await ctx.Response.Body.FlushAsync(ct); told = now;
                await Task.Delay(Look, ct);
            }
        }
        catch (OperationCanceledException) { }
    }).RequireAuthorization(p => p.AddAuthenticationSchemes(AdminAuth.Scheme).RequireAuthenticatedUser());
}
