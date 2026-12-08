# Kosh agent for Windows

.NET 8 Windows service with a command-line interface. Windows 10 and 11, x64.

## Status

**Compiled; API client tested against the server; not yet run on Windows.** On 7 December 2026, `dotnet publish -c Release` (.NET 8.0.134 SDK, cross-compiled from Linux) builds `kosh-agent.exe` (self-contained, win-x64) with 0 warnings and 0 errors. The agent's real `ApiClient` was run against a Kosh server: it enrolls with a dashboard code, reads its config, sends a report built with the same JSON node types as `Collectors.cs` (accepted, and it opened the storage and BitLocker alerts), and unenrolls, after which the token is refused. The WMI and registry collectors only run on Windows, so they still need testing on real PCs (list below). Sample payloads are also checked by `server/test/contract.test.ts`.

Not built yet: the tray app (needed for app usage time and an always-visible icon) and a signed installer.

## Build

On Windows with the .NET 8 SDK:

```powershell
cd agents\windows\KoshAgent
dotnet publish -c Release -o publish
```

From Linux or macOS, add `-p:EnableWindowsTargeting=true`. Sign `kosh-agent.exe` before you distribute it.

## Install on a PC

From an elevated PowerShell in the `publish` folder, with a code from the dashboard (Add device, Windows):

```powershell
.\install.ps1 -Code ABCD2345 -Server https://app.example.in -Name "Work laptop"
```

This copies the agent to `C:\Program Files\Kosh`, locks `C:\ProgramData\Kosh` to SYSTEM and Administrators, asks which categories to share, enrolls, sends a first report and installs the `KoshAgent` service. `kosh-agent status` shows where data goes and when the last report was sent. `.\uninstall.ps1` disconnects and removes everything.

## What it collects

| Source | Data |
| --- | --- |
| `Win32_Battery`, `root\wmi` battery classes | Charge, charging, health (full vs design capacity), cycle count |
| `Win32_LogicalDisk` | Each fixed disk's size and use |
| `Win32_OperatingSystem`, `Win32_Processor` | Memory, last boot, CPU model and load |
| `MSFT_MpComputerStatus` | Defender state, definition age, last scan |
| `SecurityCenter2\AntiVirusProduct` | Other antivirus products |
| `MSFT_NetFirewallProfile` | Firewall per profile |
| `Win32_EncryptableVolume` | BitLocker on the system drive |
| Registry | Secure Boot; installed programs from the machine-wide Uninstall keys; startup entries |
| Windows Update Agent (offline search, every 6 hours) | Pending update count |

It never reads files, browsing history, keystrokes or the screen. Programs installed only for one user (HKCU) are not listed yet.

## Test before release

- Windows 10 22H2 and Windows 11 23H2/24H2, desktop without battery and laptop with battery
- BitLocker on and off; Defender plus a third-party antivirus
- Remove the device in the dashboard: the service must stop and delete its enrollment
