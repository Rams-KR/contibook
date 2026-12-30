// 워십 노트: 악보 이미지 찾기
// 앱은 이 함수만 부른다. 검색 키는 Supabase의 Edge Function 비밀값에만 두고 코드에는 적지 않는다.
//   NAVER_KEY_ID, NAVER_KEY : 네이버 클라우드 NAVER API HUB의 Client ID, Client Secret
// 검색 회사를 바꿀 때는 search 하나만 고치면 된다. 돌려주는 모양은 { items: [{ title, link, thumb, w, h }], more }.
//
// POST { q, start }   -> 검색 결과. 그림마다 표(t)를 붙인다. 이어서 볼 때는 돌려준 next를 start로 보낸다.
// POST { q, posts }   -> 블로그와 카페 글 목록 { posts: [{ title, link, from, kind, date }] }. 글 안의 그림은 꺼내 오지 않는다.
// POST { pics }       -> 작은 그림들 { pics: [base64 또는 ''] }. 앱이 악보인지 사진인지 가려 볼 때 쓴다. [주소, 표]로 받는다.
// POST { link, t }    -> 고른 그림 한 장. 이 함수가 찾아 준 그림만(표가 맞을 때만) 대신 받아 온다.

const env = (k: string) => Deno.env.get(k) || '';
const PAGE = 100, MAX = 15 * 1024 * 1024, HOUR = 3600_000;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const say = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

type Item = { title: string; link: string; thumb: string; w: number; h: number; t?: string; tt?: string; cut?: boolean };
async function search(q: string, start: number, sort = 'sim') {
  const u = new URL('https://naverapihub.apigw.ntruss.com/search/v1/image');
  for (const [k, v] of Object.entries({ query: q, display: PAGE, start, sort, filter: 'all', format: 'json' })) u.searchParams.set(k, String(v));
  const r = await fetch(u, { headers: { 'X-NCP-APIGW-API-KEY-ID': env('NAVER_KEY_ID'), 'X-NCP-APIGW-API-KEY': env('NAVER_KEY') }, signal: AbortSignal.timeout(10000) });
  if (!r.ok) { console.error('naver', r.status, (await r.text()).slice(0, 300)); throw Object.assign(new Error('search'), { code: r.status === 429 ? 'limit' : r.status === 401 || r.status === 403 ? 'key' : 'search' }); }
  const d = await r.json(), items: Item[] = (d.items || []).map((x: Record<string, string>) => ({ title: plain(x.title), link: x.link, thumb: x.thumbnail, w: +x.sizewidth || 0, h: +x.sizeheight || 0 }));
  return { items, more: start + PAGE <= Math.min(1000, d.total || 0) };
}
// 늘 가려 두거나 앞부분만 주는 판매 사이트와, 음원·책·쇼핑·영상 사이트의 표지는 뺀다. 가린 것과 안 가린 것이 섞인 곳은 cut으로 표시해 앱이 그림을 보고 가린다
const CUT = /(^|\.)(akbotong|musicscore|musicfive|scribdassets)\./;
const COVER = /(^|\.)(mapianist|akbobada|musicday|akbonara|ukulscore|musescore|bugsm|genie|melon|maniadb|scdn|sndcdn|ytimg|ggpht|aladin|yes24|ypbooks|kyobobook|coupangcdn|imgnews|godpeople|soomgo|studych)\.|^yt3\.|^(shop|shopping|ldb)[\w-]*[.-]phinf\./;
const MUSIC = /악보|찬양|콘티|코드|ccm|ppt|score|sheet|chord/i;
const LESS = '-마피아 -악보통 -악보바다 -MUSICDAY -벅스 -멜론 -genie -앨범';
// '곡 이름 악보'면 ccm을 붙인 것, 판매·음원 사이트를 뺀 것의 정확한 순과 최신 순까지 네 번 찾아 번갈아 합치고, 제목에 곡 이름이 있는 것을 앞에 둔다
async function searchAll(q: string, start: number) {
  const name = q.replace(/\s*악보$/, '').trim(), wide = name && name !== q && !/ccm|찬양|찬송/i.test(q), done = await Promise.allSettled((wide ? [[q], [`${name} ccm 악보`], [`${q} ${LESS}`], [`${q} ${LESS}`, 'date']] : [[q]]).map(([x, sort]) => search(x, start, sort)));
  if (done[0].status === 'rejected') throw done[0].reason; const got = done.flatMap((d) => (d.status === 'fulfilled' ? [d.value] : [])), seen = new Set<string>(), items: Item[] = [];
  for (let i = 0; i < PAGE; i += 1) for (const g of got) { const x = g.items[i]; if (x && !seen.has(x.link)) { seen.add(x.link); items.push(x); } }
  const tight = (t: string) => t.toLowerCase().replace(/\s+/g, ''), words = name.split(/\s+/).map(tight).filter(Boolean), hit = (x: Item) => words.every((w) => tight(x.title).includes(w));
  const host = (x: Item) => { try { return new URL(x.link).hostname; } catch { return ''; } }, square = (x: Item) => x.w > 0 && Math.abs(x.w / x.h - 1) < 0.08 && !/악보/.test(x.title);
  const kept = items.filter((x) => { const h = host(x); if (!h || COVER.test(h) || square(x) || (!hit(x) && !MUSIC.test(x.title))) return false; if (CUT.test(h)) x.cut = true; return true; });
  return { items: [0, 1, 2].flatMap((n) => kept.filter((x) => (!MUSIC.test(x.title) ? 2 : hit(x) ? 0 : 1) === n)), more: got.some((g) => g.more), next: start + PAGE };
}
// 블로그와 카페 글: 이미지 검색에 거의 나오지 않는 악보를 글로 찾는다. 하나가 안 되면 다른 하나만 돌려준다
async function posts(q: string) {
  const name = q.replace(/\s*악보$/, '').trim(), tight = (t: string) => t.toLowerCase().replace(/\s+/g, ''), words = name.split(/\s+/).map(tight).filter(Boolean), has = (t: string) => words.every((w) => tight(t).includes(w));
  const one = async (kind: string) => {
    const u = new URL(`https://naverapihub.apigw.ntruss.com/search/v1/${kind}`); for (const [k, v] of Object.entries({ query: q, display: 30, start: 1, sort: 'sim', format: 'json' })) u.searchParams.set(k, String(v));
    const r = await fetch(u, { headers: { 'X-NCP-APIGW-API-KEY-ID': env('NAVER_KEY_ID'), 'X-NCP-APIGW-API-KEY': env('NAVER_KEY') }, signal: AbortSignal.timeout(10000) }); if (!r.ok) { console.error('naver', kind, r.status, (await r.text()).slice(0, 300)); throw Object.assign(new Error('posts'), { code: r.status === 429 ? 'limit' : r.status === 401 || r.status === 403 ? 'key' : 'search' }); }
    return ((await r.json()).items || []).map((x: Record<string, string>) => ({ title: plain(x.title), text: plain(x.description), link: x.link, from: plain(x.bloggername || x.cafename), kind: kind === 'blog' ? '블로그' : '카페', date: x.postdate || '' }));
  };
  const done = await Promise.allSettled([one('blog'), one('cafearticle')]); if (done.every((d) => d.status === 'rejected')) throw (done[0] as PromiseRejectedResult).reason;
  const all = done.flatMap((d) => (d.status === 'fulfilled' ? d.value : [])).filter((x) => /^https?:/.test(x.link) && has(`${x.title} ${x.text}`)), rank = (x: { title: string }) => (has(x.title) ? 0 : 2) + (MUSIC.test(x.title) ? 0 : 1);
  return [0, 1, 2, 3].flatMap((n) => all.filter((x) => rank(x) === n)).slice(0, 30).map(({ text: _, ...x }) => x);
}
const plain = (t = '') => t.replace(/<[^>]*>/g, '').replace(/&(lt|gt|quot|#39|amp);/g, (_, k) => ({ lt: '<', gt: '>', quot: '"', '#39': "'", amp: '&' } as Record<string, string>)[k]);

// 로그인한 사람만 쓴다
async function who(req: Request) {
  const auth = req.headers.get('authorization') || ''; if (!/^Bearer ./.test(auth)) return '';
  const r = await fetch(`${env('SUPABASE_URL')}/auth/v1/user`, { headers: { Authorization: auth, apikey: req.headers.get('apikey') || env('SUPABASE_ANON_KEY') }, signal: AbortSignal.timeout(8000) });
  return r.ok ? String((await r.json()).id || '') : '';
}
// 표: 누가, 어느 그림을, 언제까지 받을 수 있는지. 아무 주소나 대신 받아 주는 통로가 되지 않게 한다
async function stamp(uid: string, link: string, till: number) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(`sheet-search:${env('NAVER_KEY')}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${uid}\n${till}\n${link}`))); return `${till}.${[...sig].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}
function open(link: string) { // 바깥 웹 주소만 연다. 숫자 주소와 안쪽 이름은 열지 않는다
  const u = new URL(link), h = u.hostname; if (!/^https?:$/.test(u.protocol) || u.port || u.username || !/\.[a-z][a-z0-9-]*$/i.test(h) || /(^|\.)(localhost|local|internal|localdomain)$/i.test(h)) throw new Error('address'); return u;
}
async function picture(link: string, wait = 20000) {
  let u = open(link), r: Response; const signal = AbortSignal.timeout(wait);
  for (let n = 0; ; n += 1) { r = await fetch(u, { redirect: 'manual', signal, headers: { Accept: 'image/*' } }); const to = r.headers.get('location'); if (r.status < 300 || r.status > 399 || !to) break; await r.body?.cancel(); if (n > 2) throw new Error('redirect'); u = open(new URL(to, u).href); }
  const type = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!r.ok || !r.body || !/^image\/(png|jpe?g|webp|gif|bmp)$/.test(type)) { await r.body?.cancel(); throw new Error(`picture ${r.status} ${type}`); }
  const parts: Uint8Array[] = []; let size = 0; for await (const p of r.body as unknown as AsyncIterable<Uint8Array>) { size += p.length; if (size > MAX) throw new Error('too big'); parts.push(p); }
  return new Response(new Blob(parts as BlobPart[]), { headers: { ...CORS, 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS }); if (req.method !== 'POST') return say(405, { error: 'method' });
  try {
    const uid = await who(req); if (!uid) return say(401, { error: 'login' }); if (!env('NAVER_KEY_ID') || !env('NAVER_KEY')) return say(503, { error: 'setup' });
    const b = await req.json().catch(() => ({}));
    if (Array.isArray(b.pics)) {
      const one = async (p: unknown) => { try { const [u, t] = p as string[], till = parseInt(t, 10); if (!(till > Date.now()) || t !== await stamp(uid, u, till)) return ''; const a = new Uint8Array(await (await picture(u, 5000)).arrayBuffer()); if (a.length > 200000) return ''; let s = ''; for (const c of a) s += String.fromCharCode(c); return btoa(s); } catch { return ''; } };
      return say(200, { pics: await Promise.all(b.pics.slice(0, 60).map(one)) });
    }
    if (typeof b.link === 'string') {
      const till = parseInt(b.t, 10); if (!(till > Date.now()) || b.t !== await stamp(uid, b.link, till)) return say(403, { error: 'old' });
      try { return await picture(b.link); } catch (e) { console.error(String(e)); return say(422, { error: 'picture' }); }
    }
    const q = String(b.q || '').trim().slice(0, 100), start = Math.min(1000, Math.max(1, Math.floor(+b.start) || 1)); if (!q) return say(400, { error: 'empty' });
    if (b.posts) return say(200, { posts: await posts(q) });
    const got = await searchAll(q, start), till = Date.now() + 2 * HOUR; for (const x of got.items) { x.t = await stamp(uid, x.link, till); if (!x.cut && x.thumb) x.tt = await stamp(uid, x.thumb, till); } return say(200, got);
  } catch (e) { console.error(String(e)); return say(502, { error: (e as { code?: string }).code || 'search' }); }
});
