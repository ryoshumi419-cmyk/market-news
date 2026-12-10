// GitHub Actions で動く本体: 集計 → スマホへ通知 → 暗号化して公開用フォルダ(site)に書き出す
// 実行記録は誰でも読めるので、銘柄名・価格・合言葉などは表示しない
const os = require('os');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..'), OUT = process.env.OUT_DIR || path.join(ROOT, 'site');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'mkt-'));
process.env.NO_TOAST = '1';
if (!process.env.SETTINGS) { console.error('SETTINGS が未設定です'); process.exit(1); }
const store = require('../lib/store');
const { seal, open, fileName } = require('../lib/crypt');
const view = require('../lib/view');
const alerts = require('../lib/alerts');
const { settings } = store, KEY = settings.key;

const [owner, repo] = (process.env.GITHUB_REPOSITORY || 'x/x').split('/');
const SITE = process.env.SITE_URL || `https://${owner.toLowerCase()}.github.io/${repo}/`;
const old = async (name) => {
  const r = await fetch(`${SITE}data/${name}?t=${Date.now()}`, { signal: AbortSignal.timeout(10000), cache: 'no-store' });
  if (!r.ok) throw new Error(String(r.status));
  return Buffer.from(await r.arrayBuffer());
};

(async () => {
  // 前回の記録（通知済みの印・予定・前回の画面）は、公開中のサイトから暗号化したまま受け取る
  let keep = {};
  try { keep = open(KEY, await old('keep.bin')); } catch { console.log('前回の記録なし'); }
  settings.seen = keep.seen || {};
  settings.fired = keep.fired || [];
  const done = new Set(keep.done || []), wanted = settings.alerts.map((a) => a.key);
  settings.alerts = settings.alerts.filter((a) => !done.has(a.key));
  if (keep.calendar) store.write('cache_calendar', keep.calendar);

  const st = await view.state(), prev = keep.state;
  const fresh = !st.failed.includes('価格');
  if (!fresh && prev) { st.quotes = prev.quotes; st.at = prev.at; }
  if (st.failed.includes('ニュース') && prev) st.topics = prev.topics;
  if (!st.quotes.length && !st.topics.length) throw new Error('価格もニュースも取得できませんでした');

  if (fresh) await alerts.check(st.quotes, st.events, { eventMinutes: 45 });
  const left = new Set(settings.alerts.map((a) => a.key));
  st.config = view.config();

  fs.rmSync(OUT, { recursive: true, force: true });
  fs.cpSync(path.join(ROOT, 'public'), OUT, { recursive: true });
  fs.mkdirSync(path.join(OUT, 'data'));
  const put = (name, v) => fs.writeFileSync(path.join(OUT, 'data', name), v);
  let ok = 0;
  for (const q of st.quotes) {
    const w = settings.watch.find((x) => x.id === q.id);
    if (!w) continue;
    q.file = fileName(KEY, q.id);
    try { if (!fresh) throw new Error(); put(q.file, seal(KEY, await view.detail(w))); ok++; }
    catch { try { put(q.file, await old(q.file)); } catch {} } // 取れなかった銘柄は前回の内容を残す
  }
  put('state.bin', seal(KEY, st));
  put('keep.bin', seal(KEY, { seen: settings.seen, fired: settings.fired, done: wanted.filter((k) => !left.has(k)), calendar: store.read('cache_calendar', null), state: { at: st.at, quotes: st.quotes, topics: st.topics } }));
  const html = path.join(OUT, 'index.html');
  // iPhone はホーム画面用の設定ファイルがあると合言葉つきのURLを保存できないため、app.js が機種を見て付ける
  fs.writeFileSync(html, fs.readFileSync(html, 'utf8').replace(/<link rel="manifest"[^>]*>\n/, '').replace('<html lang="ja">', '<html lang="ja" data-cloud>').replace('<meta charset="utf-8">', '<meta charset="utf-8">\n<meta name="robots" content="noindex,nofollow">\n<meta name="referrer" content="no-referrer">'));
  console.log(`完了: 銘柄 ${ok}/${st.quotes.length}、話題 ${st.topics.length}、予定 ${st.events.length}、失敗 ${st.failed.join('・') || 'なし'}`);
  process.exit(0);
})().catch((e) => { console.error('失敗:', e.message); process.exit(1); });
