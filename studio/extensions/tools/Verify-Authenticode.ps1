# Patter v9.0.0 GA - Windows Authenticode Verification Script
param(
  [Parameter(Mandatory=$true)][string]$ReleaseDir
)
$ErrorActionPreference = "Stop"
$targets = @(Get-ChildItem -LiteralPath $ReleaseDir -Recurse -File | Where-Object { $_.Extension -in ".exe", ".node", ".dll" })
if (!$targets.Count) { throw "No binaries found in release directory." }
$failed = @()
foreach ($f in $targets) {
  $sig = Get-AuthenticodeSignature -FilePath $f.FullName
  $hasTs = $null -ne $sig.TimeStamperCertificate
  if ($sig.Status -ne 'Valid' -or -not $hasTs) {
    $failed += "$($f.FullName) => Status=$($sig.Status), Timestamped=$hasTs"
  }
}
if ($failed.Count -gt 0) {
  Write-Error ("Authenticode verification failed:`n" + ($failed -join "`n"))
  exit 1
}
Write-Host "ALL $($targets.Count) binaries verified Valid with a timestamp certificate." -ForegroundColor Green
