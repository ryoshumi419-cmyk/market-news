# Windowsへのサインイン時に自動で起動するかどうかを切り替える（スタートアップにショートカットを置く／消す）
param([string]$Dir = [Environment]::GetFolderPath('Startup'))
$root = Split-Path $PSScriptRoot -Parent
$link = Join-Path $Dir 'MarketNews.lnk'
if (Test-Path -LiteralPath $link) {
  Remove-Item -LiteralPath $link
  Write-Host '自動起動を「オフ」にしました。'
} else {
  $s = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
  $s.TargetPath = Join-Path $root 'start.bat'
  $s.Arguments = 'quiet'
  $s.WorkingDirectory = $root
  $s.WindowStyle = 7
  $s.Save()
  Write-Host '自動起動を「オン」にしました。次にWindowsへサインインしたときから、最小化した状態で起動します。'
  Write-Host 'もう一度実行すると「オフ」に戻ります。'
}
