# Builds the Microsoft Store package from the release exe.
#   npx tauri build          (signing key set, see README)
#   powershell -ExecutionPolicy Bypass -File store\build-msix.ps1
# Put the values from Partner Center > Product identity into store\identity.json first.
# The result is NOT signed: Microsoft signs it after the upload is approved.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$out = Join-Path $root 'src-tauri\target\msix'
$layout = Join-Path $out 'layout'
$sdk = Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\bin\10.*\x64\makeappx.exe' | Sort-Object FullName | Select-Object -Last 1 -Expand DirectoryName
$exe = Join-Path $root 'src-tauri\target\release\desktop-studio.exe'
$id = Get-Content (Join-Path $PSScriptRoot 'identity.json') -Raw | ConvertFrom-Json
$appVersion = (Get-Content (Join-Path $root 'src-tauri\tauri.conf.json') -Raw | ConvertFrom-Json).version
if ((Get-Item $exe).VersionInfo.FileVersion -ne $appVersion) { throw "The release exe is not version $appVersion. Run: npx tauri build" }

# The Store does not accept versions that start with 0 and reserves the last number: 0.1.5 becomes 1.1.5.0.
$v = $appVersion.Split('.')
$version = "$([int]$v[0] + 1).$($v[1]).$($v[2]).0"

if (Test-Path $layout) { Remove-Item $layout -Recurse -Force }
New-Item -ItemType Directory -Force "$layout\Assets" | Out-Null
Copy-Item $exe $layout

Add-Type -AssemblyName System.Drawing
$src = [Drawing.Image]::FromFile((Join-Path $root 'src-tauri\app-icon.png'))
function Write-Logo([string]$name, [int]$w, [int]$h, [double]$fill) {
  $b = New-Object Drawing.Bitmap $w, $h
  $g = [Drawing.Graphics]::FromImage($b)
  $g.InterpolationMode = 'HighQualityBicubic'; $g.PixelOffsetMode = 'HighQuality'
  $s = [int]([Math]::Min($w, $h) * $fill)
  $g.DrawImage($src, [int](($w - $s) / 2), [int](($h - $s) / 2), $s, $s)
  $g.Dispose(); $b.Save("$layout\Assets\$name.png", [Drawing.Imaging.ImageFormat]::Png); $b.Dispose()
}
foreach ($scale in 100, 200, 400) {
  $k = $scale / 100
  Write-Logo "StoreLogo.scale-$scale" (50 * $k) (50 * $k) 1
  Write-Logo "Square44x44Logo.scale-$scale" (44 * $k) (44 * $k) 1
  Write-Logo "Square150x150Logo.scale-$scale" (150 * $k) (150 * $k) 0.5
  Write-Logo "Wide310x150Logo.scale-$scale" (310 * $k) (150 * $k) 0.5
}
foreach ($px in 16, 24, 32, 48, 256) {
  Write-Logo "Square44x44Logo.targetsize-$px" $px $px 1
  Write-Logo "Square44x44Logo.targetsize-${px}_altform-unplated" $px $px 1
}
$src.Dispose()

$xml = Get-Content (Join-Path $PSScriptRoot 'AppxManifest.template.xml') -Raw
$values = @{ name = $id.name; publisher = $id.publisher; publisherDisplayName = $id.publisherDisplayName; displayName = $id.displayName; version = $version }
foreach ($k in $values.Keys) { $xml = $xml.Replace("{{$k}}", [Security.SecurityElement]::Escape($values[$k])) }
[IO.File]::WriteAllText("$layout\AppxManifest.xml", $xml, (New-Object Text.UTF8Encoding $false))

& "$sdk\makepri.exe" createconfig /cf "$out\priconfig.xml" /dq en-US /o | Out-Null
# One package, not a bundle: keep every icon size in resources.pri instead of separate resource packages.
$cfg = New-Object Xml.XmlDocument
$cfg.Load("$out\priconfig.xml")
$p = $cfg.SelectSingleNode('/resources/packaging')
if ($p) { [void]$p.ParentNode.RemoveChild($p) }
$cfg.Save("$out\priconfig.xml")
& "$sdk\makepri.exe" new /pr $layout /cf "$out\priconfig.xml" /of "$layout\resources.pri" /mn "$layout\AppxManifest.xml" /o | Out-Null
if ($LASTEXITCODE) { throw 'makepri failed' }
$msix = Join-Path $out "DesktopStudio_${version}_x64.msix"
& "$sdk\makeappx.exe" pack /d $layout /p $msix /o
if ($LASTEXITCODE) { throw 'makeappx failed' }
if ($id.publisherDisplayName -eq 'PLACEHOLDER') { Write-Warning 'store\identity.json still has placeholders: this package can not be uploaded yet.' }
$msix
