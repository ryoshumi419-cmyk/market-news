// 経済指標・要人発言の予定（Forex Factory の今週分フィード）
const { getJson, cached } = require('./net');
const store = require('./store');

const PLACE = { USD: '米国', JPY: '日本', EUR: 'ユーロ圏', GBP: '英国', AUD: '豪州', NZD: 'NZ', CAD: 'カナダ', CHF: 'スイス', CNY: '中国', All: '全体' };
const JA = [
  ['Federal Funds Rate', 'FRB 政策金利'], ['FOMC Economic Projections', 'FOMC 経済見通し'], ['FOMC Statement', 'FOMC 声明'], ['FOMC Press Conference', 'FRB議長 記者会見'], ['FOMC Meeting Minutes', 'FOMC 議事要旨'],
  ['BOJ Policy Rate', '日銀 政策金利'], ['Monetary Policy Statement', '金融政策の声明'], ['BOJ Outlook Report', '日銀 展望レポート'], ['BOJ Press Conference', '日銀総裁 記者会見'], ['BOJ Summary of Opinions', '日銀 主な意見'],
  ['Main Refinancing Rate', 'ECB 政策金利'], ['ECB Press Conference', 'ECB総裁 記者会見'], ['Official Bank Rate', '英中銀 政策金利'], ['Cash Rate', '豪中銀 政策金利'], ['Official Cash Rate', 'NZ中銀 政策金利'], ['Overnight Rate', 'カナダ中銀 政策金利'], ['SNB Policy Rate', 'スイス中銀 政策金利'],
  ['Non-Farm Employment Change', '雇用統計 非農業部門雇用者数'], ['ADP Non-Farm Employment Change', 'ADP 雇用者数'], ['Average Hourly Earnings', '平均時給'], ['Unemployment Rate', '失業率'], ['Unemployment Claims', '新規失業保険申請件数'], ['JOLTS Job Openings', 'JOLTS 求人件数'],
  ['Core CPI', 'コア消費者物価(CPI)'], ['CPI', '消費者物価(CPI)'], ['National Core CPI', '全国コア消費者物価'], ['Tokyo Core CPI', '東京都区部コア消費者物価'], ['CPI Flash Estimate', '消費者物価 速報'], ['Core CPI Flash Estimate', 'コア消費者物価 速報'], ['Core PPI', 'コア生産者物価(PPI)'], ['PPI', '生産者物価(PPI)'], ['Core PCE Price Index', 'コアPCE物価'],
  ['Prelim GDP', 'GDP 改定値'], ['Advance GDP', 'GDP 速報値'], ['Final GDP', 'GDP 確報値'], ['GDP', 'GDP'], ['Retail Sales', '小売売上高'], ['Core Retail Sales', 'コア小売売上高'], ['Employment Change', '雇用者数'], ['Claimant Count Change', '失業保険申請者数'],
  ['ISM Manufacturing PMI', 'ISM 製造業景況指数'], ['ISM Services PMI', 'ISM 非製造業景況指数'], ['Flash Manufacturing PMI', '製造業PMI 速報'], ['Flash Services PMI', 'サービス業PMI 速報'], ['Manufacturing PMI', '製造業PMI'], ['CB Consumer Confidence', '消費者信頼感指数'], ['Prelim UoM Consumer Sentiment', 'ミシガン大 消費者態度指数 速報'], ['Prelim UoM Inflation Expectations', 'ミシガン大 期待インフレ率 速報'],
  ['Tankan Manufacturing Index', '日銀短観 大企業製造業'], ['Tankan Non-Manufacturing Index', '日銀短観 大企業非製造業'], ['Existing Home Sales', '中古住宅販売'], ['New Home Sales', '新築住宅販売'], ['Bank Holiday', '休場'], ['Empire State Manufacturing Index', 'NY連銀 製造業景気指数'], ['Philly Fed Manufacturing Index', 'フィラデルフィア連銀 製造業景気指数'], ['Household Spending', '家計支出'],
];
const DICT = new Map(JA), SPAN = { 'm/m': '前月比', 'q/q': '前期比', 'y/y': '前年比' };
const BANK = { RBA: '豪中銀', RBNZ: 'NZ中銀', BOC: 'カナダ中銀', SNB: 'スイス中銀', ECB: 'ECB', BOE: '英中銀', BOJ: '日銀', FOMC: 'FOMC' };
const ACT = { 'Rate Statement': '声明', 'Monetary Policy Statement': '金融政策の声明', 'Monetary Policy Assessment': '金融政策の評価', 'Monetary Policy Report': '金融政策の報告', 'Press Conference': '総裁 記者会見', 'Meeting Minutes': '議事要旨' };
function translate(title) {
  const m = title.match(/^(.*?)(?: ([mqy]\/[mqy]))?$/), ja = DICT.get(m[1]);
  if (ja) return ja + (m[2] ? ` ${SPAN[m[2]] || m[2]}` : '');
  const bk = title.match(/^([A-Z]{3,4}) (.*)$/);
  if (bk && BANK[bk[1]] && ACT[bk[2]]) return `${BANK[bk[1]]} ${ACT[bk[2]]}`;
  const sp = title.match(/^(.*) Speaks$/);
  return sp ? `${sp[1].replace('FOMC Member', 'FRB理事・総裁').replace('Fed Chair', 'FRB議長').replace('BOJ Gov', '日銀総裁').replace('ECB President-Designate', '次期ECB総裁').replace('ECB President', 'ECB総裁').replace('Treasury Sec', '財務長官').replace('President', '大統領')} 発言` : title;
}
function pick(raw) {
  return raw.filter((e) => e.impact === 'High' || (e.impact === 'Medium' && /USD|JPY/.test(e.country)) || (e.impact === 'Holiday' && /USD|JPY/.test(e.country)))
    .map((e) => ({ time: Date.parse(e.date), place: PLACE[e.country] || e.country, cur: e.country, title: translate(e.title), high: e.impact === 'High', holiday: e.impact === 'Holiday', forecast: e.forecast || '', previous: e.previous || '' }))
    .filter((e) => isFinite(e.time)).sort((a, b) => a.time - b.time);
}
// 配信元の負担を避けるため取得は6時間ごと。再起動しても保存分を使う
const events = () => cached('calendar', 30 * 60e3, async () => {
  const old = store.read('cache_calendar', null);
  if (old && Date.now() - old.at < 6 * 3600e3) return pick(old.raw);
  try {
    const raw = await getJson('https://nfs.faireconomy.media/ff_calendar_thisweek.json');
    if (!Array.isArray(raw)) throw new Error('形式が違います');
    store.write('cache_calendar', { at: Date.now(), raw });
    return pick(raw);
  } catch (e) { if (old) return pick(old.raw); throw e; }
});
module.exports = { events, translate, pick };
