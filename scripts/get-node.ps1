# Saves a private copy of Node.js in .node, after checking it against the checksum nodejs.org publishes.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$root = Split-Path $PSScriptRoot -Parent
$base = 'https://nodejs.org/dist/latest-v22.x'
$arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
$temp = Join-Path $root '.node-download'
try {
  $sums = (Invoke-WebRequest "$base/SHASUMS256.txt" -UseBasicParsing).Content
  if ($sums -is [byte[]]) { $sums = [Text.Encoding]::UTF8.GetString($sums) }
  if ($sums -notmatch "([0-9a-f]{64})\s+(node-v[\d.]+-win-$arch)\.zip") { throw 'No matching Node.js download.' }
  $hash = $Matches[1]; $name = $Matches[2]
  if (Test-Path $temp) { Remove-Item $temp -Recurse -Force }
  New-Item -ItemType Directory $temp | Out-Null
  Write-Host "Downloading $name..."
  $zip = Join-Path $temp 'node.zip'
  Invoke-WebRequest "$base/$name.zip" -OutFile $zip -UseBasicParsing
  if ((Get-FileHash $zip -Algorithm SHA256).Hash -ne $hash) { throw 'The download was damaged.' }
  Write-Host 'Unpacking...'
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [IO.Compression.ZipFile]::ExtractToDirectory($zip, $temp)
  $target = Join-Path $root '.node'
  if (Test-Path $target) { Remove-Item $target -Recurse -Force }
  Move-Item (Join-Path $temp $name) $target
} catch {
  Write-Host $_.Exception.Message
  exit 1
} finally {
  if (Test-Path $temp) { Remove-Item $temp -Recurse -Force -ErrorAction SilentlyContinue }
}
