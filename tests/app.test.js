// 実行: node --test
const os = require('os'), path = require('path'), fs = require('fs');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'mkt-test-'));
const test = require('node:test'), a = require('node:assert/strict');
const { dailyBars } = require('../lib/market');
const stats = require('../lib/stats');
const news = require('../lib/news');
const { translate, pick } = require('../lib/calendar');
const { due } = require('../lib/alerts');
const { settings } = require('../lib/store');

const sec = (d) => Date.parse(d) / 1000;
const raw = (type, tz, rows) => ({ meta: { instrumentType: type, exchangeTimezoneName: tz }, timestamp: rows.map((r) => sec(r[0])), indicators: { quote: [{ open: rows.map((r) => r[1]), close: rows.map((r) => r[2]), high: rows.map((r) => r[3] ?? r[2]), low: rows.map((r) => r[4] ?? r[2]) }] } });

test('為替の終値は翌日の始値を使う', () => {
  const b = dailyBars(raw('CURRENCY', 'Europe/London', [['2026-12-08T00:00Z', 160.269, 160.332], ['2026-12-09T00:00Z', 160.78, 160.734], ['2026-12-10T00:00Z', 161.011, 161.5]]));
  a.deepEqual(b.map((x) => x.c), [160.78, 161.011, 161.5]);
});
test('株の終値はそのまま。空の日は日付を残す', () => {
  const b = dailyBars(raw('INDEX', 'Asia/Tokyo', [['2026-12-08T00:00Z', 59700, 60012], ['2026-12-09T00:00Z', 60100, 59355], ['2026-12-10T00:00Z', 59722, null]]));
  a.deepEqual(b.map((x) => [x.d, x.c]), [['2026-12-08', 60012], ['2026-12-09', 59355], ['2026-12-10', null]]);
});

// 再現できる疑似乱数で作った値動き
const walk = (n, s = 0.01) => { let x = 7, p = 100; const r = () => ((x = (x * 16807) % 2147483647) / 2147483647); return Array.from({ length: n }, (_, i) => { const z = Math.sqrt(-2 * Math.log(r())) * Math.cos(2 * Math.PI * r()), o = p; p *= Math.exp(z * s); return { d: new Date(Date.UTC(2021, 0, 1 + i)).toISOString().slice(0, 10), c: p, h: Math.max(o, p), l: Math.min(o, p) }; }); };
test('範囲と確率のつじつまが合う', () => {
  const m = stats.buildModel(walk(1300)), p = m.closes.at(-1);
  const r1 = stats.range80(m, p, 1), r5 = stats.range80(m, p, 5);
  a.ok(r1.low < p && p < r1.high && r5.high - r5.low > r1.high - r1.low);
  a.ok(m.record[1].pct > 74 && m.record[1].pct < 86, '80%レンジの実績 ' + m.record[1].pct);
  const at = (k, H) => stats.reach(m, p, p * k, H);
  a.ok(at(1.01, 5) > at(1.03, 5) && at(1.03, 20) > at(1.03, 5) && at(0.99, 5) > at(0.97, 5));
  const L = stats.levels(p, stats.volNow(m, p)); a.ok(L.some((x) => x > p) && L.some((x) => x < p));
});
test('今日の動きの倍率', () => {
  const m = stats.buildModel(walk(1300)), p = m.closes.at(-1), big = stats.todayMove(m, p * 0.95, p), small = stats.todayMove(m, p * 1.002, p);
  a.ok(big.ratio > 4 && big.signed < 0 && big.perYear < 3); a.ok(small.ratio < 0.5 && small.perYear > 200);
});
test('データが少ない銘柄は計算しない', () => a.equal(stats.buildModel(walk(100)), null));

const tags = (t) => news.tagsOf(news.norm(t)).join();
test('ニュースの分類', () => {
  a.equal(tags('日経平均10日大引け＝反発、４５９円高の5万9814円'), '株');
  a.equal(tags('米ＣＰＩは予想通り ドル円は１６１円台前半'), '為替・金利,経済指標');
  for (const t of ['月1万2000円のスマホ料金', 'フェラーリはなぜ数億円で取引されるのか', 'システムダウンで障害', 'トヨタ自動車株式会社']) a.equal(tags(t), '', t);
});
test('同じ話題をまとめ、違う話題は分ける', () => {
  const it = ['米FRB、金利を0.25%引き上げ 2027年に追加利上げの見込み', 'FRB、政策金利を0.25%幅引き上げ 今年2回目', '米FRBが政策金利を0.25%引き上げ 来年は2回分の利上げ見通し', 'ビットコイン、再び5万ドル割れ', '日経平均は反発、半導体株が高い'].map((t) => ({ t }));
  a.deepEqual(news.cluster(it).map((g) => g.length).sort(), [1, 1, 3]);
});
test('RSSの読み取りと危険なリンクの除外', () => {
  const item = (t, l) => `<item><title>${t}</title><link>${l}</link><pubDate>Thu, 10 Dec 2026 01:00:00 GMT</pubDate><source url="x">Yahoo!ニュース</source></item>`;
  const r = news.parse(item('日銀が利上げへ（毎日新聞） - Yahoo!ニュース', 'https://example.com/a') + item('円安が進む - X', 'javascript:alert(1)'), 'https://news.google.com/');
  a.equal(r.length, 1); a.equal(r[0].title, '日銀が利上げへ'); a.equal(r[0].source, '毎日新聞');
});
test('予定の日本語化と選別', () => {
  a.equal(translate('Core CPI m/m'), 'コア消費者物価(CPI) 前月比'); a.equal(translate('RBA Press Conference'), '豪中銀 総裁 記者会見'); a.equal(translate('Unknown Thing'), 'Unknown Thing');
  const e = (country, impact) => ({ title: 'CPI m/m', country, impact, date: '2026-12-10T08:30:00-05:00' });
  a.equal(pick([e('USD', 'High'), e('USD', 'Medium'), e('AUD', 'Medium'), e('AUD', 'High'), e('USD', 'Low')]).length, 3);
});

test('通知は条件を満たしたとき1回だけ', () => {
  const now = Date.now(), q = (o) => ({ id: 'X', name: 'テスト', price: 100, dec: 2, chg: 1, chgPct: 1, ratio: 1, open: true, date: '2026-12-10', ...o });
  settings.alerts = [{ key: '1', id: 'X', price: 105, dir: 'up' }, { key: '2', id: 'X', price: 95, dir: 'down' }];
  a.equal(due([q()], [], now).length, 0);
  a.match(due([q({ price: 105 })], [], now)[0].title, /105 に上がりました/); a.equal(due([q({ price: 106 })], [], now).length, 0);
  a.match(due([q({ price: 94 })], [], now)[0].title, /95 に下がりました/); a.equal(settings.alerts.length, 0);
  a.equal(due([q({ ratio: 3.2 })], [], now).length, 1); a.equal(due([q({ ratio: 3.5 })], [], now).length, 0, '同じ日に2回出さない');
  a.equal(due([q({ ratio: 3.2, date: '2026-12-11' })], [], now).length, 1, '翌日はまた出す'); a.equal(due([q({ ratio: 5, open: false, date: '2026-12-12' })], [], now).length, 0, '取引時間外は出さない');
  const ev = (m, o) => ({ time: now + m * 6e4, cur: 'USD', place: '米国', title: 'CPI', high: true, ...o });
  a.equal(due([], [ev(30)], now).length, 0); a.equal(due([], [ev(9), ev(9, { title: '小売' }), ev(5, { cur: 'AUD' })], now).length, 1, '同時刻は1通にまとめる'); a.equal(due([], [ev(9)], now).length, 0);
});

test('画面側で計算する確率が、本体の計算と一致する', () => {
  const m = stats.buildModel(walk(1300)), p = m.closes.at(-1), v = stats.volNow(m, p), tb = stats.reachTable(m, v);
  const src = fs.readFileSync(path.join(__dirname, '../public/app.js'), 'utf8'), fn = src.slice(src.indexOf('function reach(target)'), src.indexOf('\nlet S = null'));
  const reach = new Function('D', fn + ';return reach')({ table: tb, quote: { price: p } });
  for (const k of [0.8, 0.95, 0.98, 0.995, 1.005, 1.02, 1.05, 1.3]) { const r = reach(p * k); a.ok(Math.abs(r.w1 - stats.reach(m, p, p * k, 5, v)) < 0.011, 'w1 ' + k); a.ok(Math.abs(r.m1 - stats.reach(m, p, p * k, 20, v)) < 0.011, 'm1 ' + k); }
});
test('暗号化: 合言葉がなければ開けず、改ざんも見つかる', () => {
  const c = require('../lib/crypt'), k = c.newKey(), b = c.seal(k, { a: '日本語' });
  a.equal(k.length, 22); a.deepEqual(c.open(k, b), { a: '日本語' }); a.ok(!b.includes('日本語'));
  a.throws(() => c.open(c.newKey(), b)); b[20] ^= 1; a.throws(() => c.open(k, b)); a.throws(() => c.seal('', {}));
});
