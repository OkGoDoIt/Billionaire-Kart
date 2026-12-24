using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.RazorPages;

namespace BillionaireKart.Server.Pages.Admin;

/// <summary>An address under /admin that is no page, and a page that failed.</summary>
[IgnoreAntiforgeryToken]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class LostModel : PageModel
{
    public string Say { get; private set; } = "There is no page here.";
    /// <summary>The page that failed.</summary>
    public string? Again { get; private set; }

    public void OnGet() => Look();
    public void OnPost() => Look();
    void Look()
    {
        if (HttpContext.Features.Get<IExceptionHandlerPathFeature>() is { } failed)
        {
            Say = "That did not work."; Again = HttpMethods.IsGet(Request.Method) ? new PathString(failed.Path).ToUriComponent() + Request.QueryString : "/admin"; Response.StatusCode = StatusCodes.Status500InternalServerError;
        }
        else Response.StatusCode = StatusCodes.Status404NotFound;
    }
}
