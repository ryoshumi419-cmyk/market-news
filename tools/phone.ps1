# スマホからこのアプリを開けるようにする（もう一度実行すると元に戻せる）
#  ・今つないでいる自宅のWi-Fiを「プライベート ネットワーク」にする
#  ・Windowsファイアウォールで、同じWi-Fiの機器からアプリ(node.exe のポート3000)への接続だけを許可する
#  「プライベート」にしたネットワークでだけ有効なので、外出先のWi-Fiでは開かない
param([switch]$Preview)
$ErrorActionPreference = 'Stop'
$name = 'MarketNews-Phone'
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin -and -not $Preview) {
  try { Start-Process powershell.exe -Verb RunAs -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`"" }
  catch { Write-Host '管理者の許可が得られなかったため、何も変更していません。'; Read-Host 'Enterキーで閉じます' }
  exit
}
function Confirm-Step($text) { if ($Preview) { Write-Host "$text → (確認用: はい)"; return $true }; return (Read-Host "$text [y/n]") -match '^[yYｙＹ]' }
try {
  $old = Get-NetFirewallRule -Name $name -ErrorAction SilentlyContinue
  if ($old) {
    Write-Host 'スマホからの接続は、すでに許可されています。'
    if (Confirm-Step '許可を取り消しますか？') {
      Remove-NetFirewallRule -Name $name -WhatIf:$Preview
      Write-Host '取り消しました。スマホからは開けなくなります。（Wi-Fiの「プライベート」設定はそのままです）'
    }
  } else {
    $node = (Get-Command node.exe).Source
    $net = @(Get-NetConnectionProfile | Where-Object { $_.IPv4Connectivity -eq 'Internet' })[0]
    if (-not $net) { throw 'インターネットにつながっているネットワークが見つかりません。Wi-Fiにつないでから実行してください。' }
    Write-Host "今つないでいるネットワーク: $($net.Name)"
    Write-Host '同じネットワークにいる機器から、このアプリの画面を開けるようにします。'
    Write-Host '自宅など、信頼できるWi-Fiのときだけ進めてください。'
    if (Confirm-Step 'これは自宅のWi-Fiですか？') {
      if ($net.NetworkCategory -eq 'Public') { Set-NetConnectionProfile -InterfaceIndex $net.InterfaceIndex -NetworkCategory Private -WhatIf:$Preview }
      New-NetFirewallRule -Name $name -DisplayName 'マーケットニュース（スマホから開く）' -Direction Inbound -Action Allow -Profile Private -Protocol TCP -LocalPort 3000 -RemoteAddress LocalSubnet -Program $node -WhatIf:$Preview | Out-Null
      # 以前の確認画面で「キャンセル」した場合に残る、node.exe の禁止ルールは許可より優先されてしまう
      $block = @(Get-NetFirewallApplicationFilter -Program $node -ErrorAction SilentlyContinue | Get-NetFirewallRule | Where-Object { $_.Direction -eq 'Inbound' -and $_.Action -eq 'Block' -and $_.Enabled -eq 'True' })
      if ($block.Count -and (Confirm-Step "node.exe への接続を禁止する設定が $($block.Count) 件あり、このままではつながりません。無効にしますか？")) { $block | Disable-NetFirewallRule -WhatIf:$Preview }
      Write-Host ''
      Write-Host '設定しました。start.bat でアプリを起動し、「通知・設定」のQRコードをスマホで読み取ってください。'
    } else { Write-Host '何も変更していません。' }
  }
} catch { Write-Host "うまくいきませんでした: $($_.Exception.Message)" }
if (-not $Preview) { Read-Host 'Enterキーで閉じます' }
