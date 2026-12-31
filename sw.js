/* 예배 모드: 인터넷이 끊기거나 화면이 새로 열려도 워십 노트가 뜨도록 앱 화면을 이 기기에 둔다.
   예배 모드를 처음 켤 때만 등록된다. 인터넷이 되면 언제나 새 판을 먼저 쓰고, 6초 안에 다 받지 못하면 저장해 둔 것을 연다. */
const BOX = 'worship-note-1', HOME = new URL('./', self.registration.scope).href;
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(BOX).then((c) => c.add(HOME))); });
self.addEventListener('activate', (e) => e.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith('worship-note-') && k !== BOX) await caches.delete(k); await self.clients.claim(); })()));
async function fresh(req, key) { // 끝까지 받은 것만 쓴다. 받다가 끊긴 화면은 보여 주지도 저장하지도 않는다
  const r = await fetch(req); if (!r.ok) return r; const body = await r.arrayBuffer(), head = { status: 200, headers: { 'content-type': r.headers.get('content-type') || '' } };
  await (await caches.open(BOX)).put(key, new Response(body.slice(0), head)); return new Response(body, head);
}
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url), page = e.request.mode === 'navigate'; if (e.request.method !== 'GET' || !u.href.startsWith(HOME)) return;
  if (page ? !/\/(index\.html)?$/.test(u.pathname) : !/\/(assets\/|manifest\.webmanifest)/.test(u.pathname)) return;
  const key = page ? HOME : u.origin + u.pathname, net = fresh(e.request, key); e.waitUntil(net.catch(() => {}));
  e.respondWith((async () => {
    const had = await (await caches.open(BOX)).match(key); if (!had) return net;
    return Promise.race([net.then((r) => (r.ok ? r : had), () => had), new Promise((ok) => { setTimeout(() => ok(had), 6000); })]);
  })());
});
