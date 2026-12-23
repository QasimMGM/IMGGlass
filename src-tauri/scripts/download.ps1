# Downloads a file (AI model / runtime) once, or deletes one.
# args: <out file> <url or DELETE or TEMPDIR> <destination file; empty = return the downloaded text itself>
param([string]$Out, [string]$Url, [string]$Dest)
$utf8 = New-Object System.Text.UTF8Encoding($false)
function Done([string]$text) { [System.IO.File]::WriteAllText($Out, $text, $utf8) }
try {
  if ($Url -eq 'DELETE') {
    if (Test-Path -LiteralPath $Dest) { Remove-Item -LiteralPath $Dest -Force }
    Done 'OK'; return
  }
  if ($Url -eq 'TEMPDIR') { Done ([System.IO.Path]::GetTempPath()); return }
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  if ([string]::IsNullOrEmpty($Dest)) {
    # no destination: return the text of the page (used by the update check, which reads the GitHub releases list)
    $wt = New-Object System.Net.WebClient
    $wt.Encoding = [System.Text.Encoding]::UTF8
    $wt.Headers.Add('User-Agent', 'IMGGlass')
    $wt.Headers.Add('Accept', 'application/vnd.github+json')
    $wt.Proxy = [System.Net.WebRequest]::GetSystemWebProxy()
    $wt.Proxy.Credentials = [System.Net.CredentialCache]::DefaultCredentials
    Done ($wt.DownloadString($Url)); return
  }
  $dir = [System.IO.Path]::GetDirectoryName($Dest)
  if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  $part = $Dest + '.part'
  if (Test-Path -LiteralPath $part) { Remove-Item -LiteralPath $part -Force }
  $wc = New-Object System.Net.WebClient
  $wc.Headers.Add('User-Agent', 'IMGGlass')
  $wc.Proxy = [System.Net.WebRequest]::GetSystemWebProxy()
  $wc.Proxy.Credentials = [System.Net.CredentialCache]::DefaultCredentials
  $wc.DownloadFile($Url, $part)
  if (Test-Path -LiteralPath $Dest) { Remove-Item -LiteralPath $Dest -Force }
  Move-Item -LiteralPath $part -Destination $Dest -Force
  Done 'OK'
} catch {
  Done ('ERROR: ' + $_.Exception.Message)
}
