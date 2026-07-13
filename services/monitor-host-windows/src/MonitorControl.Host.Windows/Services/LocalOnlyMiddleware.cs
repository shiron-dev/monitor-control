using System.Net;

namespace MonitorControl.Host.Windows.Services;

public sealed class LocalOnlyMiddleware
{
    private readonly RequestDelegate _next;

    public LocalOnlyMiddleware(RequestDelegate next)
    {
        _next = next;
    }

    public async Task InvokeAsync(HttpContext context)
    {
        var remoteIp = context.Connection.RemoteIpAddress;

        if (remoteIp is null || !IPAddress.IsLoopback(remoteIp))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            await context.Response.WriteAsJsonAsync(new { error = "Only loopback clients are allowed." });
            return;
        }

        await _next(context);
    }
}
