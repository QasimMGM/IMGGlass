# Screen capture helper.
# args: <out file> <action> [args...]
#   screen <png path>              -> whole virtual screen; result "x|y|w|h"
#   desktop <png path> [delay s]   -> bare Windows desktop: all windows minimised, shot taken, windows restored
#   windows                        -> list of visible windows, one per line: handle|title|x|y|w|h
#   window <hwnd> <png path>       -> capture one window (brought to front); result "x|y|w|h"
#   scroll <hwnd> <notches>        -> scroll the window down by mouse wheel notches
#   elements <hwnd>                -> UI elements of a window: x|y|w|h|type|name (screen coordinates)
#   scrollcap <hwnd> <out prefix> <message> -> scroll the window and save a frame after each step;
#                                     Enter = finish and keep, Esc = cancel; result "ENTER|n", "END|n" or "ESC|0"
param([string]$Out, [string]$Action, [string]$A1, [string]$A2, [string]$A3)
$utf8 = New-Object System.Text.UTF8Encoding($false)
function Done([string]$text) { [System.IO.File]::WriteAllText($Out, $text, $utf8) }
try {
  Add-Type -AssemblyName System.Drawing
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Collections.Generic;
public class PVWin {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out RECT r);
  [StructLayout(LayoutKind.Sequential)] public struct PT { public int X, Y; }
  [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h, ref PT p);
  // the inside of the window only (no title bar, borders or shadow) so stitched frames have no seams
  public static RECT Client(IntPtr h) { RECT c; GetClientRect(h, out c); PT p; p.X = 0; p.Y = 0; ClientToScreen(h, ref p); RECT r; r.Left = p.X; r.Top = p.Y; r.Right = p.X + c.Right; r.Bottom = p.Y + c.Bottom; return r; }
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int k);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] public static extern IntPtr FindWindow(string c, string n);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);
  public static bool Cloaked(IntPtr h) { int v; return DwmGetWindowAttribute(h, 14, out v, 4) == 0 && v != 0; }
  public static bool ToolWin(IntPtr h) { return (GetWindowLong(h, -20) & 0x80) != 0; }
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint flags);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int s);
  // visible frame of the window (without the invisible resize borders / shadow)
  public static RECT Frame(IntPtr h) { RECT r; if (DwmGetWindowAttribute(h, 9, out r, 16) != 0) GetWindowRect(h, out r); return r; }
  public static uint Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, int d, UIntPtr e);
  public static List<IntPtr> Windows() {
    var list = new List<IntPtr>();
    EnumWindows((h, p) => { if (IsWindowVisible(h) && !IsIconic(h) && GetWindowTextLength(h) > 0 && !Cloaked(h) && !ToolWin(h)) list.Add(h); return true; }, IntPtr.Zero);
    return list;
  }
  public static string Title(IntPtr h) { var sb = new StringBuilder(GetWindowTextLength(h) + 1); GetWindowText(h, sb, sb.Capacity); return sb.ToString(); }
}
"@
  [void][PVWin]::SetProcessDPIAware()

  function Grab([int]$x, [int]$y, [int]$w, [int]$h, [string]$path) {
    $bmp = New-Object System.Drawing.Bitmap($w, $h)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.CopyFromScreen($x, $y, 0, 0, (New-Object System.Drawing.Size($w, $h)))
    $g.Dispose()
    $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
  }

  if ($Action -eq 'screen') {
    $b = [System.Windows.Forms.SystemInformation]::VirtualScreen
    Grab $b.X $b.Y $b.Width $b.Height $A1
    Done ("$($b.X)|$($b.Y)|$($b.Width)|$($b.Height)")
  }
  elseif ($Action -eq 'desktop') {
    $b = [System.Windows.Forms.SystemInformation]::VirtualScreen
    $sh = New-Object -ComObject Shell.Application
    try {
      $sh.MinimizeAll()
      $wait = 1100
      if ($A2) { try { $wait += [int]([double]$A2 * 1000) } catch {} }
      Start-Sleep -Milliseconds $wait
      Grab $b.X $b.Y $b.Width $b.Height $A1
    } finally {
      try { $sh.UndoMinimizeALL() } catch {}
    }
    Done ("$($b.X)|$($b.Y)|$($b.Width)|$($b.Height)")
  }
  elseif ($Action -eq 'windows') {
    $lines = @()
    foreach ($h in [PVWin]::Windows()) {
      $r = New-Object PVWin+RECT
      [void][PVWin]::GetWindowRect($h, [ref]$r)
      $fr = [PVWin]::Frame($h)
      $r = $fr
      $w = $r.Right - $r.Left; $ht = $r.Bottom - $r.Top
      if ($w -lt 80 -or $ht -lt 60) { continue }
      $pn = ''
      try { $pn = (Get-Process -Id ([PVWin]::Pid($h)) -ErrorAction Stop).ProcessName } catch {}
      $title = ([PVWin]::Title($h) -replace '\|', ' ').Trim()
      if ($title -eq 'Program Manager' -or $title -eq 'Windows Input Experience' -or $title -eq 'Microsoft Text Input Application') { continue }
      $lines += ("{0}|{1}|{2}|{3}|{4}|{5}|{6}" -f $h.ToInt64(), $title, $r.Left, $r.Top, $w, $ht, $pn)
    }
    $b = [System.Windows.Forms.SystemInformation]::VirtualScreen
    $lines += ("desktop|@@DESKTOP@@|{0}|{1}|{2}|{3}" -f $b.X, $b.Y, $b.Width, $b.Height)
    Done ($lines -join "`n")
  }
  elseif ($Action -eq 'window' -and $A1 -eq 'desktop') {
    $b = [System.Windows.Forms.SystemInformation]::VirtualScreen
    Start-Sleep -Milliseconds 300
    Grab $b.X $b.Y $b.Width $b.Height $A2
    Done ("{0}|{1}|{2}|{3}" -f $b.X, $b.Y, $b.Width, $b.Height)
  }
  elseif ($Action -eq 'window') {
    $h = [IntPtr][Int64]$A1
    if ([PVWin]::IsIconic($h)) { [void][PVWin]::ShowWindow($h, 9); Start-Sleep -Milliseconds 500 }  # restore only if minimized; never un-maximize
    $rect = New-Object PVWin+RECT
    [void][PVWin]::GetWindowRect($h, [ref]$rect)
    $fr = [PVWin]::Frame($h)
    $fw = $fr.Right - $fr.Left; $fh = $fr.Bottom - $fr.Top
    $ok = $false
    # 1) ask the window to paint itself: works even when other windows cover it
    try {
      $ww = $rect.Right - $rect.Left; $wh = $rect.Bottom - $rect.Top
      $full = New-Object System.Drawing.Bitmap($ww, $wh)
      $g = [System.Drawing.Graphics]::FromImage($full)
      $hdc = $g.GetHdc()
      $pr = [PVWin]::PrintWindow($h, $hdc, 2)
      $g.ReleaseHdc($hdc); $g.Dispose()
      if ($pr) {
        $ox = [Math]::Max(0, $fr.Left - $rect.Left); $oy = [Math]::Max(0, $fr.Top - $rect.Top)
        $cw = [Math]::Min($fw, $ww - $ox); $ch = [Math]::Min($fh, $wh - $oy)
        $crop = $full.Clone((New-Object System.Drawing.Rectangle($ox, $oy, $cw, $ch)), $full.PixelFormat)
        # a blank (single colour) result means the window cannot be printed this way
        $seen = @{}
        for ($yy = 0; $yy -lt 12; $yy++) { for ($xx = 0; $xx -lt 12; $xx++) {
          $px = $crop.GetPixel([int]($xx * ($cw - 1) / 11), [int]($yy * ($ch - 1) / 11)); $seen[$px.ToArgb()] = 1 } }
        if ($seen.Count -gt 3) { $crop.Save($A2, [System.Drawing.Imaging.ImageFormat]::Png); $ok = $true }
        $crop.Dispose()
      }
      $full.Dispose()
    } catch {}
    # 2) fall back to bringing it to the front and copying the screen
    if (-not $ok) {
      [void][PVWin]::SetForegroundWindow($h)
      Start-Sleep -Milliseconds 600
      $fr = [PVWin]::Frame($h)
      $fw = $fr.Right - $fr.Left; $fh = $fr.Bottom - $fr.Top
      Grab $fr.Left $fr.Top $fw $fh $A2
    }
    Done ("{0}|{1}|{2}|{3}" -f $fr.Left, $fr.Top, $fw, $fh)
  }
  elseif ($Action -eq 'scroll') {
    $h = [IntPtr][Int64]$A1
    $r = New-Object PVWin+RECT
    [void][PVWin]::GetWindowRect($h, [ref]$r)
    [void][PVWin]::SetCursorPos([int](($r.Left + $r.Right) / 2), [int](($r.Top + $r.Bottom) / 2))
    [PVWin]::mouse_event(0x0800, 0, 0, -120 * [int]$A2, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 500
    Done 'OK'
  }
  elseif ($Action -eq 'elements') {
    Add-Type -AssemblyName UIAutomationClient
    Add-Type -AssemblyName UIAutomationTypes
    $AE = [System.Windows.Automation.AutomationElement]
    $CT = [System.Windows.Automation.ControlType]
    $h = [IntPtr][Int64]$A1
    $root = $AE::FromHandle($h)
    $types = @($CT::Pane, $CT::ToolBar, $CT::MenuBar, $CT::StatusBar, $CT::TitleBar, $CT::Tab, $CT::Group, $CT::Document, $CT::List, $CT::Tree, $CT::Table, $CT::DataGrid, $CT::Edit, $CT::Image, $CT::Button, $CT::ScrollBar, $CT::Header, $CT::Window, $CT::Menu, $CT::SplitButton, $CT::ComboBox, $CT::Text)
    $conds = @()
    foreach ($ty in $types) { $conds += (New-Object System.Windows.Automation.PropertyCondition($AE::ControlTypeProperty, $ty)) }
    $cond = New-Object System.Windows.Automation.OrCondition($conds)
    $found = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)
    $lines = @()
    $n = 0
    foreach ($e in $found) {
      if ($n -ge 1200) { break }
      try {
        $c = $e.Current
        if ($c.IsOffscreen) { continue }
        $r = $c.BoundingRectangle
        if ($r.IsEmpty -or [double]::IsInfinity($r.Width) -or $r.Width -lt 10 -or $r.Height -lt 10) { continue }
        $ty = $c.ControlType.ProgrammaticName -replace '^ControlType\.', ''
        $nm = ($c.Name -replace '[\|\r\n]', ' ')
        if ($nm.Length -gt 40) { $nm = $nm.Substring(0, 40) }
        $lines += ("{0}|{1}|{2}|{3}|{4}|{5}" -f [int]$r.X, [int]$r.Y, [int]$r.Width, [int]$r.Height, $ty, $nm)
        $n++
      } catch {}
    }
    Done ($lines -join "`n")
  }
  elseif ($Action -eq 'scrollcap') {
    $h = [IntPtr][Int64]$A1
    if ([PVWin]::IsIconic($h)) { [void][PVWin]::ShowWindow($h, 9) }  # restore only if minimized; never un-maximize
    [void][PVWin]::SetForegroundWindow($h)
    Start-Sleep -Milliseconds 450
    $r = New-Object PVWin+RECT
    $r = [PVWin]::Client($h)
    $w = $r.Right - $r.Left; $ht = $r.Bottom - $r.Top
    # small always-on-top notice (hidden while a frame is grabbed)
    $form = New-Object System.Windows.Forms.Form
    $form.FormBorderStyle = 'None'; $form.TopMost = $true; $form.ShowInTaskbar = $false; $form.StartPosition = 'Manual'
    $form.BackColor = [System.Drawing.Color]::FromArgb(20, 24, 33); $form.Opacity = 0.92
    $lbl = New-Object System.Windows.Forms.Label
    $lbl.Text = $A3; $lbl.ForeColor = [System.Drawing.Color]::White; $lbl.AutoSize = $true
    $lbl.Font = New-Object System.Drawing.Font('Segoe UI', 11)
    $lbl.Padding = New-Object System.Windows.Forms.Padding(14, 8, 14, 8)
    $form.Controls.Add($lbl)
    $form.AutoSize = $true
    $scr = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $form.Location = New-Object System.Drawing.Point(([int]($scr.Left + $scr.Width / 2 - 200)), ($scr.Top + 6))
    $form.Show()
    [System.Windows.Forms.Application]::DoEvents()
    [void][PVWin]::GetAsyncKeyState(13); [void][PVWin]::GetAsyncKeyState(27)
    $prev = $null
    $count = 0
    $result = 'END'
    function SameBmp($a, $b) {
      $dx = [Math]::Max(1, [int]($a.Width / 48)); $dy = [Math]::Max(1, [int]($a.Height / 48))
      for ($y = 0; $y -lt $a.Height; $y += $dy) { for ($x = 0; $x -lt $a.Width; $x += $dx) {
        $p = $a.GetPixel($x, $y); $q = $b.GetPixel($x, $y)
        if ([Math]::Abs($p.R - $q.R) + [Math]::Abs($p.G - $q.G) + [Math]::Abs($p.B - $q.B) -gt 6) { return $false }
      } }
      return $true
    }
    for ($i = 0; $i -lt 80; $i++) {
      $form.Hide(); [System.Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 80
      # grab until two consecutive grabs are identical, so smooth-scrolling animations have finished
      $bmp = $null
      for ($try = 0; $try -lt 8; $try++) {
        $nb = New-Object System.Drawing.Bitmap($w, $ht)
        $g = [System.Drawing.Graphics]::FromImage($nb)
        $g.CopyFromScreen($r.Left, $r.Top, 0, 0, (New-Object System.Drawing.Size($w, $ht)))
        $g.Dispose()
        if ($bmp -ne $null -and (SameBmp $bmp $nb)) { $nb.Dispose(); break }
        if ($bmp -ne $null) { $bmp.Dispose() }
        $bmp = $nb
        Start-Sleep -Milliseconds 120
      }
      $form.Show(); [System.Windows.Forms.Application]::DoEvents()
      if ($prev -ne $null -and (SameBmp $prev $bmp)) { $bmp.Dispose(); break }
      $bmp.Save(("{0}_{1:D3}.png" -f $A2, $count), [System.Drawing.Imaging.ImageFormat]::Png)
      $count++
      if ($prev -ne $null) { $prev.Dispose() }
      $prev = $bmp
      # scroll, and watch Enter / Esc while the page settles
      [void][PVWin]::SetCursorPos([int](($r.Left + $r.Right) / 2), [int](($r.Top + $r.Bottom) / 2))
      [PVWin]::mouse_event(0x0800, 0, 0, -120 * 3, [UIntPtr]::Zero)
      $stop = ''
      for ($k = 0; $k -lt 8; $k++) {
        Start-Sleep -Milliseconds 50
        [System.Windows.Forms.Application]::DoEvents()
        if (([PVWin]::GetAsyncKeyState(27) -band 0x8001) -ne 0) { $stop = 'ESC'; break }
        if (([PVWin]::GetAsyncKeyState(13) -band 0x8001) -ne 0) { $stop = 'ENTER'; break }
      }
      if ($stop -ne '') { $result = $stop; break }
    }
    $form.Close()
    if ($prev -ne $null) { $prev.Dispose() }
    if ($result -eq 'ESC') { $count = 0 }
    Done ("{0}|{1}" -f $result, $count)
  }
  else { Done 'ERROR: unknown action' }
} catch {
  Done ('ERROR: ' + $_.Exception.Message)
}
