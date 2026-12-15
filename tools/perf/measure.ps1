# Desktop Studio resource measurement (Windows PowerShell 5.1, no admin, no extra tools).
#
# Starts the given build the way Windows does at sign-in (--autostart: studio window hidden), waits for it to
# settle, then samples the whole process tree: the Rust host and its WebView2 processes, kept apart.
#
#   powershell -ExecutionPolicy Bypass -File tools\perf\measure.ps1 -Exe "<path>\desktop-studio.exe" -Label before
#
# Rules it keeps: it only starts and stops Desktop Studio; it never touches desktop files or settings.
# Results: a JSON file per run in -Out (default .local\perf). Compare runs with: node tools/perf/compare.mjs <before.json> <after.json>
#
# What the numbers mean:
#   privateWS   private working set (RAM only this process uses; no shared pages): the RAM figure to compare.
#   privateBytes committed private memory (may be paged out; for the GPU process it includes GPU-mapped memory,
#               which is NOT the same as video memory in use).
#   workingSet  includes shared pages, so the sum over processes counts shared DLLs more than once.
#   cpuPct      share of ALL logical cores over the sampling window (Task Manager's way); cpuCorePct = of one core.
param(
  [Parameter(Mandatory = $true)][string]$Exe,
  [string]$Label = "run",
  [int]$Settle = 45,          # seconds after the windows are up before sampling starts
  [int]$Idle = 120,           # sampling window, seconds
  [int]$Step = 10,            # memory sample every N seconds (growth over time)
  [int]$StartupRuns = 3,
  [int]$SettingsCycles = 10,  # open + close the studio window this many times (0 = skip)
  [string]$Out = ""
)
$ErrorActionPreference = "Stop"
# ($PSScriptRoot is empty in param defaults on Windows PowerShell 5.1.)
if (-not $Out) { $Out = Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) ".local\perf" }
New-Item -ItemType Directory -Force $Out | Out-Null

Add-Type @"
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class Wn {
  public delegate bool EnumProc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr p);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  public static List<string> Visible(uint pid) {
    var r = new List<string>();
    EnumWindows((h, p) => { uint q; GetWindowThreadProcessId(h, out q); if (q == pid && IsWindowVisible(h)) { var s = new StringBuilder(256); GetWindowText(h, s, 256); r.Add(s.ToString()); } return true; }, IntPtr.Zero);
    return r;
  }
  public static IntPtr Find(uint pid, string title) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, p) => { uint q; GetWindowThreadProcessId(h, out q); if (q == pid) { var s = new StringBuilder(256); GetWindowText(h, s, 256); if (s.ToString() == title) { found = h; return false; } } return true; }, IntPtr.Zero);
    return found;
  }
}
"@

function Stop-Studio {
  Get-Process desktop-studio -ErrorAction SilentlyContinue | Stop-Process -Force -Confirm:$false
  $n = 0; while ((Get-Process desktop-studio -ErrorAction SilentlyContinue) -and $n -lt 50) { Start-Sleep -Milliseconds 200; $n++ }
  Start-Sleep -Seconds 2 # let WebView2 children exit
}

function Get-Tree([int]$root) {
  $all = Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, CommandLine, Name
  $ids = New-Object System.Collections.Generic.List[int]; $ids.Add($root)
  $more = $true
  while ($more) { $more = $false; foreach ($p in $all) { if ($ids.Contains([int]$p.ParentProcessId) -and -not $ids.Contains([int]$p.ProcessId)) { $ids.Add([int]$p.ProcessId); $more = $true } } }
  foreach ($i in $ids) {
    $p = $all | Where-Object ProcessId -eq $i
    $kind = "host"
    if ($p.Name -like "msedgewebview2*") {
      $kind = "webview-browser"
      if ($p.CommandLine -match "--type=([a-z-]+)") { $kind = $matches[1] }
      if ($p.CommandLine -match "--utility-sub-type=([a-zA-Z.]+)") { $kind = "utility:" + ($matches[1] -replace "\.mojom\.\w+$", "") }
    }
    [pscustomobject]@{ id = $i; kind = $kind }
  }
}

function Get-PrivateWS {
  $h = @{}
  foreach ($r in (Get-CimInstance Win32_PerfRawData_PerfProc_Process -Property IDProcess, WorkingSetPrivate)) { $h[[int]$r.IDProcess] = [int64]$r.WorkingSetPrivate }
  $h
}

function Snap($tree) {
  $pws = Get-PrivateWS
  foreach ($t in $tree) {
    $p = Get-Process -Id $t.id -ErrorAction SilentlyContinue
    if (-not $p) { continue }
    [pscustomobject]@{ id = $t.id; kind = $t.kind; cpuMs = $p.TotalProcessorTime.TotalMilliseconds; ws = $p.WorkingSet64; priv = $p.PrivateMemorySize64; pws = $pws[$t.id]; threads = $p.Threads.Count; handles = $p.HandleCount }
  }
}

function Start-Measured {
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $proc = Start-Process -FilePath $Exe -ArgumentList "--autostart" -PassThru
  $first = $null; $counts = @()
  while ($sw.Elapsed.TotalSeconds -lt 40) {
    $v = [Wn]::Visible([uint32]$proc.Id).Count
    if ($v -gt 0 -and -not $first) { $first = $sw.Elapsed.TotalMilliseconds }
    $counts += [pscustomobject]@{ t = $sw.Elapsed.TotalMilliseconds; n = $v }
    Start-Sleep -Milliseconds 100
  }
  $final = ($counts | Select-Object -Last 1).n
  # Startup = the moment the visible-window count reached its final value and stayed there.
  $ready = $null
  for ($i = $counts.Count - 1; $i -ge 0; $i--) { if ($counts[$i].n -ne $final) { break }; $ready = $counts[$i].t }
  # Also the first moment every window was up (a notch that shows and hides with the music, or a late widget window,
  # moves "stayed" later without the start being slow).
  $full = ($counts | Where-Object { $_.n -ge $final } | Select-Object -First 1).t
  [pscustomobject]@{ pid = $proc.Id; firstWindowMs = [math]::Round($first); allWindowsFirstMs = [math]::Round($full); allWindowsMs = [math]::Round($ready); windows = $final }
}

$result = [ordered]@{ label = $Label; exe = $Exe; when = (Get-Date).ToString("s"); cores = [Environment]::ProcessorCount
  os = (Get-CimInstance Win32_OperatingSystem).Caption + " " + (Get-CimInstance Win32_OperatingSystem).Version
  version = (Get-Item $Exe).VersionInfo.ProductVersion }

# 1. Startup, several runs (the first one is the coldest).
$starts = @()
for ($r = 1; $r -le $StartupRuns; $r++) {
  Stop-Studio
  $s = Start-Measured
  $starts += $s
  Write-Host "startup $r : first window $($s.firstWindowMs) ms, all $($s.windows) windows up at $($s.allWindowsFirstMs) ms, steady at $($s.allWindowsMs) ms"
}
$result.startup = $starts
$hostPid = $starts[-1].pid

# 2. Idle in the background (studio window hidden, as after sign-in).
Write-Host "settling $Settle s"; Start-Sleep -Seconds $Settle
$tree = Get-Tree $hostPid
$a = Snap $tree; $t0 = Get-Date
$growth = @()
$growth += [pscustomobject]@{ s = 0; pws = ($a | Measure-Object pws -Sum).Sum; priv = ($a | Measure-Object priv -Sum).Sum }
$elapsed = 0
while ($elapsed -lt $Idle) { Start-Sleep -Seconds $Step; $elapsed += $Step; $x = Snap $tree; $growth += [pscustomobject]@{ s = $elapsed; pws = ($x | Measure-Object pws -Sum).Sum; priv = ($x | Measure-Object priv -Sum).Sum } }
$b = Snap (Get-Tree $hostPid)
$secs = ((Get-Date) - $t0).TotalSeconds
$per = foreach ($p in $b) {
  $o = $a | Where-Object id -eq $p.id
  $cpu = if ($o) { $p.cpuMs - $o.cpuMs } else { $null }
  [pscustomobject]@{ kind = $p.kind; cpuMs = [math]::Round($cpu); cpuCorePct = if ($cpu -ne $null) { [math]::Round($cpu / ($secs * 10), 3) } else { $null }
    pwsMB = [math]::Round($p.pws / 1MB, 1); privMB = [math]::Round($p.priv / 1MB, 1); wsMB = [math]::Round($p.ws / 1MB, 1); threads = $p.threads; handles = $p.handles }
}
function Sum($rows, $f) { [math]::Round((($rows | Measure-Object $f -Sum).Sum), 1) }
$hostRow = $per | Where-Object kind -eq "host"
$web = $per | Where-Object kind -ne "host"
$result.idle = [ordered]@{
  seconds = [math]::Round($secs)
  processes = @($per).Count; renderers = @($per | Where-Object kind -eq "renderer").Count
  cpuPct = [math]::Round((Sum $per cpuMs) / ($secs * 10 * $result.cores), 3); cpuCorePctAll = [math]::Round((Sum $per cpuMs) / ($secs * 10), 2)
  host = $hostRow
  webview = [ordered]@{ cpuMs = Sum $web cpuMs; pwsMB = Sum $web pwsMB; privMB = Sum $web privMB; threads = Sum $web threads; handles = Sum $web handles }
  gpuProcessPrivMB = Sum ($per | Where-Object kind -eq "gpu-process") privMB
  totals = [ordered]@{ pwsMB = Sum $per pwsMB; privMB = Sum $per privMB; wsMB = Sum $per wsMB; threads = Sum $per threads; handles = Sum $per handles }
  perProcess = $per
  growth = $growth | ForEach-Object { [pscustomobject]@{ s = $_.s; pwsMB = [math]::Round($_.pws / 1MB, 1); privMB = [math]::Round($_.priv / 1MB, 1) } }
}
Write-Host ("idle: cpu {0}% of all cores, private WS {1} MB, private bytes {2} MB, {3} processes ({4} renderers), host threads {5}" -f $result.idle.cpuPct, $result.idle.totals.pwsMB, $result.idle.totals.privMB, $result.idle.processes, $result.idle.renderers, $hostRow.threads)

# 3. Studio window opened (a second launch shows it) and closed (hides to the tray), repeatedly.
if ($SettingsCycles -gt 0) {
  $before = Snap (Get-Tree $hostPid); $steps = @()
  for ($c = 1; $c -le $SettingsCycles; $c++) {
    Start-Process -FilePath $Exe | Out-Null; Start-Sleep -Seconds 4
    $h = [Wn]::Find([uint32]$hostPid, "Desktop Studio")
    if ($h -ne [IntPtr]::Zero) { [Wn]::PostMessage($h, 0x10, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null } # WM_CLOSE: hides
    Start-Sleep -Seconds 3
    # Every 10 cycles a reading after a short rest: still growing = a leak, levelling off = memory being reused.
    if ($c % 10 -eq 0) { Start-Sleep -Seconds 10; $steps += [math]::Round(((Snap (Get-Tree $hostPid) | Measure-Object pws -Sum).Sum) / 1MB, 1) }
  }
  Start-Sleep -Seconds 20
  $after = Snap (Get-Tree $hostPid)
  $result.settingsCycles = [ordered]@{ cycles = $SettingsCycles
    beforePwsMB = [math]::Round((($before | Measure-Object pws -Sum).Sum) / 1MB, 1); afterPwsMB = [math]::Round((($after | Measure-Object pws -Sum).Sum) / 1MB, 1)
    stepsPwsMB = $steps; beforeProcesses = @($before).Count; afterProcesses = @($after).Count
    hostHandlesBefore = ($before | Where-Object kind -eq host).handles; hostHandlesAfter = ($after | Where-Object kind -eq host).handles }
  Write-Host ("studio open/close x{0}: private WS {1} -> {2} MB (every 10: {5}), processes {3} -> {4}" -f $SettingsCycles, $result.settingsCycles.beforePwsMB, $result.settingsCycles.afterPwsMB, $result.settingsCycles.beforeProcesses, $result.settingsCycles.afterProcesses, ($steps -join " / "))
}

$file = Join-Path $Out ("{0}-{1}.json" -f $Label, (Get-Date -Format "yyyyMMdd-HHmmss"))
$result | ConvertTo-Json -Depth 6 | Set-Content -Encoding utf8 $file
Write-Host "saved $file"
