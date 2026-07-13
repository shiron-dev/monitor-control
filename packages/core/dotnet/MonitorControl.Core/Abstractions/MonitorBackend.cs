using MonitorControl.Core.Models;

namespace MonitorControl.Core.Abstractions;

public interface MonitorBackend
{
    IReadOnlyList<MonitorSummary> Discover();
    MonitorSummary? GetById(string monitorId);
    MonitorSummary SetBrightness(string monitorId, int brightness);
    IReadOnlyList<MonitorSummary> SetAllBrightness(int brightness);
}
