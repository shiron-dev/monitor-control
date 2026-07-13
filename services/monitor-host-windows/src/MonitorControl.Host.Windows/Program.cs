using System.Runtime.Versioning;
using MonitorControl.Core.Abstractions;
using MonitorControl.Core.Models;
using MonitorControl.Host.Windows.Options;
using MonitorControl.Host.Windows.Services;

[assembly: SupportedOSPlatform("windows")]

var builder = WebApplication.CreateBuilder(args);

builder.Services.Configure<MonitorHostOptions>(builder.Configuration.GetSection(MonitorHostOptions.SectionName));
builder.Services.AddSingleton<MonitorBackend, WindowsMonitorBackend>();
builder.Services.AddCors(options =>
{
    options.AddDefaultPolicy(policy =>
    {
        policy
            .AllowAnyOrigin()
            .AllowAnyHeader()
            .AllowAnyMethod();
    });
});

var hostOptions = builder.Configuration
    .GetSection(MonitorHostOptions.SectionName)
    .Get<MonitorHostOptions>() ?? new MonitorHostOptions();

builder.WebHost.UseUrls(hostOptions.BaseUrl);

var app = builder.Build();

app.UseCors();
app.UseMiddleware<LocalOnlyMiddleware>();

app.MapGet("/health", () =>
    Results.Ok(new HealthResponse(
        "ok",
        OperatingSystem.IsWindows() ? "windows" : "unknown",
        DateTimeOffset.UtcNow)));

app.MapGet("/monitors", (MonitorBackend backend) =>
{
    return Results.Ok(backend.Discover());
});

app.MapGet("/monitors/{id}", (string id, MonitorBackend backend) =>
{
    var monitor = backend.GetById(id);
    return monitor is null ? Results.NotFound() : Results.Ok(monitor);
});

app.MapPost("/monitors/brightness", (SetBrightnessRequest request, MonitorBackend backend) =>
{
    var monitors = backend.SetAllBrightness(request.Brightness);
    return Results.Ok(monitors);
});

app.MapPost("/monitors/{id}/brightness", (string id, SetBrightnessRequest request, MonitorBackend backend) =>
{
    try
    {
        var monitor = backend.SetBrightness(id, request.Brightness);
        return Results.Ok(monitor);
    }
    catch (KeyNotFoundException)
    {
        return Results.NotFound();
    }
    catch (InvalidOperationException exception)
    {
        return Results.BadRequest(new { error = exception.Message });
    }
});

app.Run();
