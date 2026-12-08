using System.Net;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace Kosh.Agent;

/// <summary>The Windows service loop: fetch consents, collect only those categories, report, sleep.</summary>
public sealed class Worker(ILogger<Worker> log, IHostApplicationLifetime lifetime) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        var delay = TimeSpan.FromMinutes(15);
        while (!ct.IsCancellationRequested)
        {
            var state = AgentState.Load();
            if (state is null)
            {
                log.LogWarning("Not enrolled. Run 'kosh-agent enroll <code>' as an administrator.");
                lifetime.StopApplication();
                return;
            }
            try
            {
                delay = await CheckInAsync(state, ct);
            }
            catch (ApiException e) when (e.Status == HttpStatusCode.Unauthorized)
            {
                log.LogWarning("The owner removed this PC from Kosh. Forgetting enrollment and stopping.");
                AgentState.Delete();
                lifetime.StopApplication();
                return;
            }
            catch (Exception e) when (!ct.IsCancellationRequested)
            {
                state.LastError = e is ApiException ae ? ae.Message : "Could not reach the Kosh server.";
                state.Save();
                log.LogWarning(e, "Check-in failed; retrying in 5 minutes.");
                delay = TimeSpan.FromMinutes(5);
            }
            await Task.Delay(delay, ct).ContinueWith(_ => { });
        }
    }

    public static async Task<TimeSpan> CheckInAsync(AgentState state, CancellationToken ct)
    {
        using var api = new ApiClient(state.ApiBase);
        var token = state.Token;
        var cfg = await api.ConfigAsync(token, ct);
        state.Consents = cfg.Consents;
        state.ReportsTo = cfg.ReportsTo;
        if (!cfg.Paused)
        {
            await api.SendTelemetryAsync(token, BuildReport(cfg.Consents), ct);
            state.LastReportAt = DateTimeOffset.UtcNow;
        }
        state.LastError = null;
        state.Save();
        return TimeSpan.FromMinutes(Math.Clamp(cfg.CheckInMinutes, 5, 240));
    }

    public static JsonObject BuildReport(IReadOnlyDictionary<string, bool> consents)
    {
        var id = Collectors.Identity();
        var r = new JsonObject
        {
            ["collectedAt"] = DateTimeOffset.UtcNow.ToString("o"),
            ["agentVersion"] = Program.Version,
            ["osVersion"] = id.os,
            ["osBuild"] = id.build,
            ["health"] = Collectors.Health(),
        };
        if (consents.GetValueOrDefault("security")) r["security"] = Collectors.Security();
        if (consents.GetValueOrDefault("apps")) r["apps"] = Collectors.Apps();
        // App usage time on Windows needs a per-user tray process (the service runs in session 0 and
        // cannot see foreground windows). Planned for the tray app; not sent by the service.
        return r;
    }
}
