using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Kosh.Agent;

/// <summary>
/// Enrollment state in %ProgramData%\Kosh\agent.json. The device token is protected with DPAPI
/// (machine scope) so it is unreadable if the file is copied to another computer. The folder is
/// created with an ACL limited to SYSTEM and Administrators by the installer.
/// </summary>
public sealed class AgentState
{
    public string DeviceId { get; set; } = "";
    public string ProtectedToken { get; set; } = "";
    public string ReportsTo { get; set; } = "";
    public string ApiBase { get; set; } = "";
    public DateTimeOffset? LastReportAt { get; set; }
    public string? LastError { get; set; }
    public Dictionary<string, bool> Consents { get; set; } = new();

    public static string Folder => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Kosh");
    static string FilePath => Path.Combine(Folder, "agent.json");
    static readonly byte[] Entropy = Encoding.UTF8.GetBytes("kosh-agent-v1");

    public string Token => Encoding.UTF8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(ProtectedToken), Entropy, DataProtectionScope.LocalMachine));

    public void SetToken(string token) =>
        ProtectedToken = Convert.ToBase64String(ProtectedData.Protect(Encoding.UTF8.GetBytes(token), Entropy, DataProtectionScope.LocalMachine));

    public static AgentState? Load()
    {
        if (!File.Exists(FilePath)) return null;
        return JsonSerializer.Deserialize<AgentState>(File.ReadAllText(FilePath));
    }

    public void Save()
    {
        Directory.CreateDirectory(Folder);
        var tmp = FilePath + ".tmp";
        File.WriteAllText(tmp, JsonSerializer.Serialize(this, new JsonSerializerOptions { WriteIndented = true }));
        File.Move(tmp, FilePath, overwrite: true);
    }

    public static void Delete()
    {
        if (File.Exists(FilePath)) File.Delete(FilePath);
    }
}
