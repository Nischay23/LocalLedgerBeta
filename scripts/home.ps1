# Run in a fresh PowerShell 7 process on Windows. No dotenv or credential arguments.
param(
 [Parameter(Mandatory)][ValidateSet('Build','Install','Upgrade','Rollback','Start','Stop','Status','Verify','Backup','Drill','Schedule','Hourly','Enroll','Serve','Unserve','Login','Certificate','PhoneCertificate','SaveRecovery','ShowRecoveryKey','Open','Shortcut','Launch','Readiness')][string]$Action,
 [string]$Copies, [string]$RecoveryDrive, [switch]$Tailnet, [switch]$Preview,
 [switch]$PersonalDesktop, [switch]$OpenHoldings,
 [ValidatePattern('^[a-z][a-z0-9-]{0,23}$')][string]$ReplaceShortcutFrom,
 [ValidateRange(1,253)][int]$NetworkIndex=80,
 [ValidatePattern('^[a-z][a-z0-9-]{0,23}$')][string]$Instance='home'
)
$ErrorActionPreference='Stop'
if($Tailnet -or $Action -in 'Serve','Unserve','Enroll','PhoneCertificate'){throw 'This beta is local only.'}
if (!$IsWindows) { throw 'Use Windows PowerShell 7' }
. "$PSScriptRoot/recovery-media.ps1"
if($OpenHoldings -and ($Instance -cne 'personal' -or $Action -ne 'Open' -or $Preview)){throw 'OpenHoldings requires the local personal Open action.'}
if($PersonalDesktop -and ($Action -ne 'Install' -or $Instance -cnotin 'records','personal' -or $Tailnet)){throw 'PersonalDesktop requires a new local records or personal installation.'}
if($ReplaceShortcutFrom -and ($Action -ne 'Shortcut' -or $ReplaceShortcutFrom -eq $Instance)){throw 'Specify the previous instance only when switching the desktop shortcut.'}
Set-Location (Split-Path $PSScriptRoot)
$env:COMPOSE_DISABLE_ENV_FILE='1'
if($Action -in 'Build','Install','Upgrade','Rollback','Start','Stop','Status','Backup','Verify','Drill','Hourly','Serve','Enroll','Readiness'){
 if($env:DOCKER_HOST -or $env:BUILDKIT_HOST -or $env:BUILDX_BUILDER){throw 'Remove remote Docker overrides first'}
 $endpoint=docker context inspect --format '{{.Endpoints.docker.Host}}'
 if($LASTEXITCODE -or $endpoint -notin 'npipe:////./pipe/dockerDesktopLinuxEngine','npipe:////./pipe/docker_engine'){throw 'Use Docker Desktop local Linux containers only'}
}
$root=Join-Path $env:LOCALAPPDATA "LocalLedgerBeta\desktop\$Instance"
$env:HOME_KIT="$root\kit"
$env:HOME_PRIMARY="$root\backups"
$env:HOME_DB='jarvis_home'
$env:HOME_RELAY_NET="$NetworkIndex"
$env:HOME_WEB_NET="$($NetworkIndex+1)"
$env:HOME_MODE='normal'
$env:HOME_ARCHIVE="$root\unused.jvb"
$env:HOME_IMAGE='finance-beta:synthetic'
$manifest="$root\installation.json"
function New-Value { [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLowerInvariant() }
function Save-Value($Name,$Value) {
 $secret=ConvertTo-SecureString $Value -AsPlainText -Force
 $secret | ConvertFrom-SecureString | Set-Content -LiteralPath "$root\$Name.dpapi" -NoNewline
}
function Read-Value($Name) {
 $secure=Get-Content -Raw -LiteralPath "$root\$Name.dpapi" | ConvertTo-SecureString
 [Net.NetworkCredential]::new('', $secure).Password
}
$overlay=@()
function Invoke-Stack {
 docker compose --project-name $project --file infra/home/compose.yaml @overlay @args
 if ($LASTEXITCODE) { throw "Home operation failed ($Action)" }
}
function Send-Operation($Value,$Service,$Command) {
 $params=if($Command){@('home/operate.mjs',$Command)}else{@()}
 $Value | docker compose --project-name $project --file infra/home/compose.yaml run --rm -T --no-deps $Service @params
 if ($LASTEXITCODE) { throw "Private operation failed ($Service)" }
}
function Get-TailHost {
 $status=tailscale status --json | ConvertFrom-Json
 if($LASTEXITCODE -or $status.BackendState -ne 'Running'){throw 'Sign in to the approved personal tailnet first'}
 $dns=$status.Self.DNSName.TrimEnd('.').ToLowerInvariant()
 if($dns -cnotmatch '^[a-z0-9][a-z0-9-]{0,62}\.[a-z0-9][a-z0-9-]{0,62}\.ts\.net$'){throw 'Missing MagicDNS device name'}
 $dns
}
function Get-Schema {
 (Get-ChildItem prisma/migrations/*/migration.sql | Sort-Object FullName | Get-FileHash).Hash -join ':'
}
if($Action -eq 'Build'){
 # Containerd can lose a single-tag image index on retag, even with running containers.
 $prior=docker image ls --no-trunc --quiet --filter "reference=$env:HOME_IMAGE"
 if($LASTEXITCODE){throw 'Cannot check current image'}
 if($prior){
   if($prior -cnotmatch '^sha256:[a-f0-9]{64}$'){throw 'Unexpected previous image'}
   docker image tag $prior ("finance-beta:retained-"+$prior.Substring(7,16))
   if($LASTEXITCODE){throw 'Cannot retain previous build'}
 }
 pnpm build
 if($LASTEXITCODE){throw 'Build failed'}
 $stage=[guid]::NewGuid().ToString('N')
 New-Item -ItemType Directory -Force out/tls | Out-Null
 node infra/stage-runtime.mjs $stage
 if($LASTEXITCODE){throw 'Staging failed'}
 docker build --network none --pull=false --build-arg BASE=mcr.microsoft.com/playwright:v1.62.1-noble -f infra/home/Dockerfile -t $env:HOME_IMAGE "out/tls/$stage"
 if($LASTEXITCODE){throw 'Image build failed'}
 return
}
if($Action -eq 'Install'){
 $version=docker version --format '{{.Server.Version}}'
 if($LASTEXITCODE -or [int]($version.Split('.')[0]) -lt 28){throw 'Docker Engine 28 or later is required'}
 if(Test-Path -LiteralPath $root){throw 'Existing installation or partial setup. Never overwrite it.'}
 if(!$Copies -or $Copies -notmatch '^[a-z]:\\'){throw 'Specify a new absolute local -Copies directory'}
 $dest=[IO.Path]::GetFullPath($Copies).TrimEnd('\')
 if((Test-Path -LiteralPath $dest) -or $dest.StartsWith($root,[StringComparison]::OrdinalIgnoreCase) -or $dest.StartsWith($PWD.Path,[StringComparison]::OrdinalIgnoreCase)){throw 'Choose a fresh separate directory outside the repository and private profile'}
 $tail=if($Tailnet){Get-TailHost}else{''}
 $image=docker image inspect $env:HOME_IMAGE --format '{{.Id}}'
 if($LASTEXITCODE -or $image -notmatch '^sha256:[a-f0-9]{64}$'){throw 'Run Build first'}
 docker image inspect postgres:17 | Out-Null
 if($LASTEXITCODE){throw 'Preload PostgreSQL first'}
 if($PersonalDesktop){
   $cacheImage=(Select-String -Path infra/home/cache.yaml -Pattern '^    image: (redis@sha256:[a-f0-9]{64})$').Matches.Groups[1].Value
   if(!$cacheImage){throw 'Review local cache image pin'}
   docker image inspect $cacheImage | Out-Null
   if($LASTEXITCODE){throw 'Preload the pinned Redis cache first'}
 }
 if(Get-NetTCPConnection -State Listen -LocalPort 8443 -ErrorAction SilentlyContinue){throw 'Port 8443 is occupied'}
 $project='fjhome'+[guid]::NewGuid().ToString('N')
 New-Item -ItemType Directory -Path $root | Out-Null
 $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
 icacls $root /inheritance:r /grant:r "*$($sid):(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' | Out-Null
 if($LASTEXITCODE){throw 'Private profile permissions failed'}
 New-Item -ItemType Directory -Path $env:HOME_KIT,$env:HOME_PRIMARY,$dest | Out-Null
 if($PersonalDesktop){
   icacls $dest /inheritance:r /grant:r "*$($sid):(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' | Out-Null
   if($LASTEXITCODE){throw 'Private mirror permissions failed'}
 }
 $env:HOME_COPIES=$dest
 $env:HOME_IMAGE=$image
 $env:HOME_MODE='initialize'
 foreach($name in 'pin','password','escrow'){ Save-Value $name (New-Value) }
 $state=@{project=$project;copies=$dest;image=$image;tail=$tail;schema=(Get-Schema);network=$NetworkIndex;deviceKit=2}
 if($PersonalDesktop){$state.desktopOwner=$true;$state.cache=$true}
 $state | ConvertTo-Json | Set-Content "$root\pending.json"
 $setup=@{tail=$tail;pin=(Read-Value pin);escrow=(Read-Value escrow)}
 if($tail){Save-Value phone (New-Value);$setup.phonePin=Read-Value phone}
 Send-Operation ($setup|ConvertTo-Json -Compress) init
 Invoke-Stack up -d --wait db
 Send-Operation (Read-Value password) admin create
 $state | ConvertTo-Json | Set-Content $manifest
 $Action='Start'
}
$config=Get-Content -Raw -LiteralPath $manifest | ConvertFrom-Json
$project=$config.project
if($project -cnotmatch '^fjhome[a-f0-9]{32}$'){throw 'Unexpected project'}
$env:HOME_IMAGE=$config.image
$index=[int]($config.network ?? 78)
if($index -lt 1 -or $index -gt 253){throw 'Invalid Docker network index'}
$env:HOME_RELAY_NET="$index"
$env:HOME_WEB_NET="$($index+1)"
$env:HOME_COPIES=$config.copies
$kit=$env:HOME_KIT
$pinName="pin"
if($Action -eq 'Enroll'){
 if($config.deviceKit -ne 2 -or $config.tail -or $config.schema -ne (Get-Schema)){throw 'Requires a local-only 11.2 installation with matching schema'}
 $tail=Get-TailHost
 if(Test-Path -LiteralPath "$kit\remote"){throw 'Existing or partial enrolment. Inspect before retrying.'}
 if(Invoke-Stack ps -q --status running){throw 'Stop this instance before rotating device certificates'}
 docker volume inspect "$($project)_web" | Out-Null
 if($LASTEXITCODE){throw 'Missing web credentials'}
 New-Item -ItemType Directory -Path "$kit\remote" | Out-Null
 foreach($name in 'remotePin','phone'){Save-Value $name (New-Value)}
 $setup=@{tail=$tail;pin=(Read-Value remotePin);phonePin=(Read-Value phone)}
 Send-Operation ($setup|ConvertTo-Json -Compress) enroll
 $config.tail=$tail
 $config | ConvertTo-Json | Set-Content "$root\enrolled.json"
 Write-Output 'New certificates are in kit\remote. Import the new authority and device-specific certificates before Serve.'
 return
}
if(Test-Path -LiteralPath "$root\enrolled.json"){
 $config=Get-Content -Raw -LiteralPath "$root\enrolled.json"|ConvertFrom-Json
 if($config.project -ne $project){throw 'Mismatched device profile'}
 $kit="$kit\remote"
 $pinName="remotePin"
}
$desktopOwner=($Instance -ceq 'home' -or ($Instance -cin 'records','personal' -and $config.desktopOwner -is [bool] -and $config.desktopOwner)) -and $config.deviceKit -eq 2 -and !$config.tail -and $pinName -ceq 'pin'
if($Action -eq 'Shortcut'){
 if(!$desktopOwner){throw 'Desktop shortcut requires an approved local owner kit.'}
 $shortcut=Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'Local Ledger Beta.lnk'
 $link=(New-Object -ComObject WScript.Shell).CreateShortcut($shortcut)
 $prefix='-NoProfile -NonInteractive -WindowStyle Hidden -File "'+$PSCommandPath+'" -Instance '
 if(Test-Path -LiteralPath $shortcut){
   if(!$ReplaceShortcutFrom -or ((Get-Item -LiteralPath $shortcut).Attributes -band [IO.FileAttributes]::ReparsePoint) -or
      $link.TargetPath -ne "$PSHOME\pwsh.exe" -or $link.WorkingDirectory -ne $PWD.Path -or
      $link.Arguments -cne ($prefix+$ReplaceShortcutFrom+' -Action Launch')){throw 'Unexpected shortcut left untouched.'}
   Copy-Item -LiteralPath $shortcut -Destination "$root\previous-$ReplaceShortcutFrom-$([guid]::NewGuid().ToString('N')).lnk"
 }elseif($ReplaceShortcutFrom){throw 'Expected shortcut not found.'}
 $link.TargetPath="$PSHOME\pwsh.exe"
 $link.Arguments=$prefix+$Instance+' -Action Launch'
 $link.WorkingDirectory=$PWD.Path
 $link.Description='Open Local Ledger Beta on this PC'
 $link.IconLocation="${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe,0"
 $link.Save()
 Write-Output 'Created Local Ledger Beta on the Windows desktop.'
 return
}
if($Action -eq 'Launch'){
 try {
   if(!$desktopOwner){throw 'Unexpected desktop profile'}
   if(!(Get-NetTCPConnection -State Listen -LocalPort 8443 -ErrorAction SilentlyContinue)){
     & "$PSHOME\pwsh.exe" -NoProfile -NonInteractive -File $PSCommandPath -Instance $Instance -Action Start
     if($LASTEXITCODE){throw 'Startup failed'}
   }
   & "$PSHOME\pwsh.exe" -NoProfile -NonInteractive -File $PSCommandPath -Instance $Instance -Action Open
   if($LASTEXITCODE){throw 'Open failed'}
 } catch {
   (New-Object -ComObject WScript.Shell).Popup('Check Docker Desktop and the private home installation, then run Verify before retrying.',0,'Local Ledger Beta',48) | Out-Null
   exit 1
 }
 return
}
if($Action -eq 'Open'){
 if($env:NODE_TLS_REJECT_UNAUTHORIZED -eq '0' -or $env:NODE_OPTIONS -or $env:NODE_DEBUG -or $env:DEBUG -or $env:PWDEBUG -or $env:SSLKEYLOGFILE){throw 'Use a clean PowerShell session without debugging or TLS overrides.'}
 $env:NODE_EXTRA_CA_CERTS="$kit\home.crt"
 $env:JARVIS_OWNER_CERT="$kit\owner.p12"
 if($OpenHoldings -and !$desktopOwner){throw 'A verified desktop owner is required.'}
 $mode=if($Preview){'check'}elseif($OpenHoldings){'holdings'}else{'open'}
 $credentials=@{pin=(Read-Value $pinName)}
 if($desktopOwner -and $Instance -ceq 'personal'){
   & "$PSScriptRoot/desktop-trust.ps1" -Action Verify
   $credentials.native=$true
 }
 if($desktopOwner){$credentials.password=Read-Value password}
 try { $credentials | ConvertTo-Json -Compress | node scripts/open-home.mjs $mode }
 finally { $credentials.Clear() }
 if($LASTEXITCODE){throw 'Private Edge launch failed. Run Verify and check the certificate dates.'}
 return
}
if($Action -in 'Login','Certificate','PhoneCertificate'){
 $name=if($Action -eq 'Login'){'password'}elseif($Action -eq 'PhoneCertificate'){'phone'}else{$pinName}
 Set-Clipboard -Value (Read-Value $name)
 Write-Output 'Paste once locally within 30 seconds. Clipboard history and sync must be disabled.'
 Start-Sleep 30
 if((Get-Clipboard -Raw) -eq (Read-Value $name)){Set-Clipboard -Value ''}
 return
}
if($Action -eq 'ShowRecoveryKey'){
 if($Host.Name -ne 'ConsoleHost' -or [Console]::IsInputRedirected -or [Console]::IsOutputRedirected -or $env:SESSIONNAME -ne 'Console'){throw 'Use the local interactive Windows console only.'}
 if((Read-Host 'With screen sharing and recording off, type PAPER to transcribe the recovery key privately') -cne 'PAPER'){throw 'Cancelled'}
 Add-Type -AssemblyName System.Windows.Forms
 $form=[Windows.Forms.Form]::new()
 $timer=[Windows.Forms.Timer]::new()
 try{
  $form.Text='Write on paper. Keep apart from the USB. Closes after 90 seconds.'
  $form.Width=650; $form.Height=190; $form.StartPosition='CenterScreen'
  $label=[Windows.Forms.Label]::new()
  $label.Dock='Fill';$label.Font=[Drawing.Font]::new('Consolas',18)
  $label.Text=((Read-Value escrow) -split '(.{8})' | Where-Object {$_}) -join ' '
  $form.Controls.Add($label)
  $timer.Interval=90000; $timer.Add_Tick({$form.Close()});$timer.Start()
  [void]$form.ShowDialog()
 }finally{$timer.Dispose();$form.Dispose()}
 return
}
if($Action -eq 'SaveRecovery'){
 Assert-RecoveryVolume $RecoveryDrive
 foreach($drive in $root,$config.copies){
  if((Get-Partition -DriveLetter $drive[0]).DiskNumber -eq (Get-Partition -DriveLetter $RecoveryDrive[0]).DiskNumber){throw 'Use a physically separate recovery disk.'}
 }
 $file=(Get-Content -Raw -LiteralPath "$root\verified-backup.txt").Trim()
 if((Get-BackupAge $file).TotalMinutes -gt 15){throw 'Run Backup first, then export within 15 minutes.'}
 foreach($suffix in '','.jrr'){Assert-ArchivePair "$env:HOME_PRIMARY\$file$suffix" "$env:HOME_COPIES\$file$suffix"}
 $folder=Join-Path $RecoveryDrive ("Assistant-"+$file.Substring(0,13))
 New-Item -ItemType Directory -Path $folder -ErrorAction Stop | Out-Null
 foreach($part in @(@("$env:HOME_COPIES\$file","snapshot.jvb"),@("$env:HOME_COPIES\$file.jrr","receipt.jrr"),@("$env:HOME_KIT\recovery.jvk","recovery.jvk"))){
  Assert-ArchiveFile $part[0]
  $target=Join-Path $folder $part[1]
  [IO.File]::Copy($part[0],$target,$false)
  Assert-ArchivePair $part[0] $target
 }
 Write-Output 'Copied encrypted archive, receipt and wrapped capsule. Keep the separate paper key off this drive.'
 return
}
if($config.cache -and $Action -ne 'Drill'){$overlay=@('--file','infra/home/cache.yaml')}
if($Action -eq 'Stop'){ Invoke-Stack stop -t 60 relay web worker db; if($config.cache){Invoke-Stack stop cache}; return }
if($Action -eq 'Status'){ Invoke-Stack ps; return }
if($Action -eq 'Unserve'){
 if(!$config.tail -or $config.tail -ne (Get-TailHost)){throw 'This instance has no matching private route'}
 $route=tailscale serve status --json | ConvertFrom-Json
 if($LASTEXITCODE -or $route.TCP.'8443'.TCPForward -ne '127.0.0.1:8443'){throw 'Unexpected Serve target'}
 tailscale serve --tcp=8443 off
 if($LASTEXITCODE){throw 'Serve stop failed'}
 return
}
if($config.schema -ne (Get-Schema)){throw 'Migration set changed. Stop and review the release before continuing.'}
if($Action -eq 'Readiness'){
 if(!$desktopOwner){throw 'Use an approved local desktop owner profile for this check.'}
 if($env:NODE_OPTIONS -or $env:NODE_DEBUG -or $env:SSLKEYLOGFILE -or $env:DEBUG -or $env:PWDEBUG -or $env:NODE_TLS_REJECT_UNAUTHORIZED -eq '0'){throw 'Remove debugging and TLS overrides first.'}
 function Invoke-ReadinessStep($Step) {
   & "$PSHOME\pwsh.exe" -NoProfile -NonInteractive -File $PSCommandPath -Instance $Instance -Action $Step -Preview
   if($LASTEXITCODE){throw "Local readiness failed at $Step"}
 }
 Invoke-ReadinessStep Verify
 # Only catalogue flags and a boolean. Never enumerate financial rows for a device check.
 $isolation=@'
 SELECT (SELECT count(*)=12 AND bool_and(relrowsecurity AND relforcerowsecurity)
   FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r'
     AND relname IN ('Account','ConnectorBook','Conversation','ImportBatch','LedgerEntry',
       'PlanningBook','PortfolioBook','Session','SourceRecord','User','VaultDocument','Workspace'))
 AND (SELECT count(*)=2 AND bool_and(NOT rolsuper AND NOT rolbypassrls
   AND NOT has_table_privilege(rolname,'"Recovery"','SELECT')
   AND NOT has_table_privilege(rolname,'"SessionAuthority"','SELECT'))
   FROM pg_roles WHERE rolname IN ('jarvis_app','jarvis_sync'))
'@
 $isolated=Invoke-Stack exec -T db psql -XAt -v ON_ERROR_STOP=1 -d $env:HOME_DB -c $isolation
 if($isolated -cne 't'){throw 'Review forced RLS and service roles'}
 Write-Output 'Verified forced RLS on 12 tables and restricted runtime roles.'
 Invoke-ReadinessStep Open
 $previousBackup=(Get-Content -Raw -LiteralPath "$root\verified-backup.txt").Trim()
 if((Get-BackupAge $previousBackup).TotalHours -gt 25){throw 'Scheduled archive overdue. Review Hourly before making a manual backup.'}
 Invoke-ReadinessStep Backup
 Invoke-ReadinessStep Drill
 foreach($job in 'Start','Hourly'){
   $name="LedgerBeta-$Instance-$job"
   $task=Get-ScheduledTask -TaskName $name
   $info=Get-ScheduledTaskInfo -TaskName $name
   if(!$task.Settings.Enabled){throw "$name is disabled. Check the active installation."}
   $expected='-WindowStyle Hidden -NoProfile -NonInteractive -File "'+$PSCommandPath+'" -Instance '+$Instance+' -Action '+$job
   if($task.Actions.Count -ne 1 -or $task.Actions[0].Arguments -cne $expected -or !(Test-Path -LiteralPath $task.Actions[0].Execute -PathType Leaf)){throw "Review the action for $name"}
   if($info.LastTaskResult -ne 0 -or ($job -eq 'Hourly' -and $info.LastRunTime -lt (Get-Date).AddHours(-2))){
     $result='0x{0:X8}' -f $info.LastTaskResult
     throw "$name last result $result at $($info.LastRunTime). Check Docker Desktop, run this task in Task Scheduler, wait for completion and recheck."
   }
   Write-Output "Verified $name at $($info.LastRunTime)"
 }
 Write-Output 'Local checks passed. Separate media, host-loss recovery and independent security review require external evidence.'
 return
}
if($Action -in 'Upgrade','Rollback'){
 if($config.deviceKit -ne 2 -or $config.tail -or (Test-Path -LiteralPath "$root\enrolled.json")){throw 'Local-only kit v2 required. Review enrolled instances separately.'}
 $lock=[IO.File]::Open("$root\upgrade.lock",'OpenOrCreate','ReadWrite','None')
 try{
   if((Get-Content $manifest -Raw|ConvertFrom-Json).image -ne $config.image){throw 'Installation changed. Review before retrying.'}
   $before=$config.image
   $cached=[bool]$config.cache
   $target=if($Action -eq 'Upgrade'){docker image inspect finance-beta:synthetic --format '{{.Id}}'}else{$config.previousImage}
   $cacheTarget=($Action -eq 'Upgrade' -or [bool]$config.previousCache)
   if(!$target -or $target -cnotmatch '^sha256:[a-f0-9]{64}$' -or $target -eq $before){throw 'Expected a different locally built or saved image'}
   docker image inspect $target | Out-Null
   if($LASTEXITCODE){throw 'Missing target image'}
   $platform=$null
   foreach($service in 'web','worker','relay'){
     $running=Invoke-Stack ps -q $service
     if(!$running){throw "Missing $service"}
     $live=(docker inspect $running | ConvertFrom-Json)[0]
     if($live.Image -ne $before -and $live.ImageManifestDescriptor.Digest -ne $before){throw "Unexpected running image for $service"}
     if($platform -and $platform -ne $live.ImageManifestDescriptor.Digest){throw 'Mismatched running platforms'}
     $platform=$live.ImageManifestDescriptor.Digest
   }
   function Invoke-HomeStep($Step){
     & "$PSHOME\pwsh.exe" -NoProfile -NonInteractive -File $PSCommandPath -Instance $Instance -Action $Step
     if($LASTEXITCODE){throw "Home $Step check failed"}
   }
   function Set-Release($Image,$Cache){
     $script:overlay=if($Cache){@('--file','infra/home/cache.yaml')}else{$null}
     $env:HOME_IMAGE=$Image
     $env:HOME_CA=[Convert]::ToBase64String([IO.File]::ReadAllBytes("$kit\home.crt"))
     Invoke-Stack stop -t 60 relay web worker
     Invoke-Stack up --no-deps --force-recreate -d --wait web worker
     Invoke-Stack up --no-deps --force-recreate -d --wait relay
   }
   function Save-Release($State){
     $stamp=[guid]::NewGuid().ToString('N')
     $temp="$root\release-$stamp.json"
     $State | ConvertTo-Json | Set-Content -LiteralPath $temp
     [IO.File]::Replace($temp,$manifest,"$root\before-$stamp.json")
   }
   docker image inspect $before 2>$null | Out-Null
   if($LASTEXITCODE){
     # Recovery for installations made before Build retained the previous tag.
     # Allow only the exact platform manifest proven by the three live containers.
     if(!$platform -or $platform -cnotmatch '^sha256:[a-f0-9]{64}$'){throw 'Missing running platform digest'}
     $retained=docker image inspect $platform --format '{{.Id}}'
     if($LASTEXITCODE -or $retained -ne $platform){throw 'Restore the exact running image before upgrading'}
     $before=$platform
     $config.image=$before
     Save-Release $config
     Write-Output 'Recovered exact running platform pin'
   }
   Invoke-HomeStep Verify
   Invoke-HomeStep Backup
   Invoke-HomeStep Drill
   docker image tag $before ("finance-beta:retained-"+$before.Substring(7,16))
   if($LASTEXITCODE){throw 'Could not retain the previous image'}
   $next=Get-Content $manifest -Raw|ConvertFrom-Json
   $next.image=$target
   $next|Add-Member -Force NoteProperty cache $cacheTarget
   $next|Add-Member -Force NoteProperty previousCache $cached
   $next|Add-Member -Force NoteProperty previousImage $before
   if($cacheTarget){
     $overlay=@('--file','infra/home/cache.yaml')
     Invoke-Stack up --no-deps -d --wait cache
   }
   try {
     Set-Release $target $cacheTarget
     Save-Release $next
     Invoke-HomeStep Verify
     Invoke-HomeStep Backup
     Invoke-HomeStep Drill
   }catch{
     Write-Warning 'Release checks failed. Returning to the prior image.'
     Save-Release $config
     Set-Release $before $cached
     Invoke-HomeStep Verify
     if(!$cached -and $cacheTarget){docker compose --project-name $project --file infra/home/compose.yaml --file infra/home/cache.yaml stop cache}
     throw 'Upgrade failed. Prior release restored and verified.'
   }
   if(!$cacheTarget -and $cached){docker compose --project-name $project --file infra/home/compose.yaml --file infra/home/cache.yaml stop cache}
   Write-Output "Verified $Action $before -> $target"
 }finally{$lock.Dispose()}
 return
}
if($Action -eq 'Drill'){
 if($Preview){
   # Readiness must verify the copy just backed up, including its identity and bytes.
   $file=(Get-Content -Raw -LiteralPath "$root\verified-backup.txt").Trim()
   if($file -cnotmatch '^[0-9]{13}-[a-f0-9-]{36}\.jvb$'){throw 'No verified backup. Check the profile before retrying.'}
   $archive=Get-Item -LiteralPath "$env:HOME_COPIES\$file"
   $primary=Get-Item -LiteralPath "$env:HOME_PRIMARY\$file"
   foreach($item in $archive,$primary){
     if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'No regular archive'}
   }
   if((Get-FileHash -LiteralPath $archive.FullName).Hash -ne (Get-FileHash -LiteralPath $primary.FullName).Hash){throw 'Mirror mismatch. Preserve both archives.'}
 }else{
   # A standalone recovery drill must still work when the primary copy is gone.
   $archive=Get-ChildItem -LiteralPath $env:HOME_COPIES -File -Filter '*.jvb' | Sort-Object Name -Descending | Select-Object -First 1
   if(!$archive -or ($archive.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'No regular archive'}
 }
 $env:HOME_ARCHIVE=$archive.FullName
 $project='fjdrill'+[guid]::NewGuid().ToString('N')
 $env:HOME_DB='jarvis_home_restore_test'
 $env:HOME_MODE='initialize'
 try{
   Invoke-Stack up -d --wait db
   $capsule=Get-Content -Raw -LiteralPath "$env:HOME_KIT\recovery.jvk"
   $inputData=@{escrow=(Read-Value escrow);capsule=$capsule}
   if(Test-Path -LiteralPath "$env:HOME_ARCHIVE.jrr"){$inputData.receipt=[IO.File]::ReadAllText("$env:HOME_ARCHIVE.jrr")}
   Send-Operation ($inputData|ConvertTo-Json -Compress) drill
 }finally{ Invoke-Stack stop -t 60 db }
 return
}
if($Action -eq 'Start'){
 $env:HOME_CA=[Convert]::ToBase64String([IO.File]::ReadAllBytes("$kit\home.crt"))
 docker version --format '{{.Server.Version}}' 2>$null | Out-Null
 if($LASTEXITCODE){docker desktop start --detach}
 foreach($n in 1..60){docker version --format '{{.Server.Version}}' 2>$null | Out-Null; if(!$LASTEXITCODE){break}; Start-Sleep 3}
 if($LASTEXITCODE){throw 'Local Docker Desktop did not start'}
 foreach($v in 'pg','socket','admin','web','worker'){
   docker volume inspect "$($project)_$v" | Out-Null
   if($LASTEXITCODE){throw 'Missing installation volume. Do not reinitialise.'}
 }
 if($config.cache){Invoke-Stack up --no-deps -d --wait cache}
 Invoke-Stack up --no-recreate -d --wait db web worker
 Invoke-Stack up --no-deps -d --wait relay
 Write-Output 'https://localhost:8443'
}
if($Action -in 'Hourly','Start','Backup'){
 if(!(Test-Path -LiteralPath $env:HOME_COPIES -PathType Container)){throw 'Backup drive unavailable'}
 $stamp=Get-Item -LiteralPath "$root\verified-backup.txt" -ErrorAction SilentlyContinue
 if($Action -ne 'Backup' -and $stamp -and $stamp.LastWriteTimeUtc -gt [datetime]::UtcNow.AddHours(-23) -and $stamp.LastWriteTimeUtc -le [datetime]::UtcNow){
   $file=(Get-Content -Raw $stamp.FullName).Trim()
   if((Get-BackupAge $file).TotalHours -lt 23 -and (Test-Path -LiteralPath "$env:HOME_COPIES\$file") -and (Test-Path -LiteralPath "$env:HOME_PRIMARY\$file")){
     Assert-ArchivePair "$env:HOME_PRIMARY\$file" "$env:HOME_COPIES\$file"
     if((Test-Path -LiteralPath "$env:HOME_PRIMARY\$file.jrr") -or (Test-Path -LiteralPath "$env:HOME_COPIES\$file.jrr")){Assert-ArchivePair "$env:HOME_PRIMARY\$file.jrr" "$env:HOME_COPIES\$file.jrr"}
     return
   }
 }
 if($Action -eq 'Hourly' -and !(Invoke-Stack ps -q --status running db)){throw 'Backup overdue. Database is stopped.'}
 $before=@(Get-ChildItem -LiteralPath $env:HOME_PRIMARY -File -Filter '*.jvb' | Select-Object -ExpandProperty Name)
 $result=@(Invoke-Stack run --rm -T --no-deps admin home/operate.mjs backup)
 $verified=Get-JustVerifiedArchive $result $before $env:HOME_PRIMARY $env:HOME_COPIES
 $verified | Set-Content -LiteralPath "$root\verified-backup.txt"
 Write-Output 'security.archive_verified'
 return
}
if($Action -eq 'Schedule'){
 $me=[Security.Principal.WindowsIdentity]::GetCurrent().Name
 $principal=New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Limited
 foreach($job in 'Start','Hourly'){
   $retry=@{}
   if($job -eq 'Start'){
     $trigger=New-ScheduledTaskTrigger -AtLogOn -User $me
     $trigger.Delay='PT1M'
     $retry=@{RestartCount=3;RestartInterval=(New-TimeSpan -Minutes 2)}
   }else{
     $trigger=New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(5) -RepetitionInterval (New-TimeSpan -Hours 1)
   }
   $settings=New-ScheduledTaskSettingsSet @retry -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 15)
   $argsText='-WindowStyle Hidden -NoProfile -NonInteractive -File "'+$PSCommandPath+'" -Instance '+$Instance+' -Action '+$job
   $task=New-ScheduledTaskAction -Execute "$PSHOME\pwsh.exe" -Argument $argsText
   $definition=New-ScheduledTask -Action $task -Trigger $trigger -Principal $principal -Settings $settings
   if($Preview){Write-Output "Validated LedgerBeta-$Instance-$job";continue}
   Register-ScheduledTask -TaskName "LedgerBeta-$Instance-$job" -InputObject $definition
 }
 return
}
if($Action -in 'Verify','Serve'){
 $services=@('db','worker','web','relay')
 if($config.cache){$services+='cache'}
 foreach($service in $services){
   $id=Invoke-Stack ps -q $service
   if(!$id){throw "Missing service $service"}
   $info=(docker inspect $id | ConvertFrom-Json)[0]
   if($info.State.Health.Status -ne 'healthy'){throw "Unhealthy $service"}
   if($service -in 'web','worker','relay' -and $info.Image -ne $env:HOME_IMAGE -and $info.ImageManifestDescriptor.Digest -ne $env:HOME_IMAGE){throw "Image mismatch for $service"}
   if($service -eq 'relay'){
     $binding=$info.NetworkSettings.Ports.'18443/tcp'
     if($binding.Count -ne 1 -or $binding[0].HostIp -ne '127.0.0.1' -or $binding[0].HostPort -ne '8443'){throw 'Unexpected publishing'}
   }elseif($service -eq 'web'){
     if($info.HostConfig.NetworkMode -ne "$($project)_front" -or $info.NetworkSettings.Ports.'18443/tcp'){throw 'Unexpected web access'}
   }elseif($info.HostConfig.NetworkMode -ne 'none'){throw 'Unexpected network access'}
 }
 $listeners=Get-NetTCPConnection -State Listen -LocalPort 8443
 if(@($listeners | Where-Object LocalAddress -ne '127.0.0.1').Count){throw 'Non-loopback listener'}
 $tcp=Invoke-Stack exec -T db psql -XAt -v ON_ERROR_STOP=1 -c "SELECT length(current_setting('listen_addresses'))"
 if($tcp -ne '0'){throw 'PostgreSQL must be socket-only'}
 $probe=@{kit=$kit;pin=(Read-Value $pinName);password=(Read-Value password);tail=$config.tail;cache=[bool]$config.cache}
 if($config.tail -and $config.deviceKit -eq 2){$probe.phonePin=Read-Value phone}
 $probe | ConvertTo-Json -Compress | node tests/home.mjs
 if($LASTEXITCODE){throw 'TLS verification failed'}
 if($Action -eq 'Serve'){
   if(!$config.tail -or $config.tail -ne (Get-TailHost)){throw 'Installation does not match this tailnet device'}
   $existing=tailscale serve status --json | ConvertFrom-Json
   if($LASTEXITCODE -or !$existing -or $existing.AllowFunnel -or $existing.TCP -or $existing.Web -or $existing.Services){throw 'Review existing Serve configuration before proceeding'}
   tailscale serve --bg --tcp=8443 tcp://127.0.0.1:8443
   if($LASTEXITCODE){throw 'Serve failed'}
   tailscale serve status
   Write-Output "https://$($config.tail):8443"
 }
}
