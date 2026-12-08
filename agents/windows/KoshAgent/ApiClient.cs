using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace Kosh.Agent;

public sealed class ApiException(HttpStatusCode status, string code, string message) : Exception(message)
{
    public HttpStatusCode Status { get; } = status;
    public string Code { get; } = code;
}

public sealed record EnrollResult(string DeviceId, string DeviceToken, string ReportsTo, int CheckInMinutes);
public sealed record AgentConfig(bool Paused, Dictionary<string, bool> Consents, string ReportsTo, int CheckInMinutes);

/// <summary>Client for the Kosh agent API (docs/API.md, "Agent API").</summary>
public sealed class ApiClient : IDisposable
{
    readonly HttpClient http;
    static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public ApiClient(string apiBase)
    {
        if (!apiBase.StartsWith("https://", StringComparison.OrdinalIgnoreCase) && !apiBase.StartsWith("http://localhost", StringComparison.OrdinalIgnoreCase) && !apiBase.StartsWith("http://127.0.0.1"))
            throw new ArgumentException("The Kosh server address must use https.");
        http = new HttpClient { BaseAddress = new Uri(apiBase.TrimEnd('/') + "/"), Timeout = TimeSpan.FromSeconds(60) };
        http.DefaultRequestHeaders.UserAgent.ParseAdd($"Kosh-Windows/{Program.Version}");
    }

    public async Task<EnrollResult> EnrollAsync(object body, CancellationToken ct) =>
        (await SendAsync<EnrollResult>(HttpMethod.Post, "api/v1/agent/enroll", body, null, ct))!;

    public async Task<AgentConfig> ConfigAsync(string token, CancellationToken ct) =>
        (await SendAsync<AgentConfig>(HttpMethod.Get, "api/v1/agent/config", null, token, ct))!;

    public Task<JsonObject?> SendTelemetryAsync(string token, JsonObject report, CancellationToken ct) =>
        SendAsync<JsonObject>(HttpMethod.Post, "api/v1/agent/telemetry", report, token, ct);

    public Task UnenrollAsync(string token, CancellationToken ct) =>
        SendAsync<JsonObject>(HttpMethod.Post, "api/v1/agent/unenroll", new { }, token, ct);

    async Task<T?> SendAsync<T>(HttpMethod method, string path, object? body, string? token, CancellationToken ct)
    {
        using var req = new HttpRequestMessage(method, path);
        if (token != null) req.Headers.Authorization = new("Bearer", token);
        if (body != null) req.Content = JsonContent.Create(body, body.GetType(), options: Json);
        using var res = await http.SendAsync(req, ct);
        var text = await res.Content.ReadAsStringAsync(ct);
        if (!res.IsSuccessStatusCode)
        {
            string code = $"http_{(int)res.StatusCode}", message = $"Request failed ({(int)res.StatusCode}).";
            try
            {
                var err = JsonNode.Parse(text)?["error"];
                code = err?["code"]?.GetValue<string>() ?? code;
                message = err?["message"]?.GetValue<string>() ?? message;
            }
            catch (JsonException) { }
            throw new ApiException(res.StatusCode, code, message);
        }
        return string.IsNullOrWhiteSpace(text) ? default : JsonSerializer.Deserialize<T>(text, Json);
    }

    public void Dispose() => http.Dispose();
}
