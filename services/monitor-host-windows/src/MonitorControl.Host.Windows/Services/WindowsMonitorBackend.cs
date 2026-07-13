using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Win32;
using MonitorControl.Core.Abstractions;
using MonitorControl.Core.Models;

namespace MonitorControl.Host.Windows.Services;

[SupportedOSPlatform("windows")]
public sealed class WindowsMonitorBackend : MonitorBackend
{
    private const string BackendName = "windows-ddcci";
    private const string DisplayBackendName = "windows-display";
    private const byte BrightnessVcpCode = 0x10;

    public IReadOnlyList<MonitorSummary> Discover()
    {
        var monitors = new List<MonitorSummary>();
        var displayIndex = 0;

        var success = NativeMethods.EnumDisplayMonitors(
            IntPtr.Zero,
            IntPtr.Zero,
            (IntPtr monitorHandle, IntPtr _, ref NativeMethods.Rect __, IntPtr ___) =>
            {
                var displayName = TryGetMonitorDisplayName(monitorHandle);
                var physicalMonitors = EnumeratePhysicalMonitors(displayIndex, monitorHandle, displayName).ToArray();

                if (physicalMonitors.Length > 0)
                {
                    monitors.AddRange(physicalMonitors);
                }
                else
                {
                    monitors.Add(CreateDisplayOnlyMonitor(displayIndex, monitorHandle));
                }

                displayIndex++;
                return true;
            },
            IntPtr.Zero);

        if (!success)
        {
            throw new Win32Exception(Marshal.GetLastWin32Error(), "Failed to enumerate display monitors.");
        }

        return monitors
            .GroupBy(monitor => monitor.Id, StringComparer.OrdinalIgnoreCase)
            .Select(group => group.First())
            .OrderBy(monitor => monitor.Name, StringComparer.OrdinalIgnoreCase)
            .ToArray();
    }

    public MonitorSummary? GetById(string monitorId)
    {
        return Discover().FirstOrDefault(monitor => string.Equals(monitor.Id, monitorId, StringComparison.OrdinalIgnoreCase));
    }

    public MonitorSummary SetBrightness(string monitorId, int brightness)
    {
        var candidate = GetById(monitorId);

        if (candidate is null)
        {
            throw new KeyNotFoundException($"Monitor '{monitorId}' was not found.");
        }

        if (!candidate.Reachable)
        {
            throw new InvalidOperationException($"Monitor '{candidate.Name}' does not expose DDC/CI brightness control.");
        }

        var targetBrightness = Math.Clamp(brightness, candidate.Min, candidate.Max);
        var updated = false;
        Exception? failure = null;

        var displayIndex = 0;

        NativeMethods.EnumDisplayMonitors(
            IntPtr.Zero,
            IntPtr.Zero,
            (IntPtr monitorHandle, IntPtr _, ref NativeMethods.Rect __, IntPtr ___) =>
            {
                var displayName = TryGetMonitorDisplayName(monitorHandle);
                var physicalIndex = 0;

                foreach (var physical in GetPhysicalMonitors(monitorHandle))
                {
                    using (physical)
                    {
                        var name = displayName ?? physical.Description;

                        if (!string.Equals(CreateMonitorId(name, displayIndex, physicalIndex), monitorId, StringComparison.OrdinalIgnoreCase))
                        {
                            physicalIndex++;
                            continue;
                        }

                        if (!TrySetBrightness(physical.PhysicalMonitor.Handle, targetBrightness, out var exception))
                        {
                            failure = exception ?? new Win32Exception(Marshal.GetLastWin32Error(), $"Failed to set brightness for '{physical.Description}'.");
                        }
                        else
                        {
                            updated = true;
                        }

                        return false;
                    }
                }

                displayIndex++;
                return true;
            },
            IntPtr.Zero);

        if (failure is not null)
        {
            throw failure;
        }

        if (!updated)
        {
            throw new KeyNotFoundException($"Monitor '{monitorId}' was not found during update.");
        }

        return GetById(monitorId) ?? candidate with { Brightness = targetBrightness };
    }

    public IReadOnlyList<MonitorSummary> SetAllBrightness(int brightness)
    {
        var updatedMonitors = new List<MonitorSummary>();
        var reachableMonitors = Discover().Where(monitor => monitor.Reachable).ToArray();
        var targetPercent = Math.Clamp(brightness, 0, 100);

        foreach (var monitor in reachableMonitors)
        {
            try
            {
                var monitorBrightness = ScalePercentToBrightness(targetPercent, monitor.Min, monitor.Max);
                updatedMonitors.Add(SetBrightness(monitor.Id, monitorBrightness));
            }
            catch
            {
                // Keep the batch best-effort so one flaky display does not block the rest.
            }
        }

        return updatedMonitors;
    }

    private static int ScalePercentToBrightness(int percent, int min, int max)
    {
        if (max <= min)
        {
            return min;
        }

        return min + (int)Math.Round((max - min) * (percent / 100d));
    }

    private static IEnumerable<MonitorSummary> EnumeratePhysicalMonitors(int displayIndex, IntPtr monitorHandle, string? displayName)
    {
        var physicalIndex = 0;

        foreach (var physical in GetPhysicalMonitors(monitorHandle))
        {
            using (physical)
            {
                var reachable = TryGetBrightness(physical.PhysicalMonitor.Handle, out var min, out var current, out var max);
                var name = displayName ?? physical.Description;

                yield return new MonitorSummary(
                    CreateMonitorId(name, displayIndex, physicalIndex),
                    name,
                    BackendName,
                    reachable ? (int)current : 0,
                    reachable ? (int)min : 0,
                    reachable ? (int)max : 100,
                    reachable);
            }

            physicalIndex++;
        }
    }

    private static string? TryGetMonitorDisplayName(IntPtr monitorHandle)
    {
        var monitorInfo = new NativeMethods.MonitorInfoEx();
        monitorInfo.cbSize = Marshal.SizeOf<NativeMethods.MonitorInfoEx>();

        if (!NativeMethods.GetMonitorInfo(monitorHandle, ref monitorInfo))
        {
            return null;
        }

        var monitorDevice = new NativeMethods.DisplayDevice();
        monitorDevice.cb = Marshal.SizeOf<NativeMethods.DisplayDevice>();

        if (!NativeMethods.EnumDisplayDevices(monitorInfo.DeviceName, 0, ref monitorDevice, 0))
        {
            return null;
        }

        return TryGetEdidDisplayName(monitorDevice.DeviceId)
            ?? (string.IsNullOrWhiteSpace(monitorDevice.DeviceString) ? null : monitorDevice.DeviceString);
    }

    private static string? TryGetEdidDisplayName(string deviceId)
    {
        var displayId = TryExtractDisplayId(deviceId);

        if (displayId is null)
        {
            return null;
        }

        using var displayKey = Registry.LocalMachine.OpenSubKey($@"SYSTEM\CurrentControlSet\Enum\DISPLAY\{displayId}");

        if (displayKey is null)
        {
            return null;
        }

        foreach (var instanceName in displayKey.GetSubKeyNames())
        {
            using var parametersKey = displayKey.OpenSubKey($@"{instanceName}\Device Parameters");
            var edid = parametersKey?.GetValue("EDID") as byte[];
            var displayName = edid is null ? null : ParseEdidDisplayName(edid);

            if (!string.IsNullOrWhiteSpace(displayName))
            {
                return displayName;
            }
        }

        return null;
    }

    private static string? TryExtractDisplayId(string deviceId)
    {
        var parts = deviceId.Split('\\', StringSplitOptions.RemoveEmptyEntries);
        return parts.Length >= 2 && string.Equals(parts[0], "MONITOR", StringComparison.OrdinalIgnoreCase)
            ? parts[1]
            : null;
    }

    private static string? ParseEdidDisplayName(byte[] edid)
    {
        const int DescriptorStart = 54;
        const int DescriptorLength = 18;
        const int DescriptorCount = 4;

        if (edid.Length < DescriptorStart + DescriptorLength * DescriptorCount)
        {
            return null;
        }

        for (var descriptorIndex = 0; descriptorIndex < DescriptorCount; descriptorIndex++)
        {
            var offset = DescriptorStart + descriptorIndex * DescriptorLength;

            if (edid[offset] != 0x00 ||
                edid[offset + 1] != 0x00 ||
                edid[offset + 2] != 0x00 ||
                edid[offset + 3] != 0xFC ||
                edid[offset + 4] != 0x00)
            {
                continue;
            }

            return Encoding.ASCII.GetString(edid, offset + 5, 13).Trim('\0', '\n', '\r', ' ');
        }

        return null;
    }

    private static bool TryGetBrightness(IntPtr handle, out uint min, out uint current, out uint max)
    {
        if (NativeMethods.GetMonitorBrightness(handle, out min, out current, out max))
        {
            return true;
        }

        min = 0;

        if (NativeMethods.GetVCPFeatureAndVCPFeatureReply(
                handle,
                BrightnessVcpCode,
                out _,
                out current,
                out max))
        {
            return true;
        }

        current = 0;
        max = 100;
        return false;
    }

    private static bool TrySetBrightness(IntPtr handle, int brightness, out Exception? exception)
    {
        exception = null;

        if (NativeMethods.SetMonitorBrightness(handle, (uint)brightness))
        {
            return true;
        }

        var highLevelError = Marshal.GetLastWin32Error();

        if (NativeMethods.SetVCPFeature(handle, BrightnessVcpCode, (uint)brightness))
        {
            return true;
        }

        exception = new Win32Exception(highLevelError, "Failed to set brightness via Windows monitor APIs.");
        return false;
    }

    private static MonitorSummary CreateDisplayOnlyMonitor(int displayIndex, IntPtr monitorHandle)
    {
        var name = TryGetDisplayName(displayIndex) ?? $"Display {displayIndex + 1}";

        return new MonitorSummary(
            CreateDisplayOnlyMonitorId(name, monitorHandle, displayIndex),
            name,
            DisplayBackendName,
            0,
            0,
            100,
            false);
    }

    private static string? TryGetDisplayName(int displayIndex)
    {
        var device = new NativeMethods.DisplayDevice();
        device.cb = Marshal.SizeOf<NativeMethods.DisplayDevice>();

        if (!NativeMethods.EnumDisplayDevices(null, (uint)displayIndex, ref device, 0))
        {
            return null;
        }

        if (!string.IsNullOrWhiteSpace(device.DeviceString))
        {
            return device.DeviceString;
        }

        return string.IsNullOrWhiteSpace(device.DeviceName) ? null : device.DeviceName;
    }

    private static IEnumerable<PhysicalMonitorSafeHandle> GetPhysicalMonitors(IntPtr monitorHandle)
    {
        if (!NativeMethods.GetNumberOfPhysicalMonitorsFromHMONITOR(monitorHandle, out var count) || count == 0)
        {
            yield break;
        }

        var physicalMonitors = new NativeMethods.PhysicalMonitor[count];

        if (!NativeMethods.GetPhysicalMonitorsFromHMONITOR(monitorHandle, count, physicalMonitors))
        {
            yield break;
        }

        for (var index = 0; index < physicalMonitors.Length; index++)
        {
            yield return new PhysicalMonitorSafeHandle(physicalMonitors[index]);
        }
    }

    private static string CreateMonitorId(string description, int displayIndex, int physicalIndex)
    {
        var material = $"{displayIndex}|{physicalIndex}|{description}";
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(material));
        return Convert.ToHexString(hash[..8]).ToLowerInvariant();
    }

    private static string CreateDisplayOnlyMonitorId(string description, IntPtr handle, int displayIndex)
    {
        var material = $"display-only|{displayIndex}|{description}|0x{handle.ToInt64():X}";
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(material));
        return Convert.ToHexString(hash[..8]).ToLowerInvariant();
    }

    private sealed class PhysicalMonitorSafeHandle : IDisposable
    {
        public PhysicalMonitorSafeHandle(NativeMethods.PhysicalMonitor physicalMonitor)
        {
            PhysicalMonitor = physicalMonitor;
        }

        public NativeMethods.PhysicalMonitor PhysicalMonitor { get; }

        public string Description => PhysicalMonitor.Description;

        public void Dispose()
        {
            if (PhysicalMonitor.Handle != IntPtr.Zero)
            {
                NativeMethods.DestroyPhysicalMonitor(PhysicalMonitor.Handle);
            }
        }
    }

    private static class NativeMethods
    {
        [StructLayout(LayoutKind.Sequential)]
        public struct Rect
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct PhysicalMonitor
        {
            public IntPtr Handle;

            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
            public string Description;
        }

        public delegate bool MonitorEnumProc(IntPtr monitorHandle, IntPtr monitorDc, ref Rect monitorRect, IntPtr data);

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct DisplayDevice
        {
            public int cb;

            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
            public string DeviceName;

            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
            public string DeviceString;

            public int StateFlags;

            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
            public string DeviceId;

            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)]
            public string DeviceKey;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct MonitorInfoEx
        {
            public int cbSize;
            public Rect Monitor;
            public Rect WorkArea;
            public uint Flags;

            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
            public string DeviceName;
        }

        [DllImport("user32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool EnumDisplayMonitors(
            IntPtr hdc,
            IntPtr lprcClip,
            MonitorEnumProc lpfnEnum,
            IntPtr dwData);

        [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool EnumDisplayDevices(
            string? lpDevice,
            uint iDevNum,
            ref DisplayDevice lpDisplayDevice,
            uint dwFlags);

        [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool GetMonitorInfo(
            IntPtr monitorHandle,
            ref MonitorInfoEx monitorInfo);

        [DllImport("dxva2.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool GetNumberOfPhysicalMonitorsFromHMONITOR(
            IntPtr monitorHandle,
            out uint numberOfPhysicalMonitors);

        [DllImport("dxva2.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool GetPhysicalMonitorsFromHMONITOR(
            IntPtr monitorHandle,
            uint physicalMonitorArraySize,
            [Out] PhysicalMonitor[] physicalMonitorArray);

        [DllImport("dxva2.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool DestroyPhysicalMonitor(IntPtr handle);

        [DllImport("dxva2.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool GetMonitorBrightness(
            IntPtr handle,
            out uint minimumBrightness,
            out uint currentBrightness,
            out uint maximumBrightness);

        [DllImport("dxva2.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool SetMonitorBrightness(IntPtr handle, uint newBrightness);

        [DllImport("dxva2.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool GetVCPFeatureAndVCPFeatureReply(
            IntPtr handle,
            byte vcpCode,
            out uint vcpCodeType,
            out uint currentValue,
            out uint maximumValue);

        [DllImport("dxva2.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        public static extern bool SetVCPFeature(
            IntPtr handle,
            byte vcpCode,
            uint newValue);
    }
}
