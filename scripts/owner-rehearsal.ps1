# Synthetic only. Two fresh Docker projects, no relay, no connection to the owner's database.
param(
 [ValidateRange(1,253)][int]$NetworkIndex=186,
 [ValidateSet('home','records','personal')][string]$Instance='home',
 [ValidatePattern('^sha256:[a-f0-9]{64}$')][string]$CandidateImage
)
$ErrorActionPreference='Stop'
if(!$IsWindows -or $env:DOCKER_HOST -or $env:BUILDKIT_HOST -or $env:BUILDX_BUILDER){throw 'Use local Docker Desktop in Windows PowerShell 7'}
Set-Location (Split-Path $PSScriptRoot)
$endpoint=docker context inspect --format '{{.Endpoints.docker.Host}}'
if($LASTEXITCODE -or $endpoint -notin 'npipe:////./pipe/dockerDesktopLinuxEngine','npipe:////./pipe/docker_engine'){throw 'Local Docker only'}
if($CandidateImage){
 $image=docker image inspect $CandidateImage --format '{{.Id}}'
 if($LASTEXITCODE -or $image -cne $CandidateImage){throw 'Verify the local candidate image'}
}else{
 # Read only the installed image pin and schema. Never mount a personal path.
 $state=Get-Content -Raw -LiteralPath "$env:LOCALAPPDATA\LocalLedgerBeta\desktop\$Instance\installation.json" | ConvertFrom-Json
 $schema=(Get-ChildItem prisma/migrations/*/migration.sql | Sort-Object FullName | Get-FileHash).Hash -join ':'
 if($state.image -cnotmatch '^sha256:[a-f0-9]{64}$' -or $state.schema -ne $schema){throw 'Review the installed build and migration set'}
 $image=$state.image
}
$id=[guid]::NewGuid().ToString('N')
$project='fjrehearse'+$id
$path=Join-Path $env:LOCALAPPDATA "LocalLedgerBeta\synthetic\$id"
New-Item -ItemType Directory -Path $path | Out-Null
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
icacls $path /inheritance:r /grant:r "*$($sid):(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' | Out-Null
if($LASTEXITCODE){throw 'Synthetic kit permissions failed'}
$env:HOME_KIT="$path\kit"
$env:HOME_PRIMARY="$path\archives"
$env:HOME_COPIES="$path\copies"
$env:HOME_ARCHIVE="$path\unused.jvb"
New-Item -ItemType Directory -Path $env:HOME_KIT,$env:HOME_PRIMARY,$env:HOME_COPIES | Out-Null
$env:COMPOSE_DISABLE_ENV_FILE='1'
$env:HOME_DB='jarvis_home'
$env:HOME_MODE='initialize'
$env:HOME_IMAGE=$image
$env:HOME_RELAY_NET="$NetworkIndex"
$env:HOME_WEB_NET="$($NetworkIndex+1)"
function New-RehearsalSecret { [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant() }
$pin=New-RehearsalSecret
$password=New-RehearsalSecret
$escrow=New-RehearsalSecret
function Invoke-RehearsalStack {
 docker compose --project-name $project -f infra/home/compose.yaml -f infra/home/rehearsal.yaml @args
 if($LASTEXITCODE){throw 'Synthetic service failed'}
}
function Invoke-RehearsalJob($Service,$InputValue,[string[]]$Command=@()){
 $InputValue | docker compose --project-name $project -f infra/home/compose.yaml -f infra/home/rehearsal.yaml run --rm -T --no-deps $Service @Command
 if($LASTEXITCODE){throw "Rehearsal failed at $Service"}
}
function Assert-Snapshot($Restored) {
 $sql=@'
 SELECT (SELECT count(*)=1 FROM "PlanningBook" WHERE payload ? 'wrapped' AND payload ? 'body')
 AND (SELECT count(*)=1 FROM "ImportBatch" WHERE original ? 'wrapped' AND original ? 'body' AND payload ? 'wrapped' AND attempts=2)
 AND NOT EXISTS (SELECT FROM "Session")
 AND NOT EXISTS (SELECT FROM "ConnectorBook")
'@
 if($Restored){ $sql+=' AND (SELECT count(*)=1 FROM "User" WHERE "passwordHash"=''locked'')' }
 $result=Invoke-RehearsalStack exec -T db psql -XAt -d $env:HOME_DB -v ON_ERROR_STOP=1 -c $sql
 if($result -cne 't'){throw 'Snapshot metadata verification failed'}
}
Write-Output "Synthetic run $id"
try{
 Invoke-RehearsalJob init (@{pin=$pin;escrow=$escrow;tail=''}|ConvertTo-Json -Compress)
 Invoke-RehearsalStack up -d --wait db
 Invoke-RehearsalJob admin $password @('home/operate.mjs','create')
 Invoke-RehearsalStack up -d --wait web
 $kit=$env:HOME_KIT
 $probe=@{ca=[IO.File]::ReadAllText("$kit\home.crt");pfx=[Convert]::ToBase64String([IO.File]::ReadAllBytes("$kit\owner.p12"));pin=$pin;password=$password}
 Invoke-RehearsalJob review ($probe|ConvertTo-Json -Compress)
 Assert-Snapshot $false
 . "$PSScriptRoot/recovery-media.ps1"
 $logs=@(Invoke-RehearsalStack run --rm -T --no-deps admin home/operate.mjs backup)
 $verified=Get-JustVerifiedArchive $logs @() $env:HOME_PRIMARY $env:HOME_COPIES
 if($CandidateImage -and !(Test-Path -LiteralPath "$env:HOME_COPIES\$verified.jrr")){throw 'Expected authenticated receipt'}
 $archives=@(Get-ChildItem -LiteralPath $env:HOME_COPIES -Filter '*.jvb' -File)
 if($archives.Count -ne 1 -or (Get-FileHash $archives[0].FullName).Hash -ne (Get-FileHash "$env:HOME_PRIMARY\$($archives[0].Name)").Hash){throw 'Expected one verified synthetic copy'}
 $env:HOME_ARCHIVE=$archives[0].FullName
 $recovery=@{escrow=$escrow;capsule=[IO.File]::ReadAllText("$kit\recovery.jvk")}|ConvertTo-Json -Compress
 if(Test-Path -LiteralPath "$env:HOME_ARCHIVE.jrr"){
   $recovery=@{escrow=$escrow;capsule=[IO.File]::ReadAllText("$kit\recovery.jvk");receipt=[IO.File]::ReadAllText("$env:HOME_ARCHIVE.jrr")}|ConvertTo-Json -Compress
 }
}finally{Invoke-RehearsalStack stop -t 60 web db}
$project='fjrecover'+$id
$env:HOME_DB='jarvis_home_restore_test'
try {
 Invoke-RehearsalStack up -d --wait db
 if($CandidateImage){
   $invalid=$recovery | ConvertFrom-Json
   $receipt=$invalid.receipt | ConvertFrom-Json
   $receipt.body='invalid'
   $invalid.receipt=$receipt | ConvertTo-Json -Compress
   $failure=@(($invalid | ConvertTo-Json -Compress) | docker compose --project-name $project -f infra/home/compose.yaml -f infra/home/rehearsal.yaml run --rm -T --no-deps drill 2>&1)
   if(!$LASTEXITCODE -or 'security.archive_failed' -cnotin @($failure|ForEach-Object {$_.ToString()})){throw 'Expected a rejected receipt'}
   $empty=Invoke-RehearsalStack exec -T db psql -XAt -d $env:HOME_DB -v ON_ERROR_STOP=1 -c 'SELECT NOT EXISTS (SELECT FROM "User") AND NOT EXISTS (SELECT FROM "Workspace")'
   if($empty -cne 't'){throw 'Rejected restore changed the target'}
   Write-Output 'Tampered receipt refused on empty recovery target.'
 }
 $evidence=@(Invoke-RehearsalJob drill $recovery)
 if('security.restore_verified' -cnotin $evidence -or ($CandidateImage -and 'security.reconciled_locked_restore' -cnotin $evidence)){throw 'Recovery evidence missing'}
 Write-Output $evidence
 Assert-Snapshot $true
 Write-Output 'Verified restored encrypted plan, bank original, duplicate count, locked login and absent sessions.'
}finally{Invoke-RehearsalStack stop -t 60 db}
