Add-Type -AssemblyName System.Drawing

$root = (Get-Location).Path
$srcPath = Join-Path $root 'app-icon.jpeg'
if (-not (Test-Path $srcPath)) { throw "app-icon.jpeg not found" }
$src = [System.Drawing.Image]::FromFile($srcPath)

function New-HQ([int]$w, [int]$h) {
  $bmp = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  return $bmp
}
function Get-G([System.Drawing.Bitmap]$bmp) {
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  return $g
}
function Draw-Cover([System.Drawing.Graphics]$g, [System.Drawing.Image]$img, [int]$x, [int]$y, [int]$w, [int]$h) {
  $sw = $img.Width; $sh = $img.Height
  $scale = [Math]::Max($w / $sw, $h / $sh)
  $dw = [int][Math]::Round($sw * $scale); $dh = [int][Math]::Round($sh * $scale)
  $dx = $x + [int][Math]::Round(($w - $dw) / 2); $dy = $y + [int][Math]::Round(($h - $dh) / 2)
  $g.DrawImage($img, (New-Object System.Drawing.Rectangle($dx, $dy, $dw, $dh)), (New-Object System.Drawing.Rectangle(0, 0, $sw, $sh)), [System.Drawing.GraphicsUnit]::Pixel)
}

# Rounded-square splash icon (transparent outside) for the Expo splash screen plugin.
function New-SplashIcon([int]$size, [string]$relPath) {
  $bmp = New-HQ $size $size
  $g = Get-G $bmp
  $g.Clear([System.Drawing.Color]::Transparent)
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $r = [int][Math]::Round($size * 0.24)
  $d = $r * 2
  $path.AddArc(0, 0, $d, $d, 180, 90)
  $path.AddArc($size - $d, 0, $d, $d, 270, 90)
  $path.AddArc($size - $d, $size - $d, $d, $d, 0, 90)
  $path.AddArc(0, $size - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  $g.SetClip($path)
  Draw-Cover $g $src 0 0 $size $size
  $g.ResetClip()
  $g.Dispose(); $path.Dispose()
  $full = Join-Path $root $relPath
  New-Item -ItemType Directory -Force -Path (Split-Path $full -Parent) | Out-Null
  $bmp.Save($full, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  Write-Output ("splash icon {0} ({1})" -f $relPath, $size)
}

New-SplashIcon 1024 'assets/splash-icon.png'

# Native Android splash logo (legacy Android 11 / pre-SplashScreen-API fallback) — same artwork,
# sized at 288dp-ish per density bucket (logo is shown at 200dp in windowSplashScreenAnimatedIcon).
$densities = @(
  @{ name = 'drawable-mdpi'; px = 144 },
  @{ name = 'drawable-hdpi'; px = 216 },
  @{ name = 'drawable-xhdpi'; px = 288 },
  @{ name = 'drawable-xxhdpi'; px = 432 },
  @{ name = 'drawable-xxxhdpi'; px = 576 }
)
foreach ($d in $densities) {
  New-SplashIcon $d.px ("android/app/src/main/res/{0}/splashscreen_logo.png" -f $d.name)
}

$src.Dispose()
Write-Output 'SPLASH GENERATION DONE'