// 워십 노트: 시험용. 네이버 블로그 글 안의 악보 그림을 서버에서 꺼낼 수 있는지만 본다. 앱은 이 함수를 부르지 않는다. 시험이 끝나면 지운다.
// 비밀값은 sheet-search와 같다: NAVER_KEY_ID, NAVER_KEY. verify_jwt = false (로그인 확인은 아래 who에서 한다)
//
// POST {} -> { robots, songs: [{ song, found, posts: [{ title, link, status, open, pics, best, tries }] }] }
// 곡은 아래 두 개로 정해 두었고 주소는 받지 않는다. 열 수 있는 곳은 네이버 블로그와 네이버 그림 서버뿐이다.
// 다른 곳에서 온 것처럼 꾸미지 않는다(Referer, 브라우저 이름을 넣지 않는다). 막히면 막힌 대로 알린다. 그림은 돌려주지 않고 크기만 잰다.

const env = (k: string) => Deno.env.get(k) || '';
const SONGS = ['내 마음을 가득 채운', '유월절 어린양의 피로'], POSTS = 3;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const say = (status: number, body: unknown) => new Response(JSON.stringify(body, null, 1), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const BLOG = /^(m\.)?blog\.naver\.com$/, PIC = /(^|\.)pstatic\.net$/;
const plain = (t = '') => t.replace(/<[^>]*>/g, '').replace(/&(lt|gt|quot|#39|amp);/g, (_, k) => ({ lt: '<', gt: '>', quot: '"', '#39': "'", amp: '&' } as Record<string, string>)[k]);

// 로그인한 사람만 쓴다
async function who(req: Request) {
  const auth = req.headers.get('authorization') || ''; if (!/^Bearer ./.test(auth)) return '';
  const r = await fetch(`${env('SUPABASE_URL')}/auth/v1/user`, { headers: { Authorization: auth, apikey: req.headers.get('apikey') || env('SUPABASE_ANON_KEY') }, signal: AbortSignal.timeout(8000) });
  return r.ok ? String((await r.json()).id || '') : '';
}

// 정해 둔 곳만 연다. 다른 곳으로 넘기면 그 주소도 같은 규칙으로 다시 본다
function allow(link: string, host: RegExp) { const u = new URL(link); if (u.protocol === 'http:') u.protocol = 'https:'; if (u.protocol !== 'https:' || u.port || u.username || !host.test(u.hostname)) throw new Error('address'); return u; }
async function get(link: string, host: RegExp, max: number) {
  let u = allow(link, host), r: Response; const signal = AbortSignal.timeout(10000);
  for (let n = 0; ; n += 1) { r = await fetch(u, { redirect: 'manual', signal }); const to = r.headers.get('location'); if (r.status < 300 || r.status > 399 || !to) break; await r.body?.cancel(); if (n > 2) throw new Error('redirect'); u = allow(new URL(to, u).href, host); }
  const parts: Uint8Array[] = []; let size = 0; if (r.body) for await (const p of r.body as unknown as AsyncIterable<Uint8Array>) { size += p.length; if (size > max) throw new Error('big'); parts.push(p); }
  const bytes = new Uint8Array(size); let at = 0; for (const p of parts) { bytes.set(p, at); at += p.length; }
  return { status: r.status, type: (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase(), bytes, url: u.href };
}

async function find(song: string) {
  const u = new URL('https://naverapihub.apigw.ntruss.com/search/v1/blog'); for (const [k, v] of Object.entries({ query: `${song} 악보`, display: 50, start: 1, sort: 'sim', format: 'json' })) u.searchParams.set(k, String(v));
  const r = await fetch(u, { headers: { 'X-NCP-APIGW-API-KEY-ID': env('NAVER_KEY_ID'), 'X-NCP-APIGW-API-KEY': env('NAVER_KEY') }, signal: AbortSignal.timeout(10000) }); if (!r.ok) throw new Error(`search ${r.status}`);
  const tight = (t: string) => t.toLowerCase().replace(/\s+/g, ''), all = ((await r.json()).items || []).map((x: Record<string, string>) => ({ title: plain(x.title), link: String(x.link) })).filter((x: { title: string; link: string }) => mobile(x.link) && tight(x.title).includes(tight(song)));
  return [...all.filter((x: { title: string }) => /악보/.test(x.title)), ...all.filter((x: { title: string }) => !/악보/.test(x.title))] as { title: string; link: string }[];
}
// blog.naver.com/아이디/글번호, PostView.naver?blogId=…&logNo=… 를 휴대폰 주소로
function mobile(link: string) { try { const u = new URL(link); if (!BLOG.test(u.hostname)) return ''; const m = /^\/([\w-]+)\/(\d+)\/?$/.exec(u.pathname), id = m?.[1] || u.searchParams.get('blogId') || '', no = m?.[2] || u.searchParams.get('logNo') || ''; return /^[\w-]+$/.test(id) && /^\d+$/.test(no) ? `https://m.blog.naver.com/${id}/${no}` : ''; } catch { return ''; } }

// 본문 그림: 그림 태그와 그림 정보(data-linkdata)에서 주소와 원래 크기를 모은다. 주소의 ? 뒤는 크기 지정이므로 떼고 같은 그림을 하나로 본다
type Pic = { src: string; shown: string; w: number; h: number };
function pictures(html: string) {
  const text = html.replace(/&quot;|&#34;/g, '"').replace(/&amp;/g, '&').replace(/\\\//g, '/'), seen = new Map<string, Pic>();
  const add = (link: string, w = 0, h = 0) => { try { const u = allow(link, PIC); if (!/^(postfiles|mblogthumb-phinf|blogfiles|blogthumb)/.test(u.hostname) || /profile|sticker|icon|banner|favicon/i.test(u.pathname) || /\.gif$/i.test(u.pathname)) return; const key = u.pathname, old = seen.get(key); if (old) { old.w ||= w; old.h ||= h; } else seen.set(key, { src: `${u.origin}${u.pathname}`, shown: u.href, w, h }); } catch { /* 다른 곳의 그림 */ } };
  for (const m of text.matchAll(/data-linkdata='(\{[^']*\})'|data-linkdata="(\{.*?\})"/g)) { try { const d = JSON.parse(m[1] || m[2]); if (d.src) add(d.src, +d.originalWidth || 0, +d.originalHeight || 0); } catch { /* 모양이 다른 것 */ } }
  for (const m of text.matchAll(/<img\b[^>]*>/gi)) { const at = (k: string) => new RegExp(`\\s${k}=["']([^"']+)["']`, 'i').exec(m[0])?.[1] || ''; add(at('data-lazy-src') || at('src'), +at('data-width') || 0, +at('data-height') || 0); }
  const small = (p: Pic) => p.w > 0 && (p.w < 400 || p.h < 400), score = (p: Pic) => (p.w && p.h ? (p.h / p.w > 1.1 ? 2 : 1) * 1e8 + p.w * p.h : 0);
  return [...seen.values()].filter((p) => !small(p)).sort((a, b) => score(b) - score(a));
}
function measure(b: Uint8Array) { // 그림 머리에서 가로, 세로를 읽는다
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); if (b.length > 24 && v.getUint32(0) === 0x89504e47) return [v.getUint32(16), v.getUint32(20)];
  if (b[0] === 0xff && b[1] === 0xd8) for (let i = 2; i + 9 < b.length;) { if (b[i] !== 0xff) { i += 1; continue; } const k = b[i + 1]; if (k >= 0xc0 && k <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(k)) return [v.getUint16(i + 7), v.getUint16(i + 5)]; if (k === 0xff || k === 0x01 || (k >= 0xd0 && k <= 0xd9)) { i += k === 0xff ? 1 : 2; continue; } i += 2 + v.getUint16(i + 2); }
  return [0, 0];
}
async function tryPic(name: string, link: string) {
  try { const r = await get(link, PIC, 15_000_000), [w, h] = measure(r.bytes), ok = r.status === 200 && /^image\//.test(r.type); return { how: name, status: r.status, ok, type: r.type, w, h, kb: Math.round(r.bytes.length / 1024) }; } catch (e) { return { how: name, status: 0, ok: false, why: String((e as Error).message) }; }
}
async function look(post: { title: string; link: string }) {
  const link = mobile(post.link), out: Record<string, unknown> = { title: post.title, link };
  try {
    const r = await get(link, BLOG, 5_000_000), html = new TextDecoder().decode(r.bytes), pics = r.status === 200 ? pictures(html) : [];
    Object.assign(out, { status: r.status, open: r.status === 200 && /se-main-container|post_ct|se_component|postViewArea/.test(html), kb: Math.round(r.bytes.length / 1024), pics: pics.length }); // open은 글 본문이 정말 왔는지. 200이어도 안내 쪽일 수 있다
    const p = pics[0]; if (!p) return out; out.best = { src: p.src, w: p.w, h: p.h, tall: p.h > p.w * 1.1 };
    const tries = []; for (const [name, u] of [['글에 적힌 주소', p.shown], ['크기 지정 없이', p.src], ['type=w966', `${p.src}?type=w966`], ['type=w3840', `${p.src}?type=w3840`]]) tries.push(await tryPic(name, u)); out.tries = tries;
  } catch (e) { Object.assign(out, { status: 0, open: false, why: String((e as Error).message) }); }
  return out;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS }); if (req.method !== 'POST') return say(405, { error: 'method' });
  try {
    if (!await who(req)) return say(401, { error: 'login' }); if (!env('NAVER_KEY_ID') || !env('NAVER_KEY')) return say(503, { error: 'setup' });
    const robots = await get('https://m.blog.naver.com/robots.txt', BLOG, 100_000).then((r) => ({ status: r.status, text: new TextDecoder().decode(r.bytes).slice(0, 1500) })).catch((e) => ({ status: 0, text: String(e) })); // 네이버가 자동으로 여는 것을 어떻게 정해 두었는지도 함께 본다
    const songs = await Promise.all(SONGS.map(async (song) => { try { const all = await find(song), posts = []; for (const p of all.slice(0, POSTS)) posts.push(await look(p)); return { song, found: all.length, posts }; } catch (e) { return { song, error: String((e as Error).message) }; } })); // 한 곡 안에서는 하나씩 천천히 연다
    const out = { robots, songs }; console.log(JSON.stringify(out)); return say(200, out);
  } catch (e) { console.error(String(e)); return say(502, { error: 'test' }); }
});
