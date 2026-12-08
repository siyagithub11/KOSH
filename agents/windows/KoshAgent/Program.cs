using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

namespace Kosh.Agent;

public static class Program
{
    public const string Version = "1.0.0";
    const string DefaultApi = "https://api.kosh.example";

    public static async Task<int> Main(string[] args)
    {
        var cmd = args.FirstOrDefault()?.ToLowerInvariant();
        try
        {
            return cmd switch
            {
                "enroll" => await Enroll(args.Skip(1).ToArray()),
                "status" => Status(),
                "send-now" => await SendNow(),
                "unenroll" => await Unenroll(),
                "run" or null => await RunService(args),
                _ => Usage(),
            };
        }
        catch (ApiException e)
        {
            Console.Error.WriteLine(e.Message);
            return 2;
        }
        catch (UnauthorizedAccessException)
        {
            Console.Error.WriteLine("Run this command from an administrator terminal.");
            return 3;
        }
    }

    static int Usage()
    {
        Console.WriteLine("""
            Kosh agent for Windows

              kosh-agent enroll <CODE> [--name "Work laptop"] [--server https://api.example.com]
              kosh-agent status
              kosh-agent send-now
              kosh-agent unenroll
              kosh-agent run          (used by the Windows service)
            """);
        return 1;
    }

    static async Task<int> RunService(string[] args)
    {
        var builder = Host.CreateApplicationBuilder(args);
        builder.Services.AddWindowsService(o => o.ServiceName = "Kosh Agent");
        builder.Services.AddHostedService<Worker>();
        await builder.Build().RunAsync();
        return 0;
    }

    static bool Ask(string question)
    {
        Console.Write($"{question} [Y/n] ");
        var a = Console.ReadLine()?.Trim().ToLowerInvariant();
        return a is "" or "y" or "yes" or null;
    }

    static async Task<int> Enroll(string[] args)
    {
        if (AgentState.Load() is AgentState existing)
        {
            Console.WriteLine($"This PC already reports to {existing.ReportsTo}. Run 'kosh-agent unenroll' first.");
            return 1;
        }
        var code = args.FirstOrDefault(a => !a.StartsWith("--"))?.Trim().ToUpperInvariant();
        if (code is null || code.Length != 8) return Usage();
        string Opt(string name, string fallback) { var i = Array.IndexOf(args, name); return i >= 0 && i + 1 < args.Length ? args[i + 1] : fallback; }
        var server = Opt("--server", Environment.GetEnvironmentVariable("KOSH_API_BASE") ?? DefaultApi);
        var id = Collectors.Identity();
        var name = Opt("--name", Environment.MachineName);

        Console.WriteLine("""

            Choose what this PC shares with the Kosh account that created the code.
            Device health (battery, disks, memory, Windows version) is always shared while enrolled.
            Kosh never reads files, messages, browsing history, keystrokes or the screen.

            """);
        var apps = Ask("Share the list of installed programs?");
        var security = Ask("Share security status (antivirus, firewall, BitLocker, updates)?");
        var usage = Ask("Share app usage time? (Collected once the Kosh tray app is installed.)");

        using var api = new ApiClient(server);
        var r = await api.EnrollAsync(new
        {
            code, platform = "windows", name, manufacturer = id.manufacturer, model = id.model,
            osVersion = id.os, osBuild = id.build, agentVersion = Version,
            consents = new { apps, usage, security },
        }, CancellationToken.None);

        var state = new AgentState { DeviceId = r.DeviceId, ReportsTo = r.ReportsTo, ApiBase = server };
        state.SetToken(r.DeviceToken);
        state.Save();
        Console.WriteLine($"\nConnected. This PC now reports only to {r.ReportsTo}.");
        Console.WriteLine("Not your account? Run 'kosh-agent unenroll' now.");
        await Worker.CheckInAsync(state, CancellationToken.None);
        Console.WriteLine("First report sent.");
        return 0;
    }

    static int Status()
    {
        var s = AgentState.Load();
        if (s is null) { Console.WriteLine("Not enrolled."); return 1; }
        Console.WriteLine($"Reports to:   {s.ReportsTo}");
        Console.WriteLine($"Server:       {s.ApiBase}");
        Console.WriteLine($"Sharing:      {string.Join(", ", s.Consents.Where(c => c.Value).Select(c => c.Key))}");
        Console.WriteLine($"Last report:  {s.LastReportAt?.ToLocalTime().ToString("g") ?? "none yet"}");
        if (s.LastError != null) Console.WriteLine($"Last problem: {s.LastError}");
        return 0;
    }

    static async Task<int> SendNow()
    {
        var s = AgentState.Load();
        if (s is null) { Console.WriteLine("Not enrolled."); return 1; }
        await Worker.CheckInAsync(s, CancellationToken.None);
        Console.WriteLine("Report sent.");
        return 0;
    }

    static async Task<int> Unenroll()
    {
        var s = AgentState.Load();
        if (s is null) { Console.WriteLine("Not enrolled."); return 0; }
        try { using var api = new ApiClient(s.ApiBase); await api.UnenrollAsync(s.Token, CancellationToken.None); }
        catch (Exception e) { Console.Error.WriteLine($"Could not reach the server ({e.Message}). Removing local enrollment anyway."); }
        AgentState.Delete();
        Console.WriteLine("Disconnected. This PC no longer reports to Kosh.");
        return 0;
    }
}
