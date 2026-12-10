// 通信とキャッシュ
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
async function getText(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`${new URL(url).hostname} -> ${r.status}`);
  return r.text();
}
const getJson = async (url) => JSON.parse(await getText(url));

// 取得中の二重リクエストを防ぎ、失敗したら古い値を返す
const mem = new Map(), busy = new Map();
function cached(key, ttl, fn) {
  const c = mem.get(key);
  if (c && Date.now() - c.t < ttl) return Promise.resolve(c.v);
  if (busy.has(key)) return busy.get(key);
  const p = Promise.resolve().then(fn).then((v) => { mem.set(key, { t: Date.now(), v }); return v; })
    .catch((e) => { if (c) return c.v; throw e; })
    .finally(() => busy.delete(key));
  busy.set(key, p);
  return p;
}
const drop = (key) => mem.delete(key);
module.exports = { getText, getJson, cached, drop };
