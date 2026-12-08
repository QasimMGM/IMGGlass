# Reads text from an image using the OCR engine built into Windows 10/11.
# args: <out file> <image path> <language tag or "auto">
param([string]$Out, [string]$ImagePath, [string]$Lang)
$utf8 = New-Object System.Text.UTF8Encoding($false)
function Done([string]$text) { [System.IO.File]::WriteAllText($Out, $text, $utf8) }
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Storage.StorageFile, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Storage.FileAccessMode, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Storage.Streams.IRandomAccessStream, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Globalization.Language, Windows.Foundation, ContentType = WindowsRuntime]

  $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
      $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    })[0]
  function Await($op, $type) {
    $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
    $task.Wait(-1) | Out-Null
    return $task.Result
  }

  $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($ImagePath)) ([Windows.Storage.StorageFile])
  $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
  $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])

  $engine = $null
  if ($Lang -and $Lang -ne 'auto') {
    $language = New-Object Windows.Globalization.Language($Lang)
    if ([Windows.Media.Ocr.OcrEngine]::IsLanguageSupported($language)) {
      $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($language)
    }
  } else {
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  }
  if ($engine -eq $null) { Done 'ERROR: no_engine'; return }

  $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
  $lines = @()
  $boxes = New-Object System.Collections.ArrayList
  foreach ($line in $result.Lines) {
    $lines += $line.Text
    $ws = New-Object System.Collections.ArrayList
    foreach ($wd in $line.Words) {
      $r = $wd.BoundingRect
      [void]$ws.Add(@{ t = $wd.Text; x = [double]$r.X; y = [double]$r.Y; w = [double]$r.Width; h = [double]$r.Height })
    }
    [void]$boxes.Add(@{ w = $ws })
  }
  function JsStr([string]$x) {
    $sb = New-Object System.Text.StringBuilder
    foreach ($ch in $x.ToCharArray()) {
      $c = [int]$ch
      if ($ch -eq '"') { [void]$sb.Append('\"') }
      elseif ($ch -eq '\') { [void]$sb.Append('\\') }
      elseif ($c -lt 32 -or $c -gt 126) { [void]$sb.AppendFormat('\u{0:x4}', $c) }
      else { [void]$sb.Append($ch) }
    }
    return '"' + $sb.ToString() + '"'
  }
  $ic = [System.Globalization.CultureInfo]::InvariantCulture
  $jl = @()
  foreach ($b in $boxes) {
    $jw = @()
    foreach ($w in $b.w) {
      $jw += ('{{"t":{0},"x":{1},"y":{2},"w":{3},"h":{4}}}' -f (JsStr $w.t), $w.x.ToString('0.##', $ic), $w.y.ToString('0.##', $ic), $w.w.ToString('0.##', $ic), $w.h.ToString('0.##', $ic))
    }
    $jl += ('{{"w":[{0}]}}' -f ($jw -join ','))
  }
  $json = '[' + ($jl -join ',') + ']'
  Done (($lines -join "`r`n") + "`n@@WORDS@@`n" + $json)
} catch {
  Done ('ERROR: ' + $_.Exception.Message)
}
