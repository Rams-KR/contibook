// 워십 노트: 악보 이미지 찾기
// 앱은 이 함수만 부른다. 검색 키는 Supabase의 Edge Function 비밀값에만 두고 코드에는 적지 않는다.
//   NAVER_KEY_ID, NAVER_KEY : 네이버 클라우드 NAVER API HUB의 Client ID, Client Secret
// 검색 회사를 바꿀 때는 search 하나만 고치면 된다. 돌려주는 모양은 { items: [{ title, link, thumb, w, h }], more }.
//
// POST { q, start }   -> 검색 결과. 그림마다 표(t)를 붙인다. 이어서 볼 때는 돌려준 next를 start로 보낸다.
// POST { q, posts }   -> 블로그 글 목록 { posts: [{ title, text, link, from, kind, date, rank, t }] }. 네이버 블로그 글에만 표(t)를 붙인다.
// POST { post, t }    -> 블로그 글 하나를 열어 악보로 보이는 그림 { items: [{ link, thumb, w, h, t, tt }] }. 여러 글은 앱이 몇 개씩 나누어 부른다. 못 열면 422 { error: 'post' }.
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
// 블로그 글: 이미지 검색에 거의 나오지 않는 악보를 글로 찾는다
async function posts(q: string) {
  const name = q.replace(/\s*악보$/, '').trim(), tight = (t: string) => t.toLowerCase().replace(/\s+/g, ''), words = name.split(/\s+/).map(tight).filter(Boolean), has = (t: string) => words.every((w) => tight(t).includes(w));
  const one = async (kind: string) => {
    const u = new URL(`https://naverapihub.apigw.ntruss.com/search/v1/${kind}`); for (const [k, v] of Object.entries({ query: q, display: 100, start: 1, sort: 'sim', format: 'json' })) u.searchParams.set(k, String(v));
    const r = await fetch(u, { headers: { 'X-NCP-APIGW-API-KEY-ID': env('NAVER_KEY_ID'), 'X-NCP-APIGW-API-KEY': env('NAVER_KEY') }, signal: AbortSignal.timeout(10000) }); if (!r.ok) { console.error('naver', kind, r.status, (await r.text()).slice(0, 300)); throw Object.assign(new Error('posts'), { code: r.status === 429 ? 'limit' : r.status === 401 || r.status === 403 ? 'key' : 'search' }); }
    return ((await r.json()).items || []).map((x: Record<string, string>) => ({ title: plain(x.title), text: plain(x.description), link: x.link, from: plain(x.bloggername || x.cafename), kind: kind === 'blog' ? '블로그' : '카페', date: x.postdate || '' }));
  };
  const done = await Promise.allSettled([one('blog')]); if (done.every((d) => d.status === 'rejected')) throw (done[0] as PromiseRejectedResult).reason;
  const all = done.flatMap((d) => (d.status === 'fulfilled' ? d.value : [])).filter((x) => /^https?:/.test(x.link) && has(`${x.title} ${x.text}`)), rank = (x: { title: string }) => (!has(x.title) ? 2 : /악보/.test(x.title) ? 0 : 1); // 0 제목에 곡 이름과 악보, 1 제목에 곡 이름만, 2 본문에만
  return [0, 1, 2].flatMap((n) => all.filter((x) => rank(x) === n).map((x) => ({ ...x, rank: n }))).slice(0, 100);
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
  let u = open(link), r: Response; const naver = PIC.test(u.hostname); const signal = AbortSignal.timeout(wait);
  for (let n = 0; ; n += 1) { r = await fetch(u, { redirect: 'manual', signal, headers: { Accept: 'image/*' } }); const to = r.headers.get('location'); if (r.status < 300 || r.status > 399 || !to) break; await r.body?.cancel(); if (n > 2) throw new Error('redirect'); u = open(new URL(to, u).href); if (naver && !PIC.test(u.hostname)) throw new Error('address'); }
  const type = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!r.ok || !r.body || !/^image\/(png|jpe?g|webp|gif|bmp)$/.test(type)) { await r.body?.cancel(); throw new Error(`picture ${r.status} ${type}`); }
  const parts: Uint8Array[] = []; let size = 0; for await (const p of r.body as unknown as AsyncIterable<Uint8Array>) { size += p.length; if (size > MAX) throw new Error('too big'); parts.push(p); }
  return new Response(new Blob(parts as BlobPart[]), { headers: { ...CORS, 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

// 블로그 글 하나 열기. 네이버 블로그와 네이버 그림 서버만 다루고, 다른 곳에서 온 것처럼 꾸미지 않는다
const BLOG = /^(m\.)?blog\.naver\.com$/, PIC = /(^|\.)pstatic\.net$/, WIDE = 966; // 네이버가 글 밖으로 내주는 가장 큰 가로 크기
function mobile(link: string) { // blog.naver.com/아이디/글번호, PostView.naver?blogId=…&logNo=… 를 휴대폰 주소로
  try { const u = new URL(link); if (!BLOG.test(u.hostname)) return ''; const m = /^\/([\w-]+)\/(\d+)\/?$/.exec(u.pathname), id = m?.[1] || u.searchParams.get('blogId') || '', no = m?.[2] || u.searchParams.get('logNo') || ''; return /^[\w-]+$/.test(id) && /^\d+$/.test(no) ? `https://m.blog.naver.com/${id}/${no}` : ''; } catch { return ''; }
}
async function article(link: string) {
  let u = new URL(mobile(link)), r: Response; const signal = AbortSignal.timeout(10000);
  for (let n = 0; ; n += 1) { r = await fetch(u, { redirect: 'manual', signal }); const to = r.headers.get('location'); if (r.status < 300 || r.status > 399 || !to) break; await r.body?.cancel(); const next = mobile(new URL(to, u).href); if (n > 2 || !next) throw new Error('redirect'); u = new URL(next); }
  if (!r.ok || !r.body) { await r.body?.cancel(); throw new Error(`article ${r.status}`); }
  let html = '', size = 0; const text = new TextDecoder(); for await (const p of r.body as unknown as AsyncIterable<Uint8Array>) { size += p.length; if (size > 5e6) throw new Error('too big'); html += text.decode(p, { stream: true }); }
  if (!/se-main-container|post_ct|se_component|postViewArea/.test(html)) throw new Error('no body'); return sheets(html); // 200이어도 지운 글, 이웃만 보는 글의 안내일 수 있다
}
// 그림 태그와 그림 정보(data-linkdata)에서 주소와 원래 크기를 모은다. 크기 지정(? 뒤)을 뗀 주소가 같으면 한 그림이다
function sheets(html: string) {
  const text = html.replace(/&quot;|&#34;/g, '"').replace(/&amp;/g, '&').replace(/\\\//g, '/'), seen = new Map<string, Item>();
  const add = (link: string, w = 0, h = 0) => { try { const u = new URL(link); if (u.port || u.username || !PIC.test(u.hostname) || !/^(postfiles|mblogthumb-phinf|blogfiles|blogthumb)/.test(u.hostname) || /profile|sticker|icon|banner/i.test(u.pathname) || /\.gif$/i.test(u.pathname)) return; const old = seen.get(u.pathname); if (old) { old.w ||= w; old.h ||= h; } else { const src = `https://${u.hostname}${u.pathname}?type=w${WIDE}`; seen.set(u.pathname, { title: '', link: src, thumb: src, w, h }); } } catch { /* 주소가 아닌 것 */ } };
  for (const m of text.matchAll(/data-linkdata='(\{[^']*\})'|data-linkdata="(\{.*?\})"/g)) { try { const d = JSON.parse(m[1] || m[2]); if (d.src) add(d.src, +d.originalWidth || 0, +d.originalHeight || 0); } catch { /* 모양이 다른 것 */ } }
  for (const m of text.matchAll(/<img\b[^>]*>/gi)) { const at = (k: string) => new RegExp(`\\s${k}=["']([^"']+)["']`, 'i').exec(m[0])?.[1] || ''; add(at('data-lazy-src') || at('src'), +at('data-width') || 0, +at('data-height') || 0); }
  const tall = (x: Item) => (x.w && x.h ? (x.h > x.w * 1.1 ? 0 : 1) : 2), all = [...seen.values()].filter((x) => !x.w || !x.h || (x.w >= 400 && x.h >= 400)); // 세로로 긴 것을 앞에. 같은 무리 안에서는 글에 놓인 차례 그대로라 여러 장짜리 악보가 섞이지 않는다
  return [0, 1, 2].flatMap((n) => all.filter((x) => tall(x) === n)).slice(0, 40).map((x) => (x.w > WIDE ? { ...x, w: WIDE, h: Math.round(x.h * WIDE / x.w) } : x));
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS }); if (req.method !== 'POST') return say(405, { error: 'method' });
  try {
    const uid = await who(req); if (!uid) return say(401, { error: 'login' }); if (!env('NAVER_KEY_ID') || !env('NAVER_KEY')) return say(503, { error: 'setup' });
    const b = await req.json().catch(() => ({}));
    if (Array.isArray(b.pics)) {
      const one = async (p: unknown) => { try { const [u, t] = p as string[], till = parseInt(t, 10); if (!(till > Date.now()) || t !== await stamp(uid, u, till)) return ''; const a = new Uint8Array(await (await picture(u, 5000)).arrayBuffer()); if (a.length > (PIC.test(new URL(u).hostname) ? 600000 : 200000)) return ''; let s = ''; for (const c of a) s += String.fromCharCode(c); return btoa(s); } catch { return ''; } };
      return say(200, { pics: await Promise.all(b.pics.slice(0, 60).map(one)) });
    }
    if (typeof b.link === 'string') {
      const till = parseInt(b.t, 10); if (!(till > Date.now()) || b.t !== await stamp(uid, b.link, till)) return say(403, { error: 'old' });
      try { return await picture(b.link); } catch (e) { console.error(String(e)); return say(422, { error: 'picture' }); }
    }
    if (typeof b.post === 'string') {
      const till = parseInt(b.t, 10); if (!(till > Date.now()) || b.t !== await stamp(uid, b.post, till) || !mobile(b.post)) return say(403, { error: 'old' });
      try { const items = await article(b.post), till = Date.now() + 2 * HOUR; for (const x of items) x.t = x.tt = await stamp(uid, x.link, till); return say(200, { items }); } catch (e) { console.error(String(e)); return say(422, { error: 'post' }); }
    }
    const q = String(b.q || '').trim().slice(0, 100), start = Math.min(1000, Math.max(1, Math.floor(+b.start) || 1)); if (!q) return say(400, { error: 'empty' });
    if (b.posts) { const list = await posts(q), till = Date.now() + 2 * HOUR; return say(200, { posts: await Promise.all(list.map(async (x) => (mobile(x.link) ? { ...x, t: await stamp(uid, x.link, till) } : x))) }); }
    const got = await searchAll(q, start), till = Date.now() + 2 * HOUR; for (const x of got.items) { x.t = await stamp(uid, x.link, till); if (!x.cut && x.thumb) x.tt = await stamp(uid, x.thumb, till); } return say(200, got);
  } catch (e) { console.error(String(e)); return say(502, { error: (e as { code?: string }).code || 'search' }); }
});
