using System.Management;
using System.Net.NetworkInformation;
using System.Text.Json.Nodes;
using Microsoft.Win32;

namespace Kosh.Agent;

/// <summary>
/// Reads device metadata through documented Windows APIs (WMI/CIM and the registry). Field names
/// match the server's telemetry contract exactly; the server rejects any field it does not expect.
/// Every query is wrapped so one missing provider (for example no battery) never fails the report.
/// </summary>
public static class Collectors
{
    static IEnumerable<ManagementBaseObject> Query(string ns, string wql)
    {
        try
        {
            using var s = new ManagementObjectSearcher(new ManagementScope(ns), new ObjectQuery(wql));
            return s.Get().Cast<ManagementBaseObject>().ToList();
        }
        catch (Exception e) when (e is ManagementException or UnauthorizedAccessException or System.Runtime.InteropServices.COMException)
        {
            return [];
        }
    }

    static T? Prop<T>(ManagementBaseObject o, string name)
    {
        try { var v = o[name]; return v is null ? default : (T)Convert.ChangeType(v, Nullable.GetUnderlyingType(typeof(T)) ?? typeof(T)); }
        catch { return default; }
    }

    static string? CimDate(string? dmtf) =>
        string.IsNullOrEmpty(dmtf) ? null : new DateTimeOffset(ManagementDateTimeConverter.ToDateTime(dmtf)).ToString("o");

    public static (string os, string build, string manufacturer, string model) Identity()
    {
        var os = Query(@"root\cimv2", "SELECT Caption, BuildNumber FROM Win32_OperatingSystem").FirstOrDefault();
        var cs = Query(@"root\cimv2", "SELECT Manufacturer, Model FROM Win32_ComputerSystem").FirstOrDefault();
        return (
            (os is null ? "Windows" : Prop<string>(os, "Caption")?.Replace("Microsoft ", "").Trim() ?? "Windows"),
            os is null ? "" : Prop<string>(os, "BuildNumber") ?? "",
            cs is null ? "" : Prop<string>(cs, "Manufacturer") ?? "",
            cs is null ? "" : Prop<string>(cs, "Model") ?? "");
    }

    public static JsonObject Health()
    {
        var h = new JsonObject();

        var bat = Query(@"root\cimv2", "SELECT EstimatedChargeRemaining, BatteryStatus FROM Win32_Battery").FirstOrDefault();
        if (bat != null)
        {
            if (Prop<ushort?>(bat, "EstimatedChargeRemaining") is ushort pct) h["batteryPercent"] = Math.Min((int)pct, 100);
            // BatteryStatus 2 = on AC power; 6-9 = charging states.
            var st = Prop<ushort?>(bat, "BatteryStatus");
            h["charging"] = st is 2 or 6 or 7 or 8 or 9;
            var full = Query(@"root\wmi", "SELECT FullChargedCapacity FROM BatteryFullChargedCapacity").FirstOrDefault();
            var design = Query(@"root\wmi", "SELECT DesignedCapacity FROM BatteryStaticData").FirstOrDefault();
            if (full != null && design != null && Prop<uint?>(design, "DesignedCapacity") is uint d and > 0 && Prop<uint?>(full, "FullChargedCapacity") is uint f)
                h["batteryHealthPercent"] = Math.Round(Math.Min(100.0, f * 100.0 / d), 1);
            var cycles = Query(@"root\wmi", "SELECT CycleCount FROM BatteryCycleCount").FirstOrDefault();
            if (cycles != null && Prop<uint?>(cycles, "CycleCount") is uint c and > 0) h["batteryCycleCount"] = c;
        }

        var storage = new JsonArray();
        foreach (var disk in Query(@"root\cimv2", "SELECT DeviceID, Size, FreeSpace FROM Win32_LogicalDisk WHERE DriveType = 3"))
        {
            var size = Prop<ulong?>(disk, "Size") ?? 0; var free = Prop<ulong?>(disk, "FreeSpace") ?? 0;
            if (size == 0) continue;
            storage.Add(new JsonObject { ["label"] = $"Disk {Prop<string>(disk, "DeviceID")}", ["totalBytes"] = size, ["usedBytes"] = size - free });
            if (storage.Count >= 32) break;
        }
        if (storage.Count == 0) storage.Add(new JsonObject { ["label"] = "Disk", ["totalBytes"] = 0, ["usedBytes"] = 0 });
        h["storage"] = storage;

        var os = Query(@"root\cimv2", "SELECT TotalVisibleMemorySize, FreePhysicalMemory, LastBootUpTime FROM Win32_OperatingSystem").FirstOrDefault();
        ulong totalKb = os is null ? 0 : Prop<ulong?>(os, "TotalVisibleMemorySize") ?? 0;
        ulong freeKb = os is null ? 0 : Prop<ulong?>(os, "FreePhysicalMemory") ?? 0;
        h["memory"] = new JsonObject { ["totalBytes"] = totalKb * 1024, ["availableBytes"] = freeKb * 1024 };
        if (os != null && CimDate(Prop<string>(os, "LastBootUpTime")) is string boot) h["lastBootAt"] = boot;
        h["uptimeSeconds"] = Environment.TickCount64 / 1000;

        var cpu = Query(@"root\cimv2", "SELECT Name, LoadPercentage FROM Win32_Processor").FirstOrDefault();
        if (cpu != null)
        {
            var c = new JsonObject();
            if (Prop<string>(cpu, "Name")?.Trim() is { Length: > 0 } name) c["model"] = name.Length > 200 ? name[..200] : name;
            if (Prop<ushort?>(cpu, "LoadPercentage") is ushort load) c["loadPercent"] = Math.Min((int)load, 100);
            h["cpu"] = c;
        }

        var up = NetworkInterface.GetAllNetworkInterfaces()
            .Where(n => n.OperationalStatus == OperationalStatus.Up && n.NetworkInterfaceType is not (NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel))
            .ToList();
        h["networkType"] = up.Count == 0 ? "none"
            : up.Any(n => n.NetworkInterfaceType == NetworkInterfaceType.Wireless80211) ? "wifi"
            : up.Any(n => n.NetworkInterfaceType == NetworkInterfaceType.Ethernet) ? "ethernet" : "other";
        return h;
    }

    // Windows Update search is slow (often 10-60 s), so it runs at most every 6 hours.
    static (DateTimeOffset at, int? count) pendingCache = (DateTimeOffset.MinValue, null);

    public static JsonObject Security()
    {
        var s = new JsonObject();
        var mp = Query(@"root\Microsoft\Windows\Defender", "SELECT AntivirusEnabled, RealTimeProtectionEnabled, AntivirusSignatureAge, QuickScanEndTime, FullScanEndTime FROM MSFT_MpComputerStatus").FirstOrDefault();
        if (mp != null)
        {
            s["defenderEnabled"] = Prop<bool?>(mp, "AntivirusEnabled");
            s["realTimeProtection"] = Prop<bool?>(mp, "RealTimeProtectionEnabled");
            if (Prop<uint?>(mp, "AntivirusSignatureAge") is uint age && age < 65535) s["definitionsAgeDays"] = age;
            var scans = new[] { CimDate(Prop<string>(mp, "QuickScanEndTime")), CimDate(Prop<string>(mp, "FullScanEndTime")) }.Where(x => x != null).Max();
            if (scans != null) s["lastScanAt"] = scans;
        }

        // Third-party antivirus registered with Windows Security Center (client editions only).
        var others = Query(@"root\SecurityCenter2", "SELECT displayName FROM AntiVirusProduct")
            .Select(p => Prop<string>(p, "displayName")).Where(n => n != null && !n.Contains("Windows Defender") && !n.Contains("Microsoft Defender"))
            .Take(10).Select(n => (JsonNode)JsonValue.Create(n!)!).ToArray();
        s["thirdPartyAntivirus"] = new JsonArray(others);

        var fw = new JsonObject();
        foreach (var p in Query(@"root\StandardCimv2", "SELECT Name, Enabled FROM MSFT_NetFirewallProfile"))
        {
            var key = Prop<string>(p, "Name")?.ToLowerInvariant();
            if (key is "domain" or "private" or "public") fw[key] = Prop<ushort?>(p, "Enabled") switch { 1 => true, 0 => false, _ => null };
        }
        s["firewall"] = fw;

        var sysDrive = Environment.GetEnvironmentVariable("SystemDrive") ?? "C:";
        var vol = Query(@"root\cimv2\Security\MicrosoftVolumeEncryption", $"SELECT ProtectionStatus FROM Win32_EncryptableVolume WHERE DriveLetter = '{sysDrive}'").FirstOrDefault();
        s["bitlocker"] = vol is null ? "unknown" : Prop<uint?>(vol, "ProtectionStatus") switch { 1 => "on", 0 => "off", _ => "unknown" };

        using (var sb = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\SecureBoot\State"))
            s["secureBoot"] = sb?.GetValue("UEFISecureBootEnabled") is int v ? v == 1 : null;
        s["tpmPresent"] = Query(@"root\cimv2\Security\MicrosoftTpm", "SELECT IsEnabled_InitialValue FROM Win32_Tpm").Any();

        if (DateTimeOffset.UtcNow - pendingCache.at > TimeSpan.FromHours(6)) pendingCache = (DateTimeOffset.UtcNow, PendingUpdates());
        s["pendingUpdates"] = pendingCache.count;
        return s;
    }

    static int? PendingUpdates()
    {
        try
        {
            var t = Type.GetTypeFromProgID("Microsoft.Update.Session");
            if (t is null) return null;
            dynamic session = Activator.CreateInstance(t)!;
            dynamic searcher = session.CreateUpdateSearcher();
            searcher.Online = false; // use the last scan Windows Update already did; no network traffic
            dynamic result = searcher.Search("IsInstalled=0 and IsHidden=0 and Type='Software'");
            return (int)result.Updates.Count;
        }
        catch { return null; }
    }

    /// <summary>Installed programs from the machine-wide Uninstall registry keys (64- and 32-bit).</summary>
    public static JsonArray Apps()
    {
        var startupCommands = StartupCommands();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var list = new JsonArray();
        foreach (var view in new[] { RegistryView.Registry64, RegistryView.Registry32 })
        {
            using var root = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, view);
            using var uninstall = root.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall");
            if (uninstall is null) continue;
            foreach (var sub in uninstall.GetSubKeyNames())
            {
                using var k = uninstall.OpenSubKey(sub);
                if (k?.GetValue("DisplayName") is not string name || string.IsNullOrWhiteSpace(name)) continue;
                if (k.GetValue("SystemComponent") is int sc && sc == 1) continue;
                if (k.GetValue("ParentKeyName") is string) continue; // updates and patches of another product
                var publisher = k.GetValue("Publisher") as string;
                var key = $"{name}|{publisher}";
                if (!seen.Add(key)) continue;
                var app = new JsonObject { ["key"] = Trim(key, 300), ["name"] = Trim(name, 300) };
                if (publisher != null) app["publisher"] = Trim(publisher, 300);
                if (k.GetValue("DisplayVersion") is string ver) app["version"] = Trim(ver, 100);
                if (k.GetValue("InstallDate") is string d && DateTime.TryParseExact(d, "yyyyMMdd", null, System.Globalization.DateTimeStyles.AssumeLocal, out var dt))
                    app["installedAt"] = new DateTimeOffset(dt).ToString("o");
                if (k.GetValue("EstimatedSize") is int kb && kb > 0) app["sizeBytes"] = (long)kb * 1024;
                var location = (k.GetValue("InstallLocation") as string)?.Trim('"', ' ', '\\');
                app["startsAtLogin"] = !string.IsNullOrEmpty(location) && startupCommands.Any(c => c.Contains(location, StringComparison.OrdinalIgnoreCase));
                list.Add(app);
                if (list.Count >= 5000) return list;
            }
        }
        return list;
    }

    static List<string> StartupCommands()
    {
        var cmds = new List<string>();
        foreach (var view in new[] { RegistryView.Registry64, RegistryView.Registry32 })
        {
            using var root = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, view);
            using var run = root.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Run");
            if (run is null) continue;
            cmds.AddRange(run.GetValueNames().Select(n => run.GetValue(n) as string).OfType<string>());
        }
        return cmds;
    }

    static string Trim(string s, int max) => s.Length <= max ? s : s[..max];
}
