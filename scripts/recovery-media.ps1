# Helpers never print recovery material or drive identifiers.
function Assert-RecoveryVolume([string]$Drive) {
 if($Drive -notmatch '^[a-z]:\\$'){throw 'Use an encrypted USB drive root.'}
 $partition=Get-Partition -DriveLetter $Drive[0] -ErrorAction Stop
 $disk=Get-Disk -Number $partition.DiskNumber -ErrorAction Stop
 if($disk.BusType -ne 'USB' -or $disk.IsBoot -or $disk.IsSystem){throw 'Require a separate USB disk.'}
 $volumes=@(Get-CimInstance -Namespace 'root/CIMV2/Security/MicrosoftVolumeEncryption' -ClassName Win32_EncryptableVolume -ErrorAction Stop |Where-Object {$_.DriveLetter -eq $Drive.Substring(0,2)})
 if($volumes.Count -ne 1){throw 'Cannot verify USB protection. Do not export.'}
 $p=Invoke-CimMethod -InputObject $volumes[0] -MethodName GetProtectionStatus -ErrorAction Stop
 $c=Invoke-CimMethod -InputObject $volumes[0] -MethodName GetConversionStatus -ErrorAction Stop
 if($p.ReturnValue -ne 0 -or $c.ReturnValue -ne 0 -or $p.ProtectionStatus -ne 1 -or $c.ConversionStatus -ne 1 -or $c.EncryptionPercentage -ne 100){throw 'Require fully encrypted media with protection enabled.'}
}
function Assert-ArchiveFile([string]$Path) {
 $item=Get-Item -LiteralPath $Path -Force -ErrorAction Stop
 if($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -lt 1){throw 'Expected a nonempty regular file.'}
}
function Assert-ArchivePair([string]$Primary,[string]$Copy) {
 foreach($file in $Primary,$Copy){Assert-ArchiveFile $file}
 if((Get-FileHash -LiteralPath $Primary -ErrorAction Stop).Hash -cne (Get-FileHash -LiteralPath $Copy -ErrorAction Stop).Hash){throw 'Mirror mismatch. Preserve both copies.'}
}
function Get-BackupAge([string]$File) {
 if($File -cnotmatch '^[0-9]{13}-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.jvb$'){throw 'Invalid backup identity.'}
 $age=[datetimeoffset]::UtcNow-[datetimeoffset]::FromUnixTimeMilliseconds([long]$File.Substring(0,13))
 if($age.TotalMinutes -lt -2){throw 'Backup is dated in the future.'}
 return $age
}
function Get-JustVerifiedArchive($OutputLines,$Before,[string]$Primary,[string]$Copy){
 $recorded=@($OutputLines|Where-Object {$_ -cmatch '^security.home_archive '})
 if('security.archive_verified' -cnotin $OutputLines -or $recorded.Count -gt 1){throw 'Missing or ambiguous verification receipt.'}
 $fresh=@(Get-ChildItem -LiteralPath $Primary -File -Filter '*.jvb'|Where-Object {$_.Name -cnotin $Before})
 if($fresh.Count -ne 1){throw 'Require one new verified archive.'}
 $file=$fresh[0].Name
 if((Get-BackupAge $file).TotalMinutes -gt 20){throw 'Archive identity is stale.'}
 if($recorded.Count){
  if($recorded[0] -cne "security.home_archive $file"){throw 'Unexpected archive identity.'}
  Assert-ArchivePair "$Primary\$file.jrr" "$Copy\$file.jrr"
 }else{Write-Warning 'Legacy image without a recovery receipt. USB export stays disabled.'}
 Assert-ArchivePair "$Primary\$file" "$Copy\$file"
 return $file
}
