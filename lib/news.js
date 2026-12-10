// ニュース: 集めて、分類して、同じ話題をまとめる
const { getText, cached } = require('./net');
const { settings } = require('./store');

const google = (q) => `https://news.google.com/rss/search?q=${encodeURIComponent(q + ' when:2d')}&hl=ja&gl=JP&ceid=JP:ja`;
const FEEDS = [
  google('為替 OR 円相場 OR ドル円'),
  google('円安 OR 円高 OR 日銀 OR FRB 金利'),
  google('日経平均 OR NYダウ OR 米国株 OR 東京株式'),
  google('ビットコイン OR 仮想通貨 OR 暗号資産'),
  google('米雇用統計 OR CPI OR FOMC OR 日銀会合 OR GDP'),
  google('金価格 OR 金相場 OR 原油価格'),
  google('ユーロドル OR ユーロ円 OR ポンド円 OR 豪ドル OR ECB'),
  google('イーサリアム'),
  'https://news.yahoo.co.jp/rss/categories/business.xml',
];

const decode = (s) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&').replace(/<[^>]+>/g, '').trim();
const tag = (b, n) => { const m = b.match(new RegExp(`<${n}[^>]*>([\\s\\S]*?)</${n}>`)); return m ? decode(m[1]) : ''; };
// 全角の「ＣＰＩ」「１６１円」を半角に揃えてから判定する
const norm = (t) => t.normalize('NFKC');

// 「日経平均459円高」を円高、「ダウ300ドル安」「豪ドル高」をドル安・ドル高と間違えないよう直前の文字を見る
const YEN = /(?<![\d万千億銭])円(高|安|買い|売り|急伸|急落|急騰|上昇|下落)/;
const USD = /(?<![\d万千億豪Zダ港])ドル(高|安|買い|売り|上昇|下落)/;
const FX = /為替|外為|\bFX\b|ドル[\/・]?円|(NY|東京|ロンドン|対ドル|の)円(相場|、)|円相場|ユーロ|ポンド|豪ドル|日銀|FRB|FOMC|ECB|利上げ|利下げ|政策金利/;
function tagsOf(t) {
  const o = [];
  if (FX.test(t) || YEN.test(t) || USD.test(t)) o.push('為替・金利');
  if (/日経平均|株(?!式会社)|ダウ(?!ン)|ナスダック|S&P|東証|決算(?!セール)/.test(t)) o.push('株');
  if (/ビットコイン|BTC|仮想通貨|暗号資産|イーサ/.test(t)) o.push('仮想通貨');
  if (/雇用統計|CPI|GDP|PCE|PMI|\bISM\b|物価|経済指標|【指標/.test(t)) o.push('経済指標');
  if (/金価格|金相場|金先物|ゴールド(?!マン)|原油|WTI/.test(t)) o.push('金・原油');
  return o;
}
// 相場を動かしやすいテーマほど高い点
const THEMES = [
  [/FOMC|FRB|日銀|ECB|BOE|利上げ|利下げ|金融政策|政策金利/, 3],
  [/雇用統計|CPI|PCE|GDP|消費者物価|小売売上|PMI|\bISM\b|失業率/, 3],
  [/為替介入|財務相|財務省|財務官/, 3],
  [/急落|急騰|暴落|急伸|急反発|最高値|最安値|史上最|過去最/, 2],
  [/関税|大統領|地政学|中東|ウクライナ|制裁|戦争|停戦|選挙|政権/, 2],
  [/ETF承認|\bSEC\b|ハッキング|流出|規制/, 2],
  [/決算|エヌビディア|NVIDIA|半導体/, 1],
];
const GOOD_SRC = /ロイター|Reuters|ブルームバーグ|Bloomberg|日本経済新聞|共同通信|時事|株探|NHK|CoinDesk|CoinPost|朝日|毎日|読売|BBC/i;
// ニュースではないページ（銘柄情報・業者のお知らせなど）と、毎日出る定型の見通し記事
const NOT_NEWS = /基準価[額格]|投資信託情報|株価・株式情報|為替レート・相場|指数情報|構成銘柄一覧|メンテナンス|お知らせ ?\||注意喚起|【セミナー】|適時開示|大量保有報告書|リアルタイム表示|FXレート/;
// 追加した株のニュースは、会社の宣伝やスポーツを除いて株価・業績の話題だけにする
const BUSINESS = /株(?!式会社)|決算|業績|[増減]益|[増減]収|[上下]方修正|見通し|販売台数|世界販売|生産|買収|提携|リコール|関税|配当/;
const ROUTINE = /(今日|今夜|今週|週間|これから)の?見通し|為替予想|ライブトレード|リアルトレード|テクニカル|予想レンジ|ピボット|注文情報|オプション|指標発表予定|まもなく|四本値|リアルタイムオーダー/;
const MINOR = /ズロチ|トルコリラ|メキシコペソ|ランド円|ノルウェー|スウェーデン|ポーランド/;
function weight(t, source) {
  let s = 0;
  for (const [re, w] of THEMES) if (re.test(t)) s += w;
  if (GOOD_SRC.test(source)) s += 1;
  s = Math.min(s, 6);
  if (ROUTINE.test(t)) s -= 4;
  if (/このあと|控え|発表前|に注目|見極め/.test(t)) s -= 2; // 発表前の記事は、すぐ古くなる
  if (MINOR.test(t)) s -= 3;
  return s;
}

function parse(xml, url) {
  const yahoo = url.includes('yahoo.co.jp'), out = [];
  for (const b of (xml.match(/<item>[\s\S]*?<\/item>/g) || []).slice(0, 50)) {
    let title = tag(b, 'title'), source = tag(b, 'source');
    const tail = title.match(yahoo ? /^(.*)[(（]([^()（）]+)[)）]$/ : /^(.*) - ([^-]+)$/);
    if (tail) { title = tail[1]; source = source || tail[2].trim(); }
    // Google 経由の Yahoo 記事は「見出し(配信元)」が残るので、元の配信元に直す
    const inner = /^Yahoo!/.test(source) && title.match(/^(.*)[(（]([^()（）]{2,20})[)）]$/);
    if (inner) { title = inner[1]; source = inner[2]; }
    source = source.split(/ [-|] /)[0].trim();
    title = title.replace(/\s+[-|｜]\s+[^-|｜]{1,16}$/, '').replace(/[\s-]+$/, '').trim(); // 末尾に残ったサイト名
    const t = norm(title), time = new Date(tag(b, 'pubDate')).getTime(), link = tag(b, 'link');
    if (!title || !isFinite(time) || !/^https?:/.test(link) || NOT_NEWS.test(t)) continue;
    const tags = tagsOf(t);
    if (yahoo && !tags.length) continue;
    out.push({ title, t, link, source: source || 'Yahoo!ニュース', time, tags, w: weight(t, source) });
  }
  return out;
}

// 見出しの2文字ずつの並びの似かた(TF-IDF・コサイン類似度)で同じ話題をまとめる
function cluster(items, th = 0.24) {
  const grams = items.map(({ t }) => {
    const m = new Map();
    const s = t.replace(/[【\[(].*?[】\])]/g, ' ').replace(/\d{4}[\/年]\d+[\/月]\d+日?号?/g, ' ').replace(/[^\p{L}\p{N}%.]+/gu, ' ');
    for (const w of s.split(/\s+/)) for (let i = 0; i < w.length - 1; i++) { const k = w.slice(i, i + 2); if (!/^[ぁ-ん]{2}$/.test(k)) m.set(k, 1); }
    return m;
  });
  const df = new Map();
  grams.forEach((m) => m.forEach((_, k) => df.set(k, (df.get(k) || 0) + 1)));
  for (const m of grams) {
    let n = 0;
    for (const k of m.keys()) { const w = Math.log(1 + items.length / df.get(k)); m.set(k, w); n += w * w; }
    for (const [k, w] of m) m.set(k, w / Math.sqrt(n));
  }
  const cos = (a, b) => { let s = 0; for (const [k, w] of a) if (b.has(k)) s += w * b.get(k); return s; };
  const groups = [];
  items.forEach((_, i) => {
    let best = null, top = th;
    for (const g of groups) { const s = g.reduce((x, j) => x + cos(grams[i], grams[j]), 0) / g.length; if (s >= top) { top = s; best = g; } }
    if (best) best.push(i); else groups.push([i]);
  });
  return groups.map((g) => g.map((i) => items[i]));
}
function toTopic(list, now = Date.now()) {
  const by = [...list].sort((a, b) => b.w - a.w || b.time - a.time), head = by[0];
  const sources = new Set(list.map((x) => x.source)).size, time = Math.max(...list.map((x) => x.time));
  return {
    title: head.title, link: head.link, source: head.source, time, sources,
    tags: [...new Set(list.flatMap((x) => x.tags))],
    score: +(head.w + 2.5 * Math.log2(sources) - (now - time) / 36e5 / 8).toFixed(2), // 重要テーマ・報道の多さ・新しさ
    more: by.slice(1, 9).map(({ title, link, source, time }) => ({ title, link, source, time })),
    text: list.map((x) => x.t).join('\n'),
  };
}

const collect = () => {
  const own = settings.watch.filter((w) => w.custom), custom = own.map((w) => google(`"${w.name}" ${w.group === 'stock' ? '(株価 OR 決算 OR 業績 OR 株式)' : '(相場 OR 価格)'}`));
  return cached('news:' + custom.join(), 5 * 60e3, async () => {
    const urls = [...FEEDS, ...custom];
    const res = await Promise.allSettled(urls.map(getText));
    if (res.every((r) => r.status !== 'fulfilled')) throw new Error('ニュースを取得できませんでした');
    const seen = new Set(), items = [];
    res.forEach((r, i) => {
      if (r.status !== 'fulfilled') return;
      const stock = own[i - FEEDS.length]?.group === 'stock';
      for (const x of parse(r.value, urls[i])) { if (stock && !BUSINESS.test(x.t)) continue; const k = x.t.slice(0, 28); if (!seen.has(k)) { seen.add(k); items.push(x); } }
    });
    items.sort((a, b) => b.time - a.time);
    return { at: Date.now(), topics: cluster(items.slice(0, 350)).map((g) => toTopic(g)) };
  });
};
async function topics() {
  const { at, topics: all } = await collect(), mute = settings.mute.map(norm);
  return { at, items: all.filter((x) => !mute.some((m) => norm(x.title).includes(m))).sort((a, b) => b.score - a.score) };
}
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// 銘柄名そのものが見出しにある話題 → まとめた記事のどれかにある話題 → 関係の深いテーマ の順
function related(list, w, n = 5, strict = false) {
  const re = new RegExp(w.news || escapeRe(norm(w.name))), near = w.near && !strict && new RegExp(w.near);
  const out = [list.filter((x) => re.test(norm(x.title))), strict ? [] : list.filter((x) => re.test(x.text)), near ? list.filter((x) => near.test(norm(x.title))) : []].flat();
  return [...new Set(out)].slice(0, n);
}
module.exports = { topics, related, tagsOf, weight, norm, cluster, parse };
