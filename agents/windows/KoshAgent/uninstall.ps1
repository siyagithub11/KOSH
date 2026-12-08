# Disconnects this PC from Kosh and removes the service. Run from an elevated PowerShell.
$ErrorActionPreference = 'Continue'
$exe = Join-Path $env:ProgramFiles 'Kosh\kosh-agent.exe'
if (Test-Path $exe) { & $exe unenroll }
Stop-Service 'KoshAgent' -ErrorAction SilentlyContinue
sc.exe delete 'KoshAgent' | Out-Null
Remove-Item -Recurse -Force (Join-Path $env:ProgramFiles 'Kosh'), (Join-Path $env:ProgramData 'Kosh') -ErrorAction SilentlyContinue
Write-Host 'Kosh agent removed.'
