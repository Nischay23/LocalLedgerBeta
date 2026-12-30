# Explicit, local-only Windows enrollment. Never install the automation proxy certificate.
using namespace System.Security.Cryptography.X509Certificates
param([Parameter(Mandatory)][ValidateSet('Install','Verify')][string]$Action)
$ErrorActionPreference='Stop'
if(!$IsWindows){throw 'Use the owner Windows account'}
$profilePath=Join-Path $env:LOCALAPPDATA 'LocalLedgerBeta\desktop\personal'
$state=Get-Content -Raw -LiteralPath "$profilePath\installation.json" | ConvertFrom-Json
if($state.project -cnotmatch '^fjhome[a-f0-9]{32}$' -or !$state.desktopOwner -or $state.tail -or $state.deviceKit -ne 2 -or
 (Test-Path -LiteralPath "$profilePath\enrolled.json")){throw 'Expected the local personal installation'}
$issuerFile="$profilePath\kit\home.crt"
$deviceFile="$profilePath\kit\owner.p12"
$issuer=[X509Certificate2]::CreateFromPem([IO.File]::ReadAllText($issuerFile))
if($issuer.Subject -cnotmatch '^CN=Assistant local [a-f0-9-]{36}$' -or $issuer.Subject -cne $issuer.Issuer -or $issuer.HasPrivateKey){throw 'Unexpected local authority'}
$password=Get-Content -LiteralPath "$profilePath\pin.dpapi" -Raw | ConvertTo-SecureString
$device=[X509Certificate2]::new($deviceFile,$password,[X509KeyStorageFlags]::EphemeralKeySet)
$chain=[X509Chain]::new()
$chain.ChainPolicy.TrustMode=[X509ChainTrustMode]::CustomRootTrust
$chain.ChainPolicy.CustomTrustStore.Add($issuer) | Out-Null
$chain.ChainPolicy.RevocationMode=[X509RevocationMode]::NoCheck # Offline, single-use local CA with no CRL.
$chain.ChainPolicy.DisableCertificateDownloads=$true
$chain.ChainPolicy.ApplicationPolicy.Add([Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.2')) | Out-Null
if(!$device.HasPrivateKey -or $device.Subject -cne 'CN=owner' -or $device.Issuer -cne $issuer.Subject -or
 !$chain.Build($device) -or $chain.ChainElements.Count -ne 2 -or $chain.ChainElements[1].Certificate.Thumbprint -ne $issuer.Thumbprint){throw 'Invalid owner certificate or chain'}
$policy='HKCU:\Software\Policies\Microsoft\Edge\AutoSelectCertificateForUrls'
. "$PSScriptRoot/edge-rule.ps1"
$rules=@(Get-JarvisEdgeRules $issuer.Subject.Substring(3))
$rootPath="Cert:\CurrentUser\Root\$($issuer.Thumbprint)"
$keyPath="Cert:\CurrentUser\My\$($device.Thumbprint)"
if($Action -eq 'Install'){
 if($env:DOCKER_HOST -or (docker context inspect --format '{{.Endpoints.docker.Host}}') -notin 'npipe:////./pipe/dockerDesktopLinuxEngine','npipe:////./pipe/docker_engine'){throw 'Only local Docker Desktop is permitted'}
 $hash=docker exec "$($state.project)-web-1" sha256sum /run/credentials/device-ca.crt
 if($LASTEXITCODE -or !$hash -or $hash.Split(' ')[0] -ne (Get-FileHash -LiteralPath $issuerFile).Hash){throw 'Local authority differs from running installation'}
 if(!(Test-Path -LiteralPath $rootPath)){
   Write-Output 'Windows may request confirmation of the personal Assistant local authority.'
   Import-Certificate -FilePath $issuerFile -CertStoreLocation Cert:\CurrentUser\Root | Out-Null
 }
 if(!(Test-Path -LiteralPath $keyPath)){
   # Import-PfxCertificate defaults to a non-exportable private key.
   Import-PfxCertificate -FilePath $deviceFile -CertStoreLocation Cert:\CurrentUser\My -Password $password | Out-Null
 }
 if(!(Test-Path -LiteralPath $policy)){New-Item -Path $policy -Force | Out-Null}
 $item=Get-Item -LiteralPath $policy
 $names=@($item.GetValueNames())
 $matchesRule=@($names | Where-Object {Test-JarvisEdgeRule $item.GetValue($_) $rules})
 if(!$matchesRule.Count){
   $slot=1
   while($names -contains [string]$slot){$slot++}
   New-ItemProperty -LiteralPath $policy -Name ([string]$slot) -Value $rules[0] -PropertyType String | Out-Null
 }
}
$registered=Get-Item -LiteralPath $keyPath
if(!(Test-Path -LiteralPath $rootPath) -or !$registered.HasPrivateKey){throw 'Missing user trust'}
$key=[RSACertificateExtensions]::GetRSAPrivateKey($registered)
if($key -is [Security.Cryptography.RSACng]){
 if([int]$key.Key.ExportPolicy -ne 0){throw 'Review Windows key export flags'}
}elseif($key -is [Security.Cryptography.RSACryptoServiceProvider]){
 if($key.CspKeyContainerInfo.Exportable){throw 'Windows key must not be exportable'}
}else{throw 'Unsupported Windows key provider'}
$item=Get-Item -LiteralPath $policy
if(!($item.GetValueNames() | Where-Object {Test-JarvisEdgeRule $item.GetValue($_) $rules})){throw 'Missing scoped Edge rule'}
Write-Output 'Current-user authority, non-exportable owner key and exact localhost Edge rule verified.'
