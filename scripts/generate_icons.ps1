Add-Type -AssemblyName System.Drawing

$root = (Get-Location).Path
$srcPath = Join-Path $root 'app-icon.jpeg'
if (-not (Test-Path $srcPath)) { throw "app-icon.jpeg not found at $srcPath" }

$src = [System.Drawing.Image]::FromFile($srcPath)

function New-HighQualityBitmap([int]$w, [int]$h, [System.Drawing.Imaging.PixelFormat]$fmt = [System.Drawing.Imaging.PixelFormat]::Format32bppArgb) {
  return New-Object System.Drawing.Bitmap($w, $h, $fmt)
}

function Get-Graphics([System.Drawing.Bitmap]$bmp) {
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  return $g
}

function Save-Png([System.Drawing.Bitmap]$bmp, [string]$relPath) {
  $out = Join-Path $root $relPath
  $dir = Split-Path $out -Parent
  if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
  $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
  Write-Output ("wrote {0} ({1}x{2})" -f $relPath, $bmp.Width, $bmp.Height)
}

function Draw-Cover([System.Drawing.Graphics]$g, [System.Drawing.Image]$img, [int]$x, [int]$y, [int]$w, [int]$h) {
  # aspect-fill (cover) crop
  $sw = $img.Width; $sh = $img.Height
  $scale = [Math]::Max($w / $sw, $h / $sh)
  $dw = [int][Math]::Round($sw * $scale); $dh = [int][Math]::Round($sh * $scale)
  $dx = $x + [int][Math]::Round(($w - $dw) / 2); $dy = $y + [int][Math]::Round(($h - $dh) / 2)
  $dst = New-Object System.Drawing.Rectangle($dx, $dy, $dw, $dh)
  $srcRect = New-Object System.Drawing.Rectangle(0, 0, $sw, $sh)
  $g.DrawImage($img, $dst, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
}

# ---------- 1. iOS / Expo icon: 1024x1024, opaque (no alpha) ----------
$bmp = New-HighQualityBitmap 1024 1024 ([System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
$g = Get-Graphics $bmp
Draw-Cover $g $src 0 0 1024 1024
$g.Dispose()
Save-Png $bmp 'assets/icon.png'
$bmp.Dispose()

# ---------- 2. favicon 48x48 ----------
$bmp = New-HighQualityBitmap 48 48
$g = Get-Graphics $bmp
Draw-Cover $g $src 0 0 48 48
$g.Dispose()
Save-Png $bmp 'assets/favicon.png'
$bmp.Dispose()

# ---------- 3. Adaptive foreground: 432x432 canvas (108dp @ xxxhdpi = 432px), logo in safe zone ----------
# Adaptive icons: 108dp canvas, 72dp visible, safe zone 66dp. We scale the artwork to ~76% of the canvas,
# centered, and make the outer corners transparent so the background layer shows.
function New-AdaptiveForeground([int]$size, [string]$relPath, [double]$scaleFactor) {
  $bmp = New-HighQualityBitmap $size $size
  $g = Get-Graphics $bmp
  $g.Clear([System.Drawing.Color]::Transparent)
  $inner = [int][Math]::Round($size * $scaleFactor)
  $off = [int][Math]::Round(($size - $inner) / 2)
  # Rounded-square mask for the artwork
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $r = [int][Math]::Round($inner * 0.22)
  $d = $r * 2
  $path.AddArc($off, $off, $d, $d, 180, 90)
  $path.AddArc($off + $inner - $d, $off, $d, $d, 270, 90)
  $path.AddArc($off + $inner - $d, $off + $inner - $d, $d, $d, 0, 90)
  $path.AddArc($off, $off + $inner - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  $g.SetClip($path)
  Draw-Cover $g $src $off $off $inner $inner
  $g.ResetClip()
  $g.Dispose(); $path.Dispose()
  Save-Png $bmp $relPath
  $bmp.Dispose()
}

# Android adaptive foreground (432) + pre-masked legacy icons for each density
New-AdaptiveForeground 432 'assets/android-icon-foreground.png' 0.82

# Adaptive background: brand dark blue gradient-ish solid color with subtle glow (matches icon background)
function New-AdaptiveBackground([int]$size, [string]$relPath) {
  $bmp = New-HighQualityBitmap $size $size
  $g = Get-Graphics $bmp
  $rect = New-Object System.Drawing.Rectangle(0, 0, $size, $size)
  $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush($rect, [System.Drawing.Color]::FromArgb(255, 8, 22, 48), [System.Drawing.Color]::FromArgb(255, 4, 10, 22), 45.0)
  $g.FillRectangle($brush, $rect)
  $brush.Dispose()
  $g.Dispose()
  Save-Png $bmp $relPath
  $bmp.Dispose()
}
New-AdaptiveBackground 432 'assets/android-icon-background.png'

# Monochrome adaptive icon: white silhouette of the artwork using luminance -> alpha (transparent bg)
function New-Monochrome([int]$size, [string]$relPath) {
  # Render the source to $size, then threshold luminance into white-on-transparent.
  $tmp = New-HighQualityBitmap $size $size
  $g = Get-Graphics $tmp
  Draw-Cover $g $src 0 0 $size $size
  $g.Dispose()
  $mono = New-HighQualityBitmap $size $size
  for ($y = 0; $y -lt $size; $y++) {
    for ($x = 0; $x -lt $size; $x++) {
      $c = $tmp.GetPixel($x, $y)
      $lum = 0.299 * $c.R + 0.587 * $c.G + 0.114 * $c.B
      if ($lum -gt 150) {
        $mono.SetPixel($x, $y, [System.Drawing.Color]::FromArgb(255, 255, 255, 255))
      }
    }
  }
  $tmp.Dispose()
  Save-Png $mono $relPath
  $mono.Dispose()
}
New-Monochrome 432 'assets/android-icon-monochrome.png'

# ---------- 4. Legacy (pre-v26) launcher icons + round icons per density ----------
# Android launcher px sizes: mdpi 48, hdpi 72, xhdpi 96, xxhdpi 144, xxxhdpi 192.
# Round icons use a circular clip.
$densities = @(
  @{ name = 'mipmap-mdpi';    size = 48  },
  @{ name = 'mipmap-hdpi';    size = 72  },
  @{ name = 'mipmap-xhdpi';   size = 96  },
  @{ name = 'mipmap-xxhdpi';  size = 144 },
  @{ name = 'mipmap-xxxhdpi'; size = 192 }
)

function New-RoundedIcon([int]$size, [bool]$round, [string]$relPath) {
  $bmp = New-HighQualityBitmap $size $size
  $g = Get-Graphics $bmp
  $g.Clear([System.Drawing.Color]::Transparent)
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  if ($round) {
    $path.AddEllipse(0, 0, $size, $size)
  } else {
    $r = [int][Math]::Round($size * 0.22)
    $d = $r * 2
    $path.AddArc(0, 0, $d, $d, 180, 90)
    $path.AddArc($size - $d, 0, $d, $d, 270, 90)
    $path.AddArc($size - $d, $size - $d, $d, $d, 0, 90)
    $path.AddArc(0, $size - $d, $d, $d, 90, 90)
    $path.CloseFigure()
  }
  $g.SetClip($path)
  Draw-Cover $g $src 0 0 $size $size
  $g.ResetClip()
  $g.Dispose(); $path.Dispose()
  Save-Png $bmp $relPath
  $bmp.Dispose()
}

foreach ($d in $densities) {
  $s = $d.size
  New-RoundedIcon $s $false ("android/app/src/main/res/{0}/ic_launcher.png" -f $d.name)
  New-RoundedIcon $s $true  ("android/app/src/main/res/{0}/ic_launcher_round.png" -f $d.name)
  # Also refresh the adaptive foreground/background/monochrome bitmaps for each density.
  # Foreground layer is 108dp: mdpi 108, hdpi 162, xhdpi 216, xxhdpi 324, xxxhdpi 432.
  $fg = [int][Math]::Round($s * 2.25)
  New-AdaptiveForeground $fg ("android/app/src/main/res/{0}/ic_launcher_foreground.png" -f $d.name) 0.82
  New-AdaptiveBackground $fg ("android/app/src/main/res/{0}/ic_launcher_background.png" -f $d.name)
  New-Monochrome $fg ("android/app/src/main/res/{0}/ic_launcher_monochrome.png" -f $d.name)
}

$src.Dispose()
Write-Output 'ICON GENERATION DONE'