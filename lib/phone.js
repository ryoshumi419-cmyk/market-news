// スマホから使うための補助: PCのアドレス、接続の有無、スリープ防止
const os = require('os');
const dgram = require('dgram');
const { spawn } = require('child_process');

// スマホから見えるPCのアドレス。実際に通信に使っている接続を選ぶ（このソケットでは何も送信しない）
const address = () => new Promise((ok) => {
  const list = Object.values(os.networkInterfaces()).flat().filter((l) => l.family === 'IPv4' && !l.internal && !l.address.startsWith('169.254.')).map((l) => l.address);
  const s = dgram.createSocket('udp4'), done = (a) => { try { s.close(); } catch {} ok(list.includes(a) ? a : list[0] || null); };
  s.on('error', () => done(null));
  s.connect(53, '192.0.2.1', () => done(s.address().address));
});

// PC以外からの接続があった時刻
let last = null;
function note(ip = '') {
  const a = ip.replace(/^::ffff:/, '');
  if (a === '::1' || a.startsWith('127.') || Object.values(os.networkInterfaces()).flat().some((l) => l.address === a)) return;
  last = Date.now();
}

// 電源につないでいる間だけスリープを止める（画面は普段どおり消える）。本体が終われば自動で元に戻る
const PS = `
$f=Add-Type -PassThru -Name P -Namespace W -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'
Add-Type -AssemblyName System.Windows.Forms
while(Get-Process -Id $env:MKT_PID -ErrorAction SilentlyContinue){
 $on=[System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus -ne 'Offline'
 $r=$f::SetThreadExecutionState($(if($on){[uint32]2147483649}else{[uint32]2147483648}))
 [Console]::Out.WriteLine("$on $r")
 Start-Sleep -Seconds 30
}`;
let child = null;
function keepAwake(on) {
  if (process.platform !== 'win32' || process.env.NO_AWAKE) return null;
  if (!on) { child?.kill(); child = null; return null; }
  if (child) return child;
  const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, MKT_PID: String(process.pid) } });
  p.stdout.resume();
  p.on('error', () => {}); p.on('exit', () => { if (child === p) child = null; });
  return (child = p);
}
module.exports = { address, note, keepAwake, last: () => last };
