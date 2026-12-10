// 値幅と到達確率の計算。
// 「上がるか下がるか」は過去データで検証しても偶然(50%)と変わらなかったため、予想しない。
// 一方「どのくらい動くか」は当てになる（80%レンジの実績 約79%、到達確率も実際の頻度とほぼ一致）。
// bars: [{ d:'2026-12-10', c:終値, h:高値, l:安値 }] 古い順
const MIN_BARS = 200;

// 日ごとの変動の大きさの推定: 直近重視(EWMA 0.94) 75% + 過去約1年の平均 25%
function volSeries(c) {
  const v = new Array(c.length).fill(null), sq = [];
  let ew = 0, sum = 0;
  for (let k = 1; k < c.length; k++) {
    const x = Math.log(c[k] / c[k - 1]) ** 2;
    sq.push(x); sum += x;
    if (sq.length > 250) sum -= sq[sq.length - 251];
    ew = k <= 20 ? ew + x / 20 : 0.94 * ew + 0.06 * x;
    if (k >= 20) v[k] = Math.sqrt(0.75 * ew + 0.25 * (sum / Math.min(250, sq.length))) || null;
  }
  return v;
}
const quantile = (s, p) => { const i = p * (s.length - 1), k = Math.floor(i); return s[k] + (s[Math.min(k + 1, s.length - 1)] - s[k]) * (i - k); };
const insert = (s, x) => { let a = 0, b = s.length; while (a < b) { const m = (a + b) >> 1; if (s[m] < x) a = m + 1; else b = m; } s.splice(a, 0, x); };

// 過去のデータから銘柄の「クセ」をまとめる。bars は確定済みの日だけを渡す
function buildModel(bars) {
  if (bars.length < MIN_BARS) return null;
  const c = bars.map((b) => b.c), v = volSeries(c), from = bars.length >= 600 ? 260 : 60;
  const moves = []; // 1日の動き ÷ その前日までの推定値
  for (let k = from + 1; k < c.length; k++) moves.push(Math.abs(Math.log(c[k] / c[k - 1])) / v[k - 1]);
  const years = (Date.parse(bars[bars.length - 1].d) - Date.parse(bars[from].d)) / (365.25 * 864e5);
  const span = {};
  for (const H of [1, 5, 20]) {
    const end = [], up = [], dn = [];
    for (let j = from; j + H < c.length; j++) {
      let hi = -Infinity, lo = Infinity;
      for (let i = 1; i <= H; i++) { hi = Math.max(hi, bars[j + i].h); lo = Math.min(lo, bars[j + i].l); }
      end.push(Math.log(c[j + H] / c[j]) / v[j]); up.push(Math.log(hi / c[j]) / v[j]); dn.push(-Math.log(lo / c[j]) / v[j]);
    }
    span[H] = { end: end.sort((a, b) => a - b), up, dn };
  }
  return { closes: c, vLast: v[c.length - 1], typical: moves.reduce((a, b) => a + b, 0) / moves.length, moves, perYear: moves.length / years, span, record: record(c, v, from) };
}
// 実績: 各日に「その日までのデータだけ」で80%レンジを作り、実際の終値が収まったか数える
function record(c, v, from) {
  const out = {};
  for (const H of [1, 5]) {
    const z = []; let n = 0, ok = 0;
    for (let k = from + H; k + H < c.length; k++) {
      insert(z, Math.log(c[k] / c[k - H]) / v[k - H]);
      if (z.length < 100) continue;
      const y = Math.log(c[k + H] / c[k]) / v[k];
      n++; if (y >= quantile(z, 0.1) && y <= quantile(z, 0.9)) ok++;
    }
    out[H] = { days: n, pct: n ? Math.round((ok / n) * 100) : null };
  }
  return out;
}
// 今日の動きは普段の何倍か、年に何回ある大きさか
function todayMove(m, price, prev) {
  const z = Math.log(price / prev) / m.vLast, a = Math.abs(z);
  return { ratio: a / m.typical, signed: z / m.typical, perYear: (m.moves.filter((x) => x >= a).length / m.moves.length) * m.perYear };
}
// 現在値から見た先行きに使う変動の大きさ（今日の動きも反映）
const volNow = (m, price) => { const v = volSeries([...m.closes, price]); return v[v.length - 1]; };
function range80(m, price, H, v = volNow(m, price)) {
  const s = m.span[H].end;
  return { low: price * Math.exp(quantile(s, 0.1) * v), high: price * Math.exp(quantile(s, 0.9) * v) };
}
// H営業日以内に target へ一度でも届く確率
function reach(m, price, target, H, v = volNow(m, price)) {
  const x = Math.log(target / price) / v, s = x >= 0 ? m.span[H].up : m.span[H].dn, a = Math.abs(x);
  return s.filter((z) => z >= a).length / s.length;
}
// 画面側で任意の価格の確率を計算するための表
function reachTable(m, v) {
  const q = (a) => { const s = [...a].sort((x, y) => x - y); return Array.from({ length: 101 }, (_, i) => +quantile(s, i / 100).toFixed(4)); };
  return { v, w1: { up: q(m.span[5].up), dn: q(m.span[5].dn) }, m1: { up: q(m.span[20].up), dn: q(m.span[20].dn) } };
}
// 現在値のまわりの切りのよい価格（上下4つずつ）
function levels(price, v) {
  const raw = price * v, p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= raw * 0.8);
  const base = Math.floor(price / step), out = [];
  for (let i = 4; i >= -3; i--) { const x = +((base + i) * step).toPrecision(10); if (x > 0 && Math.abs(x / price - 1) > 1e-4) out.push(x); }
  return out;
}
module.exports = { buildModel, todayMove, range80, reach, reachTable, levels, volNow, volSeries, MIN_BARS };
