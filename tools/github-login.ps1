# GitHub の公式ツール(GitHub CLI)を入れて、ログインする
$exe = Join-Path $env:ProgramFiles 'GitHub CLI\gh.exe'
$find = { $c = Get-Command gh.exe -ErrorAction SilentlyContinue; if ($c) { $c.Source } elseif (Test-Path -LiteralPath $exe) { $exe } }
$gh = & $find
if (-not $gh) {
  Write-Host '■ 1/2  GitHub の公式ツール「GitHub CLI」を入れます。'
  Write-Host '   確認が出たら「Y」または「はい」を選んでください。'
  winget install --id GitHub.cli --exact --source winget
  $gh = & $find
  if (-not $gh) { Write-Host '入れられませんでした。表示された内容を Claude に伝えてください。'; Read-Host 'Enterキーで閉じます'; exit 1 }
}
& $gh auth status --hostname github.com *> $null
if ($LASTEXITCODE -ne 0) {
  Write-Host ''
  Write-Host '■ 2/2  GitHub にログインします。'
  Write-Host '   1. 「Authenticate Git with your GitHub credentials?」と聞かれたら、そのまま Enter を押します。'
  Write-Host '   2. 「one-time code: XXXX-XXXX」の8文字を控えて、Enter を押します。'
  Write-Host '   3. 開いたブラウザで、その8文字を入力し、緑のボタン(Authorize)を押します。'
  Write-Host ''
  & $gh auth login --hostname github.com --git-protocol https --web --scopes workflow
}
& $gh auth status --hostname github.com *> $null
if ($LASTEXITCODE -eq 0) { Write-Host ''; Write-Host 'ログインできています。Claude に「ログインしました」と伝えてください。' }
else { Write-Host ''; Write-Host 'ログインが終わっていません。もう一度このファイルを開いてください。' }
Read-Host 'Enterキーで閉じます'
