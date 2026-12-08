# Downloads a file (AI model / runtime) once, or deletes one.
# args: <out file> <url or DELETE> <destination file>
param([string]$Out, [string]$Url, [string]$Dest)
$utf8 = New-Object System.Text.UTF8Encoding($false)
function Done([string]$text) { [System.IO.File]::WriteAllText($Out, $text, $utf8) }
try {
  if ($Url -eq 'DELETE') {
    if (Test-Path -LiteralPath $Dest) { Remove-Item -LiteralPath $Dest -Force }
    Done 'OK'; return
  }
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $dir = [System.IO.Path]::GetDirectoryName($Dest)
  if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  $part = $Dest + '.part'
  if (Test-Path -LiteralPath $part) { Remove-Item -LiteralPath $part -Force }
  $wc = New-Object System.Net.WebClient
  $wc.Headers.Add('User-Agent', 'IMGGlass')
  $wc.DownloadFile($Url, $part)
  if (Test-Path -LiteralPath $Dest) { Remove-Item -LiteralPath $Dest -Force }
  Move-Item -LiteralPath $part -Destination $Dest -Force
  Done 'OK'
} catch {
  Done ('ERROR: ' + $_.Exception.Message)
}
