Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Image]::FromFile((Resolve-Path 'C:\Users\dcs\Desktop\Main-App\assets\images\app-logo.jpeg'))
$sizes = @{ 'drawable-mdpi'=288; 'drawable-hdpi'=432; 'drawable-xhdpi'=576; 'drawable-xxhdpi'=864; 'drawable-xxxhdpi'=1152 }
$scale = 0.70   # logo larger but still inside the Android 12 circle safe area
$files = Get-ChildItem 'C:\Users\dcs\Desktop\Main-App\android\app\src\main\res' -Recurse -Filter 'splashscreen_logo.png'
foreach ($f in $files) {
  $d = $f.Directory.Name -replace 'drawable-night-','drawable-'
  $t = $sizes[$d]
  if (-not $t) { $t = 1152 }
  $side = [int]($t * $scale)
  $bmp = New-Object System.Drawing.Bitmap($t, $t, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.Clear([System.Drawing.Color]::FromArgb(255, 5, 7, 13))
  $x = [int](($t - $side) / 2)
  $y = [int](($t - $side) / 2)
  $g.DrawImage($src, $x, $y, $side, $side)
  $g.Dispose()
  $tmp = Join-Path $env:TEMP 'sl.png'
  $bmp.Save($tmp, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  Copy-Item $tmp $f.FullName -Force
  Remove-Item $tmp
  Write-Output ("{0} -> {1}px canvas, logo {2}px" -f $f.Directory.Name, $t, $side)
}
$src.Dispose()
Write-Output 'DONE'