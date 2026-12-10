// 通信できないときに、最後に見た画面を出す（PC版の /api/ は対象外）
const C = 'mkt-v4';
self.addEventListener('install', (e) => { e.waitUntil(caches.open(C).then((c) => c.addAll(['./', 'style.css', 'qr.js', 'app.js', 'icon.svg']))); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== C).map((k) => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/api/')) return;
  const key = u.origin + u.pathname; // 更新用の ?t= を除いて1件だけ保存する
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const cp = r.clone(); e.waitUntil(caches.open(C).then((c) => c.put(key, cp))); } return r; }).catch(async () => (await caches.match(key)) || Response.error()));
});
