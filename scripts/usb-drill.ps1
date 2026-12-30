# Restore into a fresh, isolated test database. No use of an installation manifest or DPAPI.
param(
 [Parameter(Mandatory)][ValidatePattern('^[a-z]:\\Assistant-[0-9]{13}$')][string]$Bundle,
 [Parameter(Mandatory)][ValidatePattern('^sha256:[a-f0-9]{64}$')][string]$Image
)
$ErrorActionPreference='Stop'
if(!$IsWindows -or $env:DOCKER_HOST -or $env:BUILDKIT_HOST -or $env:BUILDX_BUILDER -or
 $Host.Name -ne 'ConsoleHost' -or [Console]::IsInputRedirected -or [Console]::IsOutputRedirected -or
 $env:SESSIONNAME -ne 'Console'){throw 'Use the local Windows console with Docker Desktop.'}
. "$PSScriptRoot/recovery-media.ps1"
Assert-RecoveryVolume $Bundle.Substring(0,3)
$folder=Get-Item -LiteralPath $Bundle -Force
if(!$folder.PSIsContainer -or ($folder.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Require a regular USB folder.'}
$parts=@(Get-ChildItem -LiteralPath $Bundle -Force)
if($parts.Count -ne 3){throw 'Unexpected recovery contents. Keep the key separate.'}
foreach($file in 'recovery.jvk','receipt.jrr','snapshot.jvb'){Assert-ArchiveFile "$Bundle\$file"}
if((Get-Item -LiteralPath "$Bundle\recovery.jvk").Length -gt 8192 -or
 (Get-Item -LiteralPath "$Bundle\receipt.jrr").Length -gt 4194304){throw 'Invalid recovery metadata.'}
$endpoint=docker context inspect --format '{{.Endpoints.docker.Host}}'
if($LASTEXITCODE -or $endpoint -notin 'npipe:////./pipe/dockerDesktopLinuxEngine','npipe:////./pipe/docker_engine'){throw 'Use local Docker Desktop only.'}
$id=docker image inspect $Image --format '{{.Id}}'
if($LASTEXITCODE -or $id -cne $Image){throw 'Use a verified locally built recovery image.'}
$env:COMPOSE_DISABLE_ENV_FILE='1'
$env:HOME_DB='jarvis_home_restore_test'
$env:HOME_MODE='initialize'
$env:HOME_ARCHIVE="$Bundle\snapshot.jvb"
$env:HOME_IMAGE=$Image
$env:HOME_KIT=$env:HOME_PRIMARY=$env:HOME_COPIES=$Bundle
$env:HOME_RELAY_NET='186'
$env:HOME_WEB_NET='187'
$stack=@('compose','--project-name',('fjdrill'+[guid]::NewGuid().ToString('N')),'--file',"$PSScriptRoot\..\infra\home\compose.yaml")
$paper=Read-Host 'Enter separate paper recovery key privately' -AsSecureString
try{
 $key=([Net.NetworkCredential]::new('', $paper).Password -replace ' ','')
 if($key -cnotmatch '^[a-f0-9]{64}$'){throw 'Invalid recovery key format.'}
 $body=@{escrow=$key;capsule=[IO.File]::ReadAllText("$Bundle\recovery.jvk");receipt=[IO.File]::ReadAllText("$Bundle\receipt.jrr")}
 try{
  docker @stack up -d --wait db
  if($LASTEXITCODE){throw 'Fresh isolated database failed.'}
  $logs=@(($body | ConvertTo-Json -Compress) | docker @stack run --rm -T --no-deps drill)
  if($LASTEXITCODE -or 'security.restore_verified' -cnotin $logs -or 'security.reconciled_locked_restore' -cnotin $logs){throw 'Recovery not proven. Keep all copies.'}
 }finally{
  docker @stack stop -t 60 db
  if($LASTEXITCODE){throw 'Confirm recovery database stopped.'}
 }
 Write-Output 'Verified locked USB snapshot in a new database. Check later deletions separately. No account unlocked.'
}finally{
 $paper.Dispose()
 $body=$null
 $key=$null
}
