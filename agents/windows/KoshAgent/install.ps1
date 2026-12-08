# Installs the Kosh agent as a Windows service. Run from an elevated PowerShell in the publish folder.
# Usage: .\install.ps1 -Code ABCD2345 -Server https://api.example.com [-Name "Work laptop"]
param(
  [Parameter(Mandatory = $true)][string]$Code,
  [Parameter(Mandatory = $true)][string]$Server,
  [string]$Name = $env:COMPUTERNAME
)
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:ProgramFiles 'Kosh'
$data = Join-Path $env:ProgramData 'Kosh'
New-Item -ItemType Directory -Force -Path $dir, $data | Out-Null
Copy-Item -Path (Join-Path $PSScriptRoot 'kosh-agent.exe') -Destination $dir -Force

# Only SYSTEM and Administrators may read the enrollment file.
icacls $data /inheritance:r /grant:r 'SYSTEM:(OI)(CI)F' 'Administrators:(OI)(CI)F' | Out-Null

& (Join-Path $dir 'kosh-agent.exe') enroll $Code --server $Server --name $Name
if ($LASTEXITCODE -ne 0) { throw "Enrollment failed." }

sc.exe create 'KoshAgent' binPath= "`"$dir\kosh-agent.exe`" run" start= delayed-auto DisplayName= 'Kosh Agent' | Out-Null
sc.exe description 'KoshAgent' 'Reports device health to the Kosh account that enrolled this PC.' | Out-Null
Start-Service 'KoshAgent'
Write-Host 'Kosh agent installed and running. Check with: kosh-agent status'
