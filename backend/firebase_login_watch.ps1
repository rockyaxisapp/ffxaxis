$ErrorActionPreference = 'SilentlyContinue'
Set-Location 'C:\Users\dcs\Desktop\Main-App\backend'
$z = 'C:\Users\dcs\Desktop\Main-App\backend\z.txt'
$done = 'C:\Users\dcs\Desktop\Main-App\backend\firebase_login_done.txt'
Remove-Item $done -ErrorAction SilentlyContinue
$node = 'C:\Program Files\nodejs\node.exe'
$cli = 'node_modules\firebase-tools\lib\bin\firebase.js'

for ($i = 0; $i -lt 240; $i++) {
  if (Test-Path $z) {
    $raw = Get-Content $z -Raw -ErrorAction SilentlyContinue
    if ($raw) {
      $code = $raw.Trim()
      if ($code.Length -gt 10) {
        "Found code at attempt $i" | Out-File -FilePath $done -Encoding utf8 -Append
        $out = & $node $cli login $code 2>&1 | Out-String
        $out | Out-File -FilePath $done -Encoding utf8 -Append
        Set-Content -Path $z -Value '' -NoNewline
        break
      }
    }
  }
  Start-Sleep -Seconds 3
}
