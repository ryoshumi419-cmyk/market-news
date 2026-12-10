// 画面に渡すデータの組み立て（PC版とGitHub版で共用）
const { settings } = require('./store');
const market = require('./market');
const news = require('./news');
const calendar = require('./calendar');

const GROUP_TAG = { fx: '為替・金利', stock: '株', crypto: '仮想通貨', other: '金・原油' };
const slim = ({ text, ...x }) => x;
const config = () => { const { watch, alerts, fired, mute, moveRatio, eventNotice, ntfy, awake } = settings; return { watch: watch.map(({ id, name }) => ({ id, name })), alerts, fired, mute, moveRatio, eventNotice, ntfy, awake }; };

// どれかの取得に失敗しても、取れたものは返す
async function state() {
  const [q, t, e] = await Promise.allSettled([market.quotes(), news.topics(), calendar.events()]);
  const val = (r) => (r.status === 'fulfilled' ? r.value : null), topics = val(t)?.items || null;
  const quotes = (val(q)?.items || []).map((x) => {
    const w = settings.watch.find((y) => y.id === x.id), r = topics && w ? news.related(topics, w, 1, true)[0] : null;
    return { ...x, topic: r ? { title: r.title, link: r.link, source: r.source, time: r.time } : null };
  });
  const failed = [!val(q) && '価格', !topics && 'ニュース', !val(e) && '予定'].filter(Boolean);
  return { at: val(q)?.at || null, quotes, topics: topics?.slice(0, 120).map(slim) || [], events: val(e) || [], failed, config: config() };
}
async function detail(w) {
  const [d, t] = await Promise.all([market.detail(w.id), news.topics().catch(() => ({ items: [] }))]);
  const own = news.related(t.items, w, 6);
  return { ...d, topics: (own.length ? own : t.items.filter((x) => x.tags.includes(GROUP_TAG[w.group])).slice(0, 5)).map(slim), ownNews: own.length > 0 };
}
module.exports = { state, detail, config };
