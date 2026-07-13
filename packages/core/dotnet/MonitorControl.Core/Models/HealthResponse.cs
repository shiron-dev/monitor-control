namespace MonitorControl.Core.Models;

public sealed record HealthResponse(string Status, string Platform, DateTimeOffset Timestamp);
