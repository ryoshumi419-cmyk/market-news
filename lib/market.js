// 価格データ（Yahoo Finance）
const { getJson, cached, drop } = require('./net');
const store = require('./store');
const stats = require('./stats');

async function yahoo(pathAndQuery) {
  try { return await getJson('https://query1.finance.yahoo.com' + pathAndQuery); }
  catch { await new Promise((r) => setTimeout(r, 400)); return getJson('https://query2.finance.yahoo.com' + pathAndQuery); }
}
const chart = async (id, range, interval) => (await yahoo(`/v8/finance/chart/${encodeURIComponent(id)}?range=${range}&interval=${interval}`)).chart.result[0];

const dayFmt = new Map();
function dayOf(tz, ms) {
  if (!dayFmt.has(tz)) dayFmt.set(tz, new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }));
  return dayFmt.get(tz).format(new Date(ms));
}

// 日足を取引所の現地日付ごとに1本へ揃える。Yahoo の癖を2つ補正する
//  1. 為替の日足の「終値」は実際にはその日の始値に近い値。翌日の始値を終値として使う
//  2. 当日や前日の終値が空(null)のことがある。日付は残し、あとで補う
function dailyBars(r) {
  const tz = r.meta.exchangeTimezoneName || 'UTC', q = r.indicators.quote[0], fx = r.meta.instrumentType === 'CURRENCY';
  const map = new Map();
  (r.timestamp || []).forEach((t, i) => {
    const d = dayOf(tz, t * 1000), b = { d, o: q.open[i], c: q.close[i], h: q.high[i], l: q.low[i] };
    if (b.c != null || !map.has(d)) map.set(d, b);
  });
  const bars = [...map.values()].sort((a, b) => (a.d < b.d ? -1 : 1));
  if (fx) {
    const valid = bars.filter((b) => b.o != null);
    valid.forEach((b, i) => { if (valid[i + 1]) b.c = valid[i + 1].o; });
    return valid.map(tidy);
  }
  return bars.map(tidy);
}
const tidy = ({ d, c, h, l }) => (c == null ? { d, c: null, h: null, l: null } : { d, c, h: Math.max(h ?? c, c), l: Math.min(l ?? c, c) });

// 5年分の日足。日付が変わったら取り直す
async function history(id, liveDay) {
  const key = 'hist:' + id;
  const load = async () => {
    const file = 'cache_' + id.replace(/[^\w.-]/g, (c) => '_' + c.charCodeAt(0));
    let r;
    try { r = await chart(id, '5y', '1d'); }
    catch (e) { const old = store.read(file, null); if (old) return { ...old, at: Date.now() }; throw e; }
    const bars = dailyBars(r), live = dayOf(r.meta.exchangeTimezoneName || 'UTC', r.meta.regularMarketTime * 1000);
    const past = bars.filter((b) => b.d < live), prev = past[past.length - 1];
    if (prev && prev.c == null) { // 前日終値が空なら、1日分データの前日終値で補う
      const m = await chart(id, '1d', '1d').then((x) => x.meta).catch(() => null);
      if (m && m.chartPreviousClose) prev.c = prev.h = prev.l = m.chartPreviousClose;
    }
    const v = { bars: bars.filter((b) => b.c != null), live, at: Date.now() };
    store.write(file, v);
    return v;
  };
  let h = await cached(key, 3 * 3600e3, load);
  if (liveDay && h.live < liveDay && Date.now() - h.at > 5 * 60e3) { drop(key); h = await cached(key, 3 * 3600e3, load); }
  return h;
}
const models = new Map(); // 同じ日足なら計算し直さない
function modelFor(id, past) {
  const k = past.length + ':' + (past.at(-1)?.d) + ':' + (past.at(-1)?.c), m = models.get(id);
  if (m && m.k === k) return m.v;
  const v = stats.buildModel(past);
  models.set(id, { k, v });
  return v;
}

// 全銘柄の現在値を1回の通信でまとめて取る
async function liveMeta(ids) {
  const out = {};
  for (let i = 0; i < ids.length; i += 15) {
    const j = await yahoo(`/v7/finance/spark?symbols=${ids.slice(i, i + 15).map(encodeURIComponent).join(',')}&range=1d&interval=1d`);
    for (const r of j.spark.result || []) if (r.response?.[0]?.meta) out[r.symbol] = r.response[0].meta;
  }
  if (!Object.keys(out).length) throw new Error('価格を取得できませんでした');
  return out;
}
const decimals = (w, m) => {
  if (w.group === 'fx') return m.regularMarketPrice > 20 ? 2 : 4;
  return m.regularMarketPrice >= 10000 ? 0 : m.regularMarketPrice >= 1000 ? 1 : 2;
};
async function quote(w, m) {
  if (!m || m.regularMarketPrice == null) return { id: w.id, name: w.name, group: w.group, error: '価格を取得できませんでした' };
  const tz = m.exchangeTimezoneName || 'UTC', t = m.regularMarketTime * 1000, date = dayOf(tz, t), price = m.regularMarketPrice;
  const base = { id: w.id, name: w.name, group: w.group, custom: !!w.custom, price, dec: decimals(w, m), time: t, date, open: Date.now() - t < 30 * 60e3 };
  try {
    const past = (await history(w.id, date)).bars.filter((b) => b.d < date);
    const prev = past[past.length - 1].c, model = modelFor(w.id, past);
    return { ...base, prev, chg: price - prev, chgPct: (price / prev - 1) * 100, ...(model ? stats.todayMove(model, price, prev) : { ratio: null }) };
  } catch (e) { return { ...base, error: '過去の価格を取得できませんでした' }; }
}
const quotes = () => cached('quotes', 45e3, async () => {
  const list = store.settings.watch, meta = await liveMeta(list.map((w) => w.id)), out = [];
  for (let i = 0; i < list.length; i += 4) out.push(...await Promise.all(list.slice(i, i + 4).map((w) => quote(w, meta[w.id]))));
  return { at: Date.now(), items: out };
});

async function detail(id) {
  const q = (await quotes()).items.find((x) => x.id === id);
  if (!q || q.price == null || q.prev == null) throw new Error('この銘柄のデータがまだありません');
  const past = (await history(id, q.date)).bars.filter((b) => b.d < q.date), m = modelFor(id, past);
  const intraday = await cached('day:' + id, 60e3, async () => {
    const r = await chart(id, '1d', '5m'), c = r.indicators.quote[0].close;
    return (r.timestamp || []).map((t, i) => [t * 1000, c[i]]).filter((p) => p[1] != null);
  }).catch(() => []);
  const daily = [...past.map((b) => [Date.parse(b.d), b.c]), [Date.parse(q.date), q.price]];
  const out = { quote: q, intraday, daily };
  if (m) {
    const v = stats.volNow(m, q.price);
    Object.assign(out, {
      range: { 1: stats.range80(m, q.price, 1, v), 5: stats.range80(m, q.price, 5, v), 20: stats.range80(m, q.price, 20, v) },
      record: m.record,
      table: stats.reachTable(m, v),
      levels: stats.levels(q.price, v).map((p) => ({ price: p, w1: stats.reach(m, q.price, p, 5, v), m1: stats.reach(m, q.price, p, 20, v) })),
    });
  }
  return out;
}
async function search(text) {
  const t = text.normalize('NFKC').trim();
  if (/^\d{3}[\dA-Z]$/i.test(t)) { // 日本株の証券コード
    const m = (await chart(t.toUpperCase() + '.T', '5d', '1d')).meta;
    return [{ id: m.symbol, name: m.longName || m.shortName || m.symbol, kind: '東証' }];
  }
  const j = await yahoo(`/v1/finance/search?q=${encodeURIComponent(t)}&quotesCount=8&newsCount=0`);
  return (j.quotes || []).filter((q) => q.symbol && q.isYahooFinance !== false).map((q) => ({ id: q.symbol, name: q.longname || q.shortname || q.symbol, kind: q.exchDisp || q.typeDisp || '' }));
}
async function lookup(id) {
  const m = (await chart(id, '5d', '1d')).meta;
  const group = { CURRENCY: 'fx', CRYPTOCURRENCY: 'crypto', EQUITY: 'stock', INDEX: 'stock', ETF: 'stock' }[m.instrumentType] || 'other';
  return { id: m.symbol, name: m.longName || m.shortName || m.symbol, group };
}
const refresh = () => drop('quotes');
module.exports = { quotes, detail, search, lookup, refresh, dailyBars };
