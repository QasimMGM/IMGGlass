# Imports a picture from a scanner or camera using the Windows Image Acquisition (WIA) dialog.
# args: <out file> <scanner|camera> <destination path without extension>
param([string]$Out, [string]$Kind, [string]$Dest)
$utf8 = New-Object System.Text.UTF8Encoding($false)
function Done([string]$text) { [System.IO.File]::WriteAllText($Out, $text, $utf8) }
try {
  $dialog = New-Object -ComObject WIA.CommonDialog
  $deviceType = 1
  if ($Kind -eq 'camera') { $deviceType = 2 }
  # DeviceType, Intent (1 = colour), Bias (0x20000 = best quality), PNG, always ask for device, common UI, no error on cancel
  $image = $dialog.ShowAcquireImage($deviceType, 1, 0x20000, '{B96B3CAF-0728-11D3-9D7B-0000F81EF32E}', $true, $true, $false)
  if ($image -eq $null) { Done 'CANCEL'; return }
  $path = $Dest + '.' + $image.FileExtension
  if (Test-Path $path) { Remove-Item $path -Force }
  $image.SaveFile($path)
  Done ('OK|' + $path)
} catch {
  Done ('ERROR: ' + $_.Exception.Message)
}
