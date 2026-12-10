// マーケットニュース（依存ライブラリなし / Node 18.17 以上）
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { settings, save, DEFAULTS } = require('./lib/store');
const market = require('./lib/market');
const calendar = require('./lib/calendar');
const alerts = require('./lib/alerts');
const phone = require('./lib/phone');
const view = require('./lib/view');
const cloud = require('./lib/cloud');

const PORT = +process.env.PORT || 3000;
const PUB = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
class Bad extends Error {}
const need = (ok, msg) => { if (!ok) throw new Bad(msg); };

const GET = {
  async state() {
    const ip = await phone.address();
    return { ...(await view.state()), phone: { url: ip && `http://${ip}:${PORT}`, last: phone.last() }, cloud: cloud.link() };
  },
  async detail(p) {
    const w = settings.watch.find((x) => x.id === p.get('id'));
    need(w, '登録されていない銘柄です');
    return view.detail(w);
  },
  async search(p) { const q = (p.get('q') || '').slice(0, 60); need(q.trim(), '検索する言葉を入力してください'); return market.search(q).catch(() => []); },
};
const POST = {
  async alert({ id, price }) {
    need(settings.alerts.length < 100, 'アラートは100件までです');
    const q = (await market.quotes()).items.find((x) => x.id === id);
    need(q && q.price != null, '現在値が取れないため設定できません');
    need(typeof price === 'number' && price > 0 && isFinite(price), '価格を入力してください');
    need(price !== q.price, '現在値と同じ価格です');
    if (!settings.alerts.some((a) => a.id === id && a.price === price)) settings.alerts.push({ key: crypto.randomUUID(), id, price, dir: price > q.price ? 'up' : 'down' });
  },
  async unalert({ key }) { settings.alerts = settings.alerts.filter((a) => a.key !== key); },
  async watch({ id, name }) {
    need(typeof id === 'string' && /^[\w.^=-]{1,20}$/.test(id), '銘柄の形式が正しくありません');
    need(settings.watch.length < 40, '銘柄は40件までです');
    const base = DEFAULTS.watch.find((w) => w.id === id), info = base || { ...(await market.lookup(id)), custom: true };
    need(!settings.watch.some((w) => w.id === info.id), 'すでに登録されています');
    const label = typeof name === 'string' ? name.trim().slice(0, 30) : '';
    settings.watch.push(base || { ...info, name: label || info.name });
    market.refresh();
  },
  async unwatch({ id }) {
    need(settings.watch.length > 1, '最後の1件は削除できません');
    settings.watch = settings.watch.filter((w) => w.id !== id);
    settings.alerts = settings.alerts.filter((a) => a.id !== id);
    market.refresh();
  },
  async prefs(b) {
    if ('moveRatio' in b) { need([0, 2.5, 3, 4].includes(b.moveRatio), '値が正しくありません'); settings.moveRatio = b.moveRatio; }
    if ('awake' in b) { settings.awake = !!b.awake; phone.keepAwake(settings.awake); }
    if ('eventNotice' in b) settings.eventNotice = !!b.eventNotice;
    if ('ntfy' in b) { need(/^[\w-]{0,64}$/.test(b.ntfy), 'トピック名は半角の英数字・ハイフンで入力してください'); settings.ntfy = b.ntfy; }
    if ('mute' in b) { need(Array.isArray(b.mute), '値が正しくありません'); settings.mute = b.mute.map((x) => String(x).trim().slice(0, 30)).filter(Boolean).slice(0, 50); }
  },
  async test() { return alerts.send({ test: true, title: 'テスト通知', body: 'マーケットニュースからの通知は、このように届きます' }); },
};

const body = (req) => new Promise((ok, ng) => {
  let s = '';
  req.on('data', (d) => { s += d; if (s.length > 1e5) { ng(new Bad('データが大きすぎます')); req.destroy(); } });
  req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch { ng(new Bad('データの形式が正しくありません')); } });
  req.on('error', ng);
});
function file(res, pathname) {
  const f = path.join(PUB, pathname === '/' ? 'index.html' : path.normalize(pathname));
  if (!f.startsWith(PUB + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(f).pipe(res);
}
const server = http.createServer(async (req, res) => {
  phone.note(req.socket.remoteAddress);
  const json = (code, v) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(v)); };
  try {
    const url = new URL(req.url, 'http://x'), api = url.pathname.match(/^\/api\/(\w+)$/)?.[1];
    if (!api) return file(res, decodeURIComponent(url.pathname));
    if (req.method === 'GET' && Object.hasOwn(GET, api)) return json(200, await GET[api](url.searchParams));
    if (req.method === 'POST' && Object.hasOwn(POST, api)) {
      // ほかのサイトを開いているブラウザから、勝手に設定を変えられないようにする
      const from = req.headers.origin;
      if ((from && new URL(from).host !== req.headers.host) || !/^application\/json/.test(req.headers['content-type'] || '')) return json(403, { error: '許可されていない操作です' });
      const r = await POST[api](await body(req));
      save();
      cloud.later();
      return json(200, { result: r ?? null, config: view.config() });
    }
    json(404, { error: 'Not found' });
  } catch (e) {
    if (!(e instanceof Bad)) console.error(new Date().toLocaleTimeString('ja-JP'), e.message);
    if (!res.headersSent) json(e instanceof Bad ? 400 : 502, { error: e instanceof Bad ? e.message : 'データを取得できませんでした。少し待ってからお試しください' });
  }
});

// 画面を開いていなくても、1分ごとに価格と予定を見張る
async function watchLoop() {
  try {
    const [q, e] = await Promise.all([market.quotes(), calendar.events().catch(() => [])]);
    if (Date.now() - q.at < 3 * 60e3) { const n = settings.alerts.length; await alerts.check(q.items, e); if (settings.alerts.length !== n) cloud.later(); }
  } catch (e) { console.error(new Date().toLocaleTimeString('ja-JP'), '見張り:', e.message); }
  setTimeout(watchLoop, 60e3);
}

const openBrowser = () => {
  if (process.env.OPEN_BROWSER && process.platform === 'win32') spawn('cmd', ['/c', 'start', '', `http://localhost:${PORT}`], { stdio: 'ignore' });
};
server.on('error', (e) => {
  if (e.code !== 'EADDRINUSE') throw e;
  console.log(`\nポート ${PORT} は使用中です。すでに起動している場合は、そのまま http://localhost:${PORT} を開いてください。\n`);
  openBrowser();
  process.exitCode = 1;
});
server.listen(PORT, '0.0.0.0', async () => {
  console.log(`\n起動しました:  http://localhost:${PORT}`);
  const ip = await phone.address();
  if (ip) console.log(`スマホ(同じWi-Fi)から: http://${ip}:${PORT}  ※「通知・設定」の画面にQRコードがあります`);
  phone.keepAwake(settings.awake);
  cloud.start();
  console.log('\nこの画面を開いている間、価格を見張って通知します。\n');
  openBrowser();
  watchLoop();
});
