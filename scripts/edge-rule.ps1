# The original installer used an unordered filter hashtable. Its serialized
# order can vary between PowerShell processes. Write the first form only,
# and accept both exact encodings without accepting any additional scope.
function Get-JarvisEdgeRules([string]$IssuerName) {
  if($IssuerName -cnotmatch '^Assistant local [a-f0-9-]{36}$'){throw 'Invalid Assistant issuer'}
  $issuerFilter=@{CN=$IssuerName}
  $ownerFilter=@{CN='owner'}
  foreach($filter in @(
    [ordered]@{ISSUER=$issuerFilter;SUBJECT=$ownerFilter}
    [ordered]@{SUBJECT=$ownerFilter;ISSUER=$issuerFilter}
  )){
    [ordered]@{pattern='https://localhost:8443';filter=$filter} | ConvertTo-Json -Compress -Depth 4
  }
}

function Test-JarvisEdgeRule([object]$Value,[string[]]$Rules) {
  return $Value -is [string] -and $Rules -ccontains $Value
}
