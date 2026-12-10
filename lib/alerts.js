// 通知: 価格アラート・大きな値動き・重要イベントの直前
const { spawn } = require('child_process');
const { settings, save } = require('./store');

const fmt = (n, d = 2) => Number(n).toLocaleString('ja-JP', { minimumFractionDigits: d, maximumFractionDigits: d });

// 何を通知すべきかを決める（送信はしない）。一度出したものは settings.seen で重複を防ぐ
function due(quotes, events, now = Date.now(), { eventMinutes = 10 } = {}) {
  const out = [];
  for (const a of [...settings.alerts]) {
    const q = quotes.find((x) => x.id === a.id);
    if (!q || q.price == null) continue;
    if (a.dir === 'up' ? q.price >= a.price : q.price <= a.price) {
      out.push({ title: `${q.name} が ${a.price.toLocaleString('ja-JP', { maximumFractionDigits: 6 })} に${a.dir === 'up' ? '上がりました' : '下がりました'}`, body: `現在 ${fmt(q.price, q.dec)}（前日比 ${q.chgPct >= 0 ? '+' : ''}${fmt(q.chgPct ?? 0)}%）` });
      settings.alerts = settings.alerts.filter((x) => x.key !== a.key);
    }
  }
  if (settings.moveRatio > 0) for (const q of quotes) {
    const k = `move:${q.id}:${q.date}`;
    if (q.ratio == null || !q.open || q.ratio < settings.moveRatio || settings.seen[k]) continue;
    settings.seen[k] = now;
    out.push({ title: `${q.name} が大きく${q.chg > 0 ? '上昇' : '下落'}しています`, body: `${fmt(q.price, q.dec)}（${q.chgPct >= 0 ? '+' : ''}${fmt(q.chgPct)}%）普段の1日の${q.ratio.toFixed(1)}倍の動きです` });
  }
  if (settings.eventNotice) {
    const soon = events.filter((e) => e.high && /USD|JPY/.test(e.cur) && e.time > now && e.time - now <= eventMinutes * 60e3);
    for (const t of new Set(soon.map((e) => e.time))) {
      const k = 'event:' + t;
      if (settings.seen[k]) continue;
      settings.seen[k] = now;
      const list = soon.filter((e) => e.time === t);
      out.push({ event: true, title: `まもなく ${list[0].place}の重要イベント`, body: `${new Date(t).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })} ${list.map((e) => e.title).join('、')}` });
    }
  }
  for (const [k, t] of Object.entries(settings.seen)) if (now - t > 7 * 864e5) delete settings.seen[k];
  return out;
}

// Windows の通知。文面は環境変数で渡し、コマンドとして解釈されないようにする
const PS = `
[Windows.UI.Notifications.ToastNotificationManager,Windows.UI.Notifications,ContentType=WindowsRuntime]|Out-Null
$x=[Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$t=$x.GetElementsByTagName('text')
$t.Item(0).AppendChild($x.CreateTextNode($env:MKT_TITLE))|Out-Null
$t.Item(1).AppendChild($x.CreateTextNode($env:MKT_BODY))|Out-Null
$n=New-Object Windows.UI.Notifications.ToastNotification $x
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe').Show($n)`;
function toast(title, body) {
  if (process.platform !== 'win32' || process.env.NO_TOAST) return Promise.resolve(false);
  return new Promise((res) => {
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS], { windowsHide: true, stdio: 'ignore', env: { ...process.env, MKT_TITLE: title, MKT_BODY: body } });
    p.on('error', () => res(false)); p.on('exit', (c) => res(c === 0));
  });
}
// スマホ通知。トピック名を設定したときだけ送る
const NTFY = process.env.NTFY_URL || 'https://ntfy.sh/';
// PC版とGitHub版の両方が動いていても、同じ内容は12時間に1回だけにする
async function already({ title, body, event }) {
  try {
    const r = await fetch(`${NTFY}${settings.ntfy}/json?poll=1&since=12h`, { signal: AbortSignal.timeout(8000) });
    return (await r.text()).split('\n').filter(Boolean).map((l) => JSON.parse(l)).some((m) => m.title === title && (!event || m.message === body));
  } catch { return false; }
}
async function phone(x) {
  const { title, body } = x;
  if (!settings.ntfy) return null;
  try {
    if (!x.test && await already(x)) return true;
    const r = await fetch(NTFY, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topic: settings.ntfy, title, message: body }), signal: AbortSignal.timeout(10000) });
    return r.ok;
  } catch { return false; }
}
async function send(x) {
  const [pc, sp] = await Promise.all([toast(x.title, x.body), phone(x)]);
  return { pc, phone: sp };
}
async function check(quotes, events, opt) {
  const list = due(quotes, events, Date.now(), opt);
  if (!list.length) return;
  settings.fired = [...list.map(({ title, body }) => ({ t: Date.now(), title, body })), ...settings.fired].slice(0, 50);
  save();
  for (const x of list) await send(x);
}
module.exports = { due, check, send };
