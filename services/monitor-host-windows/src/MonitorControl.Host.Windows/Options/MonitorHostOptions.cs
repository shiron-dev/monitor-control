namespace MonitorControl.Host.Windows.Options;

public sealed class MonitorHostOptions
{
    public const string SectionName = "Host";

    public string BaseUrl { get; init; } = "http://127.0.0.1:45683";
}
