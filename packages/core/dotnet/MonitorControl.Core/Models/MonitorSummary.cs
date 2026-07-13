namespace MonitorControl.Core.Models;

public sealed record MonitorSummary(
    string Id,
    string Name,
    string Backend,
    int Brightness,
    int Min,
    int Max,
    bool Reachable
);
