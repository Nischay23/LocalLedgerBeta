#requires -Version 7.2
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
if(git status --porcelain --untracked-files=normal){throw 'Package only a clean, reviewed repository'}
if(git remote){throw 'This preparation build must have no remote'}
$commit=git rev-parse --short=12 HEAD
if($LASTEXITCODE -or $commit -cnotmatch '^[0-9a-f]{12}$'){throw 'Missing local commit'}
$dir=Join-Path $PWD ("dist\"+$commit)
New-Item -ItemType Directory -Path $dir -ErrorAction Stop | Out-Null
git archive HEAD --format=zip --output="$dir\source.zip"
if($LASTEXITCODE){throw 'Archive failed'}
$hash=(Get-FileHash "$dir\source.zip").Hash
[IO.File]::WriteAllText("$dir\Installer.cs",[IO.File]::ReadAllText("$PWD\Installer.cs").Replace('ARCHIVE_DIGEST',$hash))
$compiler="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$exe="$dir\LocalLedgerBeta-Setup.exe"
& $compiler /nologo /target:exe /optimize+ /reference:System.IO.Compression.dll /reference:System.IO.Compression.FileSystem.dll "/resource:$dir\source.zip,source.zip" "/out:$exe" "$dir\Installer.cs"
if($LASTEXITCODE){throw 'Installer build failed'}
& $exe --verify
if($LASTEXITCODE){throw 'Verification failed'}
(Get-FileHash $exe).Hash | Set-Content -LiteralPath "$exe.sha256"
Write-Output "Unsigned private test artifact at dist\$commit"
