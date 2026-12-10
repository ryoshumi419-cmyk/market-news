'use strict';
const $ = (s, r = document) => r.querySelector(s);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const num = (n, d = 2) => Number(n).toLocaleString('ja-JP', { minimumFractionDigits: d, maximumFractionDigits: d });
const free = (n) => Number(n).toLocaleString('ja-JP', { maximumFractionDigits: 6 });
const pct = (n) => (n >= 0 ? '+' : '−') + num(Math.abs(n)) + '%';
const dir = (n) => (n >= 0 ? 'up' : 'dn');
const hm = (t) => new Date(t).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
const md = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}`; };
const day = (t) => `${md(t)}(${'日月火水木金土'[new Date(t).getDay()]})`;
const ago = (t) => { const m = Math.max(0, (Date.now() - t) / 6e4); return m < 60 ? `${Math.floor(m)}分前` : m < 1440 ? `${Math.floor(m / 60)}時間前` : `${Math.floor(m / 1440)}日前`; };
// 確率は細かい数字に意味がないので5%刻みで見せる
const prob = (p) => { const r = Math.round(p * 20) * 5; return r < 5 ? '5%未満' : r > 95 ? '95%超' : `約${r}%`; };

// GitHub版（PCなしで動く版）かどうか。データは暗号化されていて、合言葉で開く
const CLOUD = document.documentElement.hasAttribute('data-cloud'), IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
let KEY = CLOUD ? localStorage.getItem('key') : null;
function takeKey() {
  const k = CLOUD && location.hash.match(/^#\/key\/([\w-]{22})$/)?.[1];
  if (k) { KEY = k; try { localStorage.setItem('key', k); } catch {} }
  return !!k;
}
class KeyError extends Error {}
async function readBin(name) {
  if (!KEY) throw new KeyError();
  const r = await fetch(`data/${name}?t=${Math.floor(Date.now() / 6e4)}`, { cache: 'no-store' });
  if (!r.ok) throw new Error('データを取得できませんでした');
  const b = new Uint8Array(await r.arrayBuffer());
  try {
    const raw = Uint8Array.from(atob(KEY.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const k = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, k, b.subarray(12))));
  } catch { throw new KeyError(); }
}
const getState = () => (CLOUD ? readBin('state.bin') : api('state'));
function getDetail(id) {
  if (!CLOUD) return api('detail?id=' + encodeURIComponent(id));
  const f = S.quotes.find((x) => x.id === id)?.file;
  return f ? readBin(f) : Promise.reject(new Error('この銘柄のデータがありません'));
}
// 任意の価格に届く確率（過去の到達幅を100等分した表から読む）
function reach(target) {
  const t = D.table, x = Math.log(target / D.quote.price) / t.v, a = Math.abs(x);
  const p = (s) => { const q = x >= 0 ? s.up : s.dn, i = q.findIndex((z) => z >= a); return i < 0 ? 0 : i === 0 ? 1 : 1 - (i - 1 + (a - q[i - 1]) / (q[i] - q[i - 1] || 1)) / 100; };
  return { price: target, w1: p(t.w1), m1: p(t.m1) };
}

let S = null, D = null, span = '1m', cat = 'すべて', order = 'score', found = null;
const lastVisit = +localStorage.getItem('visit') || 0;
addEventListener('pagehide', () => { try { localStorage.setItem('visit', Date.now()); } catch {} });

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
}
async function api(name, body) {
  const r = await fetch('api/' + name, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || '通信に失敗しました');
  return j;
}
async function act(name, body, msg) {
  try { const j = await api(name, body); S.config = j.config; if (msg) toast(msg); return j; }
  catch (e) { toast(e.message); return null; }
}

// ---------- 部品 ----------
const topicHTML = (x) => `<div class="topic"><a href="${esc(x.link)}" target="_blank" rel="noopener">${lastVisit && x.time > lastVisit ? '<span class="new" title="前回見たあとの記事"></span>' : ''}${esc(x.title)}</a>
  <div class="mut">${x.sources > 1 ? `<b>${x.sources}社が報道</b> ・ ` : ''}${esc(x.source)} ・ ${ago(x.time)}</div>
  ${x.more?.length ? `<details class="more"><summary>同じ話題の記事 ${x.more.length}件</summary>${x.more.map((m) => `<a href="${esc(m.link)}" target="_blank" rel="noopener">${esc(m.title)}<span class="mut"> ${esc(m.source)}</span></a>`).join('')}</details>` : ''}</div>`;
const eventHTML = (e) => `<div class="ev ${e.time < Date.now() && !e.holiday ? 'past' : ''}"><time>${e.holiday ? '終日' : hm(e.time)}</time><span>${esc(e.place)}</span>
  <div>${esc(e.title)}${e.high ? '<span class="tag">重要</span>' : ''}${e.forecast || e.previous ? `<small>${[e.forecast && '予想 ' + esc(e.forecast), e.previous && '前回 ' + esc(e.previous)].filter(Boolean).join(' ／ ')}</small>` : ''}</div></div>`;
const NO_EVENTS = '今週の主な予定は終わりました。来週分は週末以降に表示されます。';

// ---------- 今日 ----------
const recent = (x) => Date.now() - x.time < 20 * 36e5;
const movers = (q) => q.filter((x) => x.ratio >= 2 && recent(x)).sort((a, b) => b.ratio - a.ratio);
function lead(q) {
  const [a] = movers(q), rest = q.filter((x) => x !== a && x.ratio >= 1.5 && recent(x)).sort((x, y) => y.ratio - x.ratio);
  if (!a) return '普段より目立って大きな動きはありません。';
  return `${a.name}が普段の${a.ratio.toFixed(1)}倍の${a.chg >= 0 ? '上げ' : '下げ'}（${pct(a.chgPct)}）。${rest.length ? `${rest.slice(0, 3).map((x) => x.name).join('、')}も大きめに動いています。` : 'ほかは普段に近い動きです。'}`;
}
function rowHTML(x, unit) {
  if (x.price == null) return `<div class="row"><div class="nm">${esc(x.name)}</div><div class="mut">${esc(x.error)}</div><div></div></div>`;
  const up = x.chg >= 0;
  const bar = x.ratio == null ? `<div class="mut">${esc(x.error || '過去データ不足')}</div>`
    : `<div class="bar" role="img" aria-label="普段の${x.ratio.toFixed(1)}倍の${up ? '上げ' : '下げ'}"><s style="left:${50 - unit}%"></s><s style="left:${50 + unit}%"></s><i class="${dir(x.chg)}" style="width:${(x.ratio * unit).toFixed(1)}%"></i>${x.ratio >= 1.5 ? `<em class="${up ? 'l' : 'r'}">${x.ratio.toFixed(1)}倍</em>` : ''}</div>`;
  return `<a class="row ${x.open ? '' : 'off'}" href="#/s/${encodeURIComponent(x.id)}">
    <div class="nm">${esc(x.name)}${x.open ? '' : `<small>${md(x.time)} 終了時点</small>`}</div>${bar}
    <div class="pr"><b>${num(x.price, x.dec)}</b>${x.chgPct == null ? '' : `<span class="${dir(x.chg)}">${up ? '▲' : '▼'}${pct(x.chgPct)}</span>`}</div></a>`;
}
function boardHTML(q) {
  const list = [...q].sort((a, b) => (b.ratio ?? -1) - (a.ratio ?? -1)), unit = 49 / Math.max(3, ...q.map((x) => x.ratio || 0));
  return `<section class="card"><h2>普段と比べた今日の値動き</h2>
    <div class="axis"><span></span><div><span>下げ</span><span>上げ</span></div><span></span></div>
    ${list.map((x) => rowHTML(x, unit)).join('')}
    <p class="note">棒の長さは、その銘柄の普段の1日の値動き（薄い縦線）と比べた大きさです。銘柄を押すと、チャートと価格の目安が見られます。</p></section>`;
}
function home() {
  const q = S.quotes, soon = S.events.filter((e) => e.time > Date.now() && !e.holiday).slice(0, 4);
  const used = new Set(), linked = movers(q).filter((x) => x.topic && !used.has(x.topic.link) && used.add(x.topic.link)).slice(0, 3);
  const fired = S.config.fired.filter((f) => Date.now() - f.t < 12 * 36e5).slice(0, 3);
  return `${q.length ? `<p class="lead">${esc(lead(q))}</p>` : ''}
  <div class="cols"><div>${q.length ? boardHTML(q) : ''}</div><div>
    ${fired.length ? `<section class="card"><h2>届いた通知</h2>${fired.map((f) => `<div class="item"><div>${esc(f.title)}<small>${esc(f.body)} ・ ${ago(f.t)}</small></div></div>`).join('')}</section>` : ''}
    ${linked.length ? `<section class="card"><h2>大きく動いた銘柄の関連ニュース</h2>${linked.map((x) => `<div class="topic"><a href="${esc(x.topic.link)}" target="_blank" rel="noopener">${esc(x.topic.title)}</a><div class="mut"><b>${esc(x.name)}</b> ・ ${esc(x.topic.source)} ・ ${ago(x.topic.time)}</div></div>`).join('')}</section>` : ''}
    <section class="card"><h2>これからの予定</h2>${soon.map((e, i) => (i === 0 || day(e.time) !== day(soon[i - 1].time) ? `<div class="mut">${day(e.time)}</div>` : '') + eventHTML(e)).join('') || `<p class="note">${NO_EVENTS}</p>`}</section>
    <section class="card"><h2>主なニュース</h2>${S.topics.filter((t) => !used.has(t.link)).slice(0, 6).map(topicHTML).join('') || '<p class="note">ニュースがありません。</p>'}<a class="back" href="#/news">すべて見る</a></section>
  </div></div>`;
}

// ---------- ニュース・予定 ----------
const CATS = ['すべて', '為替・金利', '株', '仮想通貨', '経済指標', '金・原油'];
function newsView() {
  const l = S.topics.filter((t) => cat === 'すべて' || t.tags.includes(cat)).sort((a, b) => (order === 'score' ? b.score - a.score : b.time - a.time)).slice(0, 50);
  return `<div class="chips"><button class="chip" data-order>${order === 'score' ? '重要な順' : '新しい順'} ⇅</button>${CATS.map((c) => `<button class="chip ${c === cat ? 'on' : ''}" data-cat="${c}">${c}</button>`).join('')}</div>
  <section class="card">${l.map(topicHTML).join('') || '<p class="note">該当するニュースがありません。</p>'}</section>
  <p class="note">重要な順は、金利や経済指標などのテーマ、報じた社の多さ、新しさで並べています。</p>`;
}
function eventsView() {
  const by = new Map();
  for (const e of S.events) { const k = day(e.time); by.set(k, [...(by.get(k) || []), e]); }
  const today = day(Date.now()), list = [...by], i = list.findIndex(([k, l]) => k === today || l.some((e) => e.time >= Date.now()));
  const show = ([k, l]) => `<section class="card"><h2>${k}${k === today ? ' 今日' : ''}</h2>${l.map(eventHTML).join('')}</section>`;
  const next = i < 0 ? [] : list.slice(i), past = i < 0 ? list : list.slice(0, i);
  return `${next.map(show).join('') || `<section class="card">${NO_EVENTS}</section>`}
  ${past.length ? `<details class="tbl"><summary>終わった予定を見る</summary><br>${past.map(show).join('')}</details>` : ''}
  <p class="note">時刻は日本時間です。各国の重要なものと、日米の中程度のものを載せています。出典: Forex Factory（結果の数値は含まれません）。</p>`;
}

// ---------- チャート ----------
function ticks(lo, hi, n = 5) {
  const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw)), m = [1, 2, 2.5, 5, 10].find((x) => x * p >= raw), st = m * p, list = [];
  for (let v = Math.ceil(lo / st) * st; v <= hi; v += st) list.push(+v.toPrecision(12));
  return { list, dec: Math.max(0, -Math.floor(Math.log10(st) + 1e-9) + (m === 2.5 ? 1 : 0)) };
}
function drawChart(el, pts, { fan, marks = [], dec, label }) {
  const W = Math.max(280, el.clientWidth), H = 230, R = 58, B = 22, T = 10, w = W - R, h = H - B - T;
  const L = pts.length - 1, n = L + (fan ? 5 : 0), vals = pts.map((p) => p[1]).concat(fan ? [fan[1].low, fan[1].high, fan[5].low, fan[5].high] : []);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = (hi - lo || hi * 0.01) * 0.06; lo -= pad; hi += pad;
  const X = (i) => 4 + (i / n) * (w - 10), Y = (v) => T + (1 - (v - lo) / (hi - lo)) * h, at = (i, v) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`;
  const t = ticks(lo, hi), xs = [0, Math.round(L / 2), L];
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="img" tabindex="0" aria-label="${esc(`${label(pts[0][0])}の${num(pts[0][1], dec)}から${label(pts[L][0])}の${num(pts[L][1], dec)}までの推移。左右キーで値を読めます`)}">
    ${t.list.map((v) => `<line x1="0" x2="${w}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${w + 6}" y="${Y(v) + 4}">${num(v, t.dec)}</text>`).join('')}
    ${xs.map((i, k) => `<text x="${X(i)}" y="${H - 5}" text-anchor="${['start', 'middle', fan ? 'middle' : 'end'][k]}">${label(pts[i][0])}</text>`).join('')}
    ${fan ? `<polygon points="${at(L, pts[L][1])} ${at(L + 1, fan[1].high)} ${at(L + 5, fan[5].high)} ${at(L + 5, fan[5].low)} ${at(L + 1, fan[1].low)}" fill="var(--blue)" opacity=".2"/>` : ''}
    ${marks.filter((m) => m > lo && m < hi).map((m) => `<line x1="0" x2="${w}" y1="${Y(m)}" y2="${Y(m)}" stroke="var(--ink2)"/><text x="${w - 4}" y="${Y(m) - 4}" text-anchor="end">通知 ${free(m)}</text>`).join('')}
    <polyline points="${pts.map((p, i) => at(i, p[1])).join(' ')}" fill="none" stroke="var(--blue)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${X(L)}" cy="${Y(pts[L][1])}" r="5" fill="var(--blue)" stroke="var(--card)" stroke-width="2"/>
    <g class="hair" visibility="hidden"><line y1="${T}" y2="${T + h}" stroke="var(--ink2)"/><circle r="5" fill="var(--blue)" stroke="var(--card)" stroke-width="2"/></g></svg><div class="tip" hidden></div>`;
  const svg = $('svg', el), hair = $('.hair', el), tip = $('.tip', el);
  let cur = L;
  const show = (i) => {
    cur = Math.max(0, Math.min(L, i));
    const x = X(cur), line = $('line', hair), dot = $('circle', hair);
    hair.setAttribute('visibility', 'visible');
    line.setAttribute('x1', x); line.setAttribute('x2', x); dot.setAttribute('cx', x); dot.setAttribute('cy', Y(pts[cur][1]));
    tip.hidden = false; tip.innerHTML = `<b>${num(pts[cur][1], dec)}</b>${label(pts[cur][0], true)}`;
    tip.style.left = Math.max(52, Math.min(el.clientWidth - 52, (x * el.clientWidth) / W)) + 'px';
  };
  const hide = () => { hair.setAttribute('visibility', 'hidden'); tip.hidden = true; };
  svg.onpointermove = svg.onpointerdown = (e) => { const r = svg.getBoundingClientRect(); show(Math.round(((((e.clientX - r.left) / r.width) * W - 4) / (w - 10)) * n)); };
  svg.onpointerleave = svg.onblur = hide;
  svg.onkeydown = (e) => { const s = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (s) { e.preventDefault(); show(cur + s); } };
}
const SPANS = { '1d': '1日', '1m': '1か月', '6m': '6か月', '5y': '5年' };
function paintChart() {
  const el = $('#plot');
  if (!el || !D) return;
  const q = D.quote, marks = S.config.alerts.filter((a) => a.id === q.id).map((a) => a.price);
  const ymd = (t, full) => { const d = new Date(t), s = `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; return full || span === '5y' ? `${d.getUTCFullYear()}/${s}` : s; };
  const pts = span === '1d' ? D.intraday : D.daily.slice({ '1m': -23, '6m': -127, '5y': 0 }[span]);
  const fan = D.range && (span === '1m' || span === '6m') ? D.range : null;
  if (pts.length < 2) el.innerHTML = '<p class="note">この期間のデータがありません。</p>';
  else drawChart(el, pts, { fan, marks, dec: q.dec, label: span === '1d' ? (t) => hm(t) : ymd });
  $('#fan').textContent = fan ? '右端の色の帯は、この先1週間の終値が約8割の確率で収まる範囲です。' : '';
}

// ---------- 銘柄の詳細 ----------
function detailView() {
  const q = D.quote, d = q.dec, al = S.config.alerts.filter((a) => a.id === q.id), r = D.range;
  const bell = (p) => { const on = al.some((x) => x.price === p); return `<button class="bell ${on ? 'on' : ''}" data-bell="${p}" aria-pressed="${on}" aria-label="${free(p)}で通知">${on ? '設定済み' : '通知'}</button>`; };
  const lv = (l) => `<tr><td>${free(l.price)}</td><td><div class="meter"><u><i style="width:${(l.w1 * 100).toFixed(0)}%"></i></u><span>${prob(l.w1)}</span></div></td><td class="num">${prob(l.m1)}</td><td class="num">${bell(l.price)}</td></tr>`;
  const often = q.ratio == null ? '' : q.ratio < 1.5 ? '珍しくない大きさです。' : q.perYear < 1 ? '年に1回もない大きさです。' : `この大きさの動きは年に${Math.round(q.perYear)}回ほどです。`;
  const daily = D.daily.slice(-21);
  return `<a class="back" href="#/">← 今日</a>
  <div class="cols"><div><section class="card">
    <div class="price">${num(q.price, d)}</div>
    <div class="chg ${dir(q.chg)}">${q.chg >= 0 ? '▲' : '▼'} ${num(Math.abs(q.chg), d)}（${pct(q.chgPct)}）</div>
    <div class="mut">${q.open ? '取引中' : '取引時間外'} ・ ${md(q.time)} ${hm(q.time)} 時点${q.ratio == null ? '' : `<br>普段の1日の${q.ratio.toFixed(1)}倍の値動き。${often}`}</div></section>
  <section class="card"><div class="chips">${Object.entries(SPANS).map(([k, v]) => `<button class="chip ${k === span ? 'on' : ''}" data-span="${k}">${v}</button>`).join('')}</div>
    <div class="plot" id="plot"></div><p class="note" id="fan"></p>
    <details class="tbl"><summary>直近20日の終値を表で見る</summary><table><tr><th>日付</th><th class="num">終値</th><th class="num">前日比</th></tr>${daily.slice(1).map((p, i) => `<tr><td>${new Date(p[0]).toISOString().slice(5, 10).replace('-', '/')}</td><td class="num">${num(p[1], d)}</td><td class="num">${pct((p[1] / daily[i][1] - 1) * 100)}</td></tr>`).reverse().join('')}</table></details></section>
  </div><div>
  ${r ? `<section class="card"><h2>約8割の確率で収まる範囲</h2><div class="ranges">${[[1, '次の取引日'], [5, '1週間後'], [20, '1か月後']].map(([k, n]) => `<div><small>${n}</small>${num(r[k].low, d)}<br>〜 ${num(r[k].high, d)}</div>`).join('')}</div>
    <p class="note">過去の実績: 次の取引日は${D.record[1].pct}%、1週間後は${D.record[5].pct}%が範囲内でした（${D.record[1].days}日分で確認）。残りの約2割は外れます。</p></section>
  <section class="card"><h2>この価格に届く確率</h2><table><tr><th>価格</th><th>1週間以内</th><th class="num">1か月以内</th><th></th></tr>
    ${D.levels.filter((l) => l.price > q.price).map(lv).join('')}<tr class="now"><td colspan="4">現在 ${num(q.price, d)}</td></tr>${D.levels.filter((l) => l.price < q.price).map(lv).join('')}</table>
    <form class="line" id="reach"><input type="number" step="any" min="0" inputmode="decimal" name="price" placeholder="調べたい価格" aria-label="調べたい価格" required><button class="btn">確率を見る</button></form><div id="reachOut"></div>
    <p class="note">期間中に一度でも届く確率です。過去5年の値動きの大きさから計算しており、上がるか下がるかの予想ではありません。過去の検証では、1週間の確率は実際の頻度とほぼ一致し、1か月の低い確率は実際より少し低めに出ていました。</p></section>` : '<section class="card"><p class="note">過去データが足りないため、範囲と確率は計算できません。</p></section>'}
  <section class="card"><h2>${D.ownNews ? '関連ニュース' : 'この分野のニュース'}</h2>${D.topics.map(topicHTML).join('') || '<p class="note">見つかりませんでした。</p>'}</section>
  </div></div>`;
}

// ---------- 通知・設定 ----------
const copyRow = (label, v) => `<div class="item"><div>${label}<small>${esc(v)}</small></div><button class="btn" data-copy="${esc(v)}">コピー</button></div>`;
function cloudSettings() {
  const c = S.config, nm = (id) => c.watch.find((w) => w.id === id)?.name || id;
  return `<div class="cols"><div>
  <section class="card"><h2>ホーム画面に追加する</h2><p class="note">${IOS ? 'この画面を開いたまま、Safariの共有ボタンから「ホーム画面に追加」を選んでください。追加したアプリで合言葉を聞かれたら、下の合言葉を貼り付けてください。' : 'ブラウザのメニュー（⋮）から「ホーム画面に追加」を選んでください。'}</p>${copyRow('合言葉（ほかの人に教えないでください）', KEY)}</section>
  <section class="card"><h2>スマホに届く通知</h2>${c.ntfy ? `<p class="note">無料アプリ「ntfy」を入れ、次のトピック名を購読すると届きます。</p>${copyRow('トピック名', c.ntfy)}` : '<p class="note">まだ設定されていません。PC版の「通知・設定」でトピック名を作ると、ここに表示されます。</p>'}
    <p class="note">大きな値動き: ${c.moveRatio ? `普段の${c.moveRatio}倍から` : '通知しない'} ／ 日米の重要イベントの前: ${c.eventNotice ? '通知する' : '通知しない'}</p></section>
  <section class="card"><h2>価格の通知</h2>${c.alerts.map((a) => `<div class="item"><div>${esc(nm(a.id))} が ${free(a.price)} ${a.dir === 'up' ? '以上' : '以下'}になったら</div></div>`).join('') || '<p class="note">まだありません。</p>'}<p class="note">通知する価格や銘柄は、PC版で変更すると数分後にこちらへ反映されます。</p></section>
  </div><div>
  <section class="card"><h2>届いた通知</h2>${c.fired.slice(0, 15).map((f) => `<div class="item"><div>${esc(f.title)}<small>${esc(f.body)} ・ ${md(f.t)} ${hm(f.t)}</small></div></div>`).join('') || '<p class="note">まだありません。</p>'}</section>
  <section class="card"><h2>更新について</h2><p class="note">およそ10〜30分おきに自動で更新されます。PCの電源が切れていても動きます。数分の差が大事な売買では、証券会社などの価格を見てください。</p></section>
  </div></div>`;
}
const keyView = () => `<section class="card"><h2>合言葉を入力してください</h2><p class="note">PC版の「通知・設定」にあるQRコードを読み取ると、入力なしで開けます。</p><form class="line" id="key"><input type="text" name="k" aria-label="合言葉" autocapitalize="off" autocomplete="off" spellcheck="false" required><button class="btn main">開く</button></form></section>`;
const onPC = ['localhost', '127.0.0.1'].includes(location.hostname);
function phoneHTML() {
  const p = S.phone, awake = `<div class="item first"><label for="aw">起動中はPCをスリープさせない<small>電源につないでいる間だけ。画面は普段どおり消えます</small></label><input type="checkbox" id="aw" ${S.config.awake ? 'checked' : ''}></div><p class="note">PCがスリープすると、スマホから開けなくなり、通知も止まります。</p>`;
  if (!onPC) return `<section class="card"><h2>スマホで使う</h2><p class="note">ブラウザの共有メニューから「ホーム画面に追加」を選ぶと、アプリのように開けます。</p>${awake}</section>`;
  const cl = S.cloud ? `<section class="card"><h2>スマホで使う（PCが切れていてもOK）</h2><div class="qr">${qrSVG(S.cloud.url)}<div>スマホのカメラで読み取ってください。外出先でも見られます。<p class="note">合言葉が入っているので、このQRコードは人に見せないでください。</p>${S.cloud.failed ? '<p class="note"><b>最後の設定変更を反映できませんでした。</b>PCで github-login.bat を実行してください。</p>' : ''}</div></div></section>` : '';
  return `${cl}<section class="card"><h2>${cl ? '自宅のWi-FiでPCにつなぐ（約1分おきに更新）' : 'スマホで使う'}</h2>${p.url ? `<div class="qr">${qrSVG(p.url)}<div>PCと同じWi-Fiにつないだスマホのカメラで読み取ってください。<br><b>${esc(p.url)}</b><p class="note">${p.last ? `スマホなどからの最後の接続: ${md(p.last)} ${hm(p.last)}` : '起動してから、スマホからの接続はまだありません。開けないときは、アプリのフォルダの phone-setup.bat を一度実行してください。'}</p></div></div>` : '<p class="note">PCがネットワークにつながっていません。</p>'}${awake}</section>`;
}
function settingsView() {
  if (CLOUD) return cloudSettings();
  const c = S.config, nm = (id) => c.watch.find((w) => w.id === id)?.name || id;
  return `<div class="cols"><div>
  ${phoneHTML()}
  <section class="card"><h2>価格の通知</h2>${c.alerts.map((a) => `<div class="item"><div>${esc(nm(a.id))} が ${free(a.price)} ${a.dir === 'up' ? '以上' : '以下'}になったら</div><button class="btn" data-unalert="${esc(a.key)}">削除</button></div>`).join('') || '<p class="note">まだありません。「今日」で銘柄を押し、価格の横の「通知」を押すと追加できます。</p>'}</section>
  <section class="card"><h2>自動の通知</h2>
    <div class="item first"><label for="mr">大きな値動き</label><select id="mr">${[[0, '通知しない'], [2.5, '普段の2.5倍から'], [3, '普段の3倍から'], [4, '普段の4倍から']].map(([v, l]) => `<option value="${v}" ${v === c.moveRatio ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="item"><label for="en">日米の重要イベントの10分前</label><input type="checkbox" id="en" ${c.eventNotice ? 'checked' : ''}></div>
    <div class="item"><span>通知が表示されるか確認</span><button class="btn" data-test>テスト通知</button></div>
    <p class="note">通知は、PCでこのアプリを起動している間だけ届きます。</p></section>
  <section class="card"><h2>スマホに通知を送る</h2><p class="note">無料アプリ「ntfy」を使います。スマホにntfyを入れ、下と同じトピック名を購読してください。外出先でも届きます。通知の文面は ntfy.sh を経由し、トピック名を知っている人は読めるので、推測されにくい名前にしてください。</p>
    <form class="line" id="ntfy"><input type="text" name="t" value="${esc(c.ntfy)}" placeholder="未設定" aria-label="トピック名" autocapitalize="off" autocomplete="off"><button type="button" class="btn" data-gen>名前を作る</button><button class="btn main">保存</button></form></section>
  <section class="card"><h2>届いた通知</h2>${c.fired.slice(0, 15).map((f) => `<div class="item"><div>${esc(f.title)}<small>${esc(f.body)} ・ ${md(f.t)} ${hm(f.t)}</small></div></div>`).join('') || '<p class="note">まだありません。</p>'}</section>
  </div><div>
  <section class="card"><h2>銘柄を追加</h2><form class="line" id="find"><input type="text" name="q" placeholder="7203 や nvidia など" aria-label="銘柄を検索" autocomplete="off"><button class="btn">検索</button></form>
    <p class="note">日本株は4桁の証券コード、海外の銘柄は英語名で探せます。</p>
    ${found ? found.map((f) => `<div class="item"><div>${esc(f.name)}<small>${esc(f.id)} ${esc(f.kind)}</small></div><button class="btn" data-add="${esc(f.id)}" data-name="${esc(f.name)}">追加</button></div>`).join('') || '<p class="note"><b>見つかりませんでした。</b></p>' : ''}</section>
  <section class="card"><h2>表示中の銘柄</h2>${c.watch.map((w) => `<div class="item"><div>${esc(w.name)}<small>${esc(w.id)}</small></div><button class="btn" data-unwatch="${esc(w.id)}">外す</button></div>`).join('')}</section>
  <section class="card"><h2>見たくないニュース</h2><p class="note">見出しに次の言葉を含む話題を隠します。「、」で区切ってください。</p><form class="line" id="mute"><input type="text" name="m" value="${esc(c.mute.join('、'))}" aria-label="除外する言葉"><button class="btn main">保存</button></form></section>
  </div></div>`;
}

// ---------- 画面の切り替え ----------
const VIEWS = { '': ['今日', home], news: ['ニュース', newsView], events: ['予定', eventsView], settings: ['通知・設定', settingsView], key: ['通知・設定', settingsView] };
const route = () => { const [, a = '', b = ''] = location.hash.split('/'); return { a, id: a === 's' ? decodeURIComponent(b) : null }; };
function status() {
  if (CLOUD) { $('#status').textContent = Date.now() - S.at > 90 * 6e4 ? `${ago(S.at)}のデータ（更新が遅れています）` : `${hm(S.at)} 時点`; return; }
  $('#status').textContent = S.failed.length ? `${S.failed.join('・')}を取得できませんでした` : `${hm(S.at)} 更新`;
}
function render(keep) {
  if (!S) return;
  const { a, id } = route(), y = scrollY, open = keep ? [...document.querySelectorAll('#view details')].map((d) => d.open) : [];
  document.querySelectorAll('nav a').forEach((n) => n.classList.toggle('on', n.getAttribute('href') === (id ? '#/' : '#/' + (a === 'key' ? 'settings' : a))));
  // iPhone でホーム画面に追加したときに合言葉も一緒に保存されるよう、設定画面のURLに入れておく
  if (CLOUD && a === 'settings') history.replaceState(null, '', '#/key/' + KEY);
  if (id) {
    $('#title').textContent = S.quotes.find((x) => x.id === id)?.name || '銘柄';
    if (D?.quote.id === id) { $('#view').innerHTML = detailView(); paintChart(); } else $('#view').innerHTML = '<a class="back" href="#/">← 今日</a><p class="note">読み込み中…</p>';
  } else {
    const [title, view] = VIEWS[a] || VIEWS[''];
    $('#title').textContent = title; $('#view').innerHTML = view();
  }
  if (keep) { document.querySelectorAll('#view details').forEach((d, i) => { d.open = !!open[i]; }); scrollTo(0, y); }
  status();
}
async function loadDetail(keep) {
  const { id } = route();
  if (!id) return;
  try { const d = await getDetail(id); if (route().id === id) { D = d; render(keep); } }
  catch (e) { if (route().id === id && D?.quote.id !== id) $('#view').innerHTML = `<a class="back" href="#/">← 今日</a><p class="note">${esc(e.message)}</p>`; }
}
async function load() {
  const first = !S;
  try { S = await getState(); }
  catch (e) {
    if (e instanceof KeyError) { $('#title').textContent = 'マーケットニュース'; $('#status').textContent = KEY ? '合言葉が違います' : ''; if (!$('#key')) $('#view').innerHTML = keyView(); return; }
    if (CLOUD) { $('#status').textContent = 'データを取得できません。電波の状況を確認してください'; return; }
    $('#status').textContent = 'アプリ本体に接続できません。PCで起動しているか確認してください'; return; }
  // 入力中や設定中の画面は書き換えない
  if (!first && (document.activeElement?.matches('input,select') || /^(settings|key)$/.test(route().a))) return status();
  if (route().id) { if (first) render(); return loadDetail(!first); }
  render(!first);
}

addEventListener('hashchange', () => {
  if (takeKey()) { S = null; location.replace('#/'); return load(); }
  found = null; render(); scrollTo(0, 0); loadDetail(); });
let resizeTimer;
addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(paintChart, 150); });
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if ('order' in d) { order = order === 'score' ? 'time' : 'score'; render(); }
  else if (d.cat) { cat = d.cat; render(); }
  else if (d.span) { span = d.span; document.querySelectorAll('[data-span]').forEach((x) => x.classList.toggle('on', x === b)); paintChart(); }
  else if (d.bell) {
    const id = D.quote.id, price = +d.bell, a = S.config.alerts.find((x) => x.id === id && x.price === price);
    if (await (a ? act('unalert', { key: a.key }, '通知を取り消しました') : act('alert', { id, price }, `${free(price)} になったら通知します`))) render(true);
  } else if (d.unalert) { if (await act('unalert', { key: d.unalert }, '削除しました')) render(true); }
  else if (d.unwatch) {
    if (confirm('この銘柄を一覧から外しますか？ 設定した価格の通知も消えます。') && await act('unwatch', { id: d.unwatch }, '外しました')) { render(true); load(); }
  } else if (d.add) {
    const name = prompt('表示する名前（日本語にすると、関連ニュースも見つかりやすくなります）', d.name);
    if (name === null) return;
    b.disabled = true;
    if (await act('watch', { id: d.add, name }, '追加しました')) { found = null; render(true); load(); } else b.disabled = false;
  } else if ('gen' in d) $('#ntfy input').value = 'market-' + [...crypto.getRandomValues(new Uint8Array(12))].map((x) => (x % 36).toString(36)).join('');
  else if (d.copy) { try { await navigator.clipboard.writeText(d.copy); toast('コピーしました'); } catch { toast('コピーできませんでした。長押しで選択してください'); } }
  else if ('test' in d) {
    b.disabled = true;
    const j = await act('test', {});
    b.disabled = false;
    if (j) toast(`PC: ${j.result.pc ? '送りました' : '送れませんでした'}${j.result.phone == null ? '' : ` ／ スマホ: ${j.result.phone ? '送りました' : '送れませんでした'}`}`);
  }
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'mr') act('prefs', { moveRatio: +e.target.value }, '保存しました');
  if (e.target.id === 'aw') act('prefs', { awake: e.target.checked }, e.target.checked ? '起動中はスリープしません' : '普段どおりスリープします');
  if (e.target.id === 'en') act('prefs', { eventNotice: e.target.checked }, '保存しました');
});
document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, v = Object.fromEntries(new FormData(f));
  if (f.id === 'ntfy') act('prefs', { ntfy: v.t.trim() }, v.t.trim() ? '保存しました。テスト通知で確認できます' : 'スマホ通知を止めました');
  if (f.id === 'mute' && await act('prefs', { mute: v.m.split(/[、,]/) }, '保存しました')) load();
  if (f.id === 'find') { try { found = await api('search?q=' + encodeURIComponent(v.q)); render(true); } catch (x) { toast(x.message); } }
  if (f.id === 'key') { KEY = v.k.trim(); try { localStorage.setItem('key', KEY); } catch {} load(); }
  if (f.id === 'reach' && +v.price > 0) {
    const r = reach(+v.price), on = S.config.alerts.some((a) => a.id === D.quote.id && a.price === r.price);
      $('#reachOut').innerHTML = `<div class="item first"><div><b>${free(r.price)}</b> に届く確率<small>1週間以内 ${prob(r.w1)} ／ 1か月以内 ${prob(r.m1)}</small></div><button class="bell ${on ? 'on' : ''}" data-bell="${r.price}">${on ? '設定済み' : '通知'}</button></div>`;
  }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
setInterval(() => { if (!document.hidden) load(); }, CLOUD ? 5 * 60e3 : 60e3);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
if (CLOUD && !IOS) document.head.append(Object.assign(document.createElement('link'), { rel: 'manifest', href: 'manifest.webmanifest' }));
if (takeKey()) history.replaceState(null, '', '#/');
load();
