// 워십 노트: 휴대폰 알림 보내기(웹 푸시 표준, 2027-01-02)
// 누구에게 보낼지는 데이터베이스(supabase/14_push.sql의 push_take)가 정한다. 이 함수는 꺼내 온 기기마다 글을 암호화해 브라우저 회사의 알림 서버로 보낸다. 돈이 드는 것은 쓰지 않는다.
// 비밀값: PUSH_PUBLIC, PUSH_PRIVATE (VAPID 키 한 쌍. 만들기: npx web-push generate-vapid-keys). 바꾸면 모든 사람이 알림을 다시 켜야 한다.
//
// GET              -> { key }  앱이 알림을 켤 때 쓰는 공개 키. 비밀값을 넣지 않은 서버면 404라서 앱이 알림을 권하지 않는다
// POST { t, c, k } -> { n }    t: 팀, c: 콘티, k: share(공유) 또는 done(편곡 끝). n은 보낸 기기 수
//                              로테이션(17_rota.sql)은 k: rota(c는 2027-01 같은 달), swap, swapyes, swapno(c는 교체 부탁 번호)

const env = (k: string) => Deno.env.get(k) || '';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
const say = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const SITE = 'https://worship-note.worshipnote.workers.dev/'; // 알림 서버가 보내는 곳을 알 수 있게 적는 주소. 이메일은 적지 않는다
const SAY: Record<string, string> = { share: '콘티가 완성됐어요. 확인해 주세요.', done: '편곡이 끝났어요. 확인해 주세요.', rota: '로테이션이 나왔어요. 내 차례를 확인해 주세요.', swap: '교체 부탁이 왔어요. 확인해 주세요.', swapyes: '교체가 됐어요. 바뀐 로테이션을 확인해 주세요.', swapno: '교체가 어렵다고 해요. 다른 사람에게 부탁해 주세요.' };

const enc = (t: string) => new TextEncoder().encode(t);
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const un64 = (t: string) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const join = (...l: Uint8Array[]) => { const out = new Uint8Array(l.reduce((n, x) => n + x.length, 0)); let at = 0; for (const x of l) { out.set(x, at); at += x.length; } return out; };
const EC = { name: 'ECDH', namedCurve: 'P-256' };
async function hkdf(salt: Uint8Array, key: Uint8Array, info: Uint8Array, n: number) {
  const k = await crypto.subtle.importKey('raw', key, 'HKDF', false, ['deriveBits']); return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, n * 8));
}
// 받는 기기만 풀 수 있게 잠근다(RFC 8291, aes128gcm)
async function seal(text: string, p: string, a: string) {
  const to = un64(p), me = await crypto.subtle.generateKey(EC, true, ['deriveBits']) as CryptoKeyPair, mine = new Uint8Array(await crypto.subtle.exportKey('raw', me.publicKey)), salt = crypto.getRandomValues(new Uint8Array(16));
  const both = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', to, EC, false, []) }, me.privateKey, 256)), ikm = await hkdf(un64(a), both, join(enc('WebPush: info\0'), to, mine), 32);
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, ikm, enc('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']), iv = await hkdf(salt, ikm, enc('Content-Encoding: nonce\0'), 12);
  return join(salt, new Uint8Array([0, 0, 16, 0, mine.length]), mine, new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(enc(text), new Uint8Array([2])))));
}
// 우리가 보냈다는 서명(VAPID)
async function sign(aud: string) {
  const pub = un64(env('PUSH_PUBLIC')), key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: b64(pub.slice(1, 33)), y: b64(pub.slice(33)), d: env('PUSH_PRIVATE') }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const body = `${b64(enc('{"typ":"JWT","alg":"ES256"}'))}.${b64(enc(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SITE })))}`;
  return `vapid t=${body}.${b64(new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc(body))))}, k=${env('PUSH_PUBLIC')}`;
}

// 로그인한 사람만 쓴다
async function who(req: Request) {
  const auth = req.headers.get('authorization') || ''; if (!/^Bearer ./.test(auth)) return '';
  const r = await fetch(`${env('SUPABASE_URL')}/auth/v1/user`, { headers: { Authorization: auth, apikey: req.headers.get('apikey') || env('SUPABASE_ANON_KEY') }, signal: AbortSignal.timeout(8000) });
  return r.ok ? String((await r.json()).id || '') : '';
}
async function rpc(fn: string, body: unknown) {
  const k = env('SUPABASE_SERVICE_ROLE_KEY'), r = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: k, Authorization: `Bearer ${k}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
  const t = await r.text(); if (!r.ok) throw new Error(`${fn} ${r.status} ${t.slice(0, 200)}`); return t ? JSON.parse(t) : null;
}

type Sub = { e: string; p: string; a: string };
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  try {
    if (!env('PUSH_PUBLIC') || !env('PUSH_PRIVATE')) return say(404, { error: 'off' });
    if (req.method === 'GET') return say(200, { key: env('PUSH_PUBLIC') });
    const u = await who(req); if (!u) return say(401, { error: 'login' });
    const { t, c, k } = await req.json().catch(() => ({})); if (!/^[0-9a-f-]{36}$/.test(t) || typeof c !== 'string' || c.length > 60 || !SAY[k]) return say(400, { error: 'bad' });
    const job = await rpc('push_take', { u, t, c, k }); if (!job) return say(200, { n: 0 });
    const text = JSON.stringify({ title: `${job.team} · ${job.head || `${job.day ? `${job.day} ` : ''}콘티`}`, body: SAY[k], go: `${t}.${job.head ? 'rota' : c}`, tag: `${k}.${c}` }), auth = new Map<string, Promise<string>>(), gone: string[] = []; let n = 0;
    await Promise.all(job.subs.map(async (s: Sub) => { // 한 대가 안 되어도 나머지는 보낸다
      try {
        const at = new URL(s.e).origin; if (!auth.has(at)) auth.set(at, sign(at));
        const r = await fetch(s.e, { method: 'POST', headers: { Authorization: await auth.get(at)!, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '172800', Urgency: 'high' }, body: await seal(text, s.p, s.a), signal: AbortSignal.timeout(10000) }), why = await r.text(); // 꺼진 휴대폰에는 이틀 안에 켜면 간다
        if (r.ok) n += 1; else if (r.status === 404 || r.status === 410) gone.push(s.e); else console.error('push', at, r.status, why.slice(0, 200));
      } catch (e) { console.error('push', e); }
    }));
    if (gone.length) await rpc('push_gone', { es: gone }); return say(200, { n });
  } catch (e) { console.error(e); return say(500, { error: 'fail' }); }
});
