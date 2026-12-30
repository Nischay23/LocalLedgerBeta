#requires -Version 7.2
param([switch]$CheckOnly,[switch]$Offline)
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
$env:COMPOSE_DISABLE_ENV_FILE='1'
$env:NEXT_TELEMETRY_DISABLED='1'
if(!$IsWindows -or $env:DOCKER_HOST -or $env:BUILDKIT_HOST -or $env:BUILDX_BUILDER -or $env:NODE_OPTIONS -or $env:NODE_TLS_REJECT_UNAUTHORIZED -or $env:DEBUG -or $env:PWDEBUG){throw 'Use a clean Windows shell and local Docker Desktop.'}
function Invoke-Checked([string]$File,[string[]]$Arguments){
 & $File @Arguments
 if($LASTEXITCODE -ne 0){throw "Setup stopped during $File. Preserve any existing profile and backups."}
}
function Invoke-BetaStep([string]$Step,[string[]]$Options=@()){
 Invoke-Checked "$PSHOME\pwsh.exe" (@('-NoProfile','-File','scripts/home.ps1','-Instance','personal','-Action',$Step)+$Options)
}
Write-Host @'
Local Ledger Beta
For one Windows user. No professional security audit. Not financial advice.
No investment suggestions or order execution. No app tracking or cloud AI.
Financial records stay on this PC. Anyone using your unlocked Windows session
may access them. Protect your Windows login. We recommend drive encryption
and an encrypted backup stored separately. Neither is an installation requirement.
The mirrored encrypted backup made here may be lost along with this PC.
'@
$node=(Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
$pm=(Get-Command pnpm -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
if((& $node --version) -notmatch '^v24\.'){throw 'Use Node.js 24 LTS.'}
if((& $pm --version) -notmatch '^10\.'){throw 'Use pnpm 10.'}
$endpoint=docker context inspect --format '{{.Endpoints.docker.Host}}'
if($LASTEXITCODE -or $endpoint -notin 'npipe:////./pipe/dockerDesktopLinuxEngine','npipe:////./pipe/docker_engine'){throw 'Use local Docker Desktop.'}
$version=docker version --format '{{.Server.Version}}'
if($LASTEXITCODE -or [int]($version.Split('.')[0]) -lt 28 -or (docker info --format '{{.OSType}}') -ne 'linux'){throw 'Start Docker Desktop with Linux containers, Engine 28 or later.'}
$base=Join-Path $env:LOCALAPPDATA 'LocalLedgerBeta'
$profileRoot=Join-Path $base 'desktop\personal'
$mirror=Join-Path $base 'backup-mirror'
$shortcut=Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'Local Ledger Beta.lnk'
$existing=(Test-Path -LiteralPath $profileRoot) -or (Test-Path -LiteralPath $mirror) -or (Test-Path -LiteralPath $shortcut)
$port=[Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port -contains 8443
$redis=(Select-String -Path infra/home/cache.yaml -Pattern '^    image: (redis@sha256:[a-f0-9]{64})$').Matches.Groups[1].Value
if(!$redis){throw 'Missing cache pin.'}
if($CheckOnly){
 Write-Output "Tool checks passed. Existing profile or shortcut: $existing. Port 8443 occupied: $port. No changes."
 return
}
if($existing -or $port){throw 'Existing profile, shortcut or service. Do not overwrite. Use a clean setup.'}
if(Get-ScheduledTask -TaskName 'LedgerBeta-personal-*' -ErrorAction SilentlyContinue){throw 'Previous tasks exist. Check earlier setup.'}
Write-Host 'Setup creates a Windows-user certificate, trusts its local issuer for your user, adds one Edge selection rule for https://localhost:8443, and creates startup and backup tasks. Edge may show a managed label.'
if(!$Offline){Write-Host 'Installation requires package downloads from the npm registry and base images from Docker Hub and Microsoft. These providers can see your IP and requested packages. Docker Desktop has separate terms. No records are sent.'}
if((Read-Host 'Type INSTALL to agree and start, or press Enter to exit') -cne 'INSTALL'){return}
$packages=@('install','--frozen-lockfile','--ignore-scripts')
if($Offline){$packages+='--offline'}
Invoke-Checked $pm $packages
Invoke-Checked $pm @('db:generate')
foreach($image in 'postgres:17','mcr.microsoft.com/playwright:v1.62.1-noble',$redis){
 docker image inspect $image --format '{{.Id}}' 2>$null | Out-Null
 if($LASTEXITCODE){
  if($Offline){throw 'Required container image not cached.'}
  Invoke-Checked 'docker' @('pull',$image)
 }
}
Invoke-BetaStep Build
$candidate=docker image inspect finance-beta:synthetic --format '{{.Id}}'
if($LASTEXITCODE -or $candidate -cnotmatch '^sha256:[a-f0-9]{64}$'){throw 'Missing local build'}
# No personal profile is opened by the synthetic rehearsal.
Invoke-Checked "$PSHOME\pwsh.exe" @('-NoProfile','-File','scripts/owner-rehearsal.ps1','-CandidateImage',$candidate)
Invoke-BetaStep Install @('-PersonalDesktop','-Copies',$mirror)
Invoke-BetaStep Verify
Invoke-BetaStep Backup
Invoke-BetaStep Drill
Invoke-Checked "$PSHOME\pwsh.exe" @('-NoProfile','-File','scripts/desktop-trust.ps1','-Action','Install')
Invoke-BetaStep Open @('-Preview')
Invoke-BetaStep Schedule
Invoke-BetaStep Shortcut
Write-Host 'Open Connections & Settings to review and start personal records. Your workspace is empty. Your first save is your choice.'
Invoke-BetaStep Open
