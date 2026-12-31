// 워십 노트: AI 표지 그림. 사이트 파일은 Cloudflare가 그대로 내보내고, /api/cover만 이 파일이 받는다.
// 열쇠는 없다. 로그인한 사람의 표를 Supabase에 그대로 넘겨 한 장을 잡은 뒤(supabase/05_covers.sql) Cloudflare Workers AI로 그린다.
// 켜고 끄기, 하루 장수, 모델, 크기는 Supabase의 private.cover_conf에서 바꾼다. 여기서는 그림에 붙이는 말만 고친다.
//
// POST { word, mood, season } + Authorization -> { image: base64 }, 머리글 x-left(오늘 남은 장수), x-seed
//   못 그리면 { why }: login 로그인, off 꺼짐, mine 내 몫 끝, all 앱 전체 몫 끝, word 쓸 수 없는 말, busy 잠시 붐빔, fail 그 밖
const SB = { url: 'https://ztbcfguuesuufkxfnelm.supabase.co', key: 'sb_publishable_KDnh-Xt6ww6fJyHKAKSy1g_w19slsL1' }; // 공개 키. index.html의 CLOUD와 같다

const MOODS = { calm: 'quiet and still', joy: 'bright, glad and warm', pray: 'contemplative and hushed', hope: 'hopeful, first light breaking', grand: 'majestic and vast' };
// 절기마다 색과, 주제를 적지 않았을 때 그릴 풍경
const SEASONS = {
  '대림절': ['deep violet and indigo with one small warm light', ['a small village on low hills at blue hour with a single lit window', 'a winding road toward a distant lantern at dusk', 'bare winter trees on a snowy ridge before dawn']],
  '성탄절기': ['deep navy and warm gold', ['quiet hills outside Bethlehem on a starry night', 'a snow covered pine forest at night with a warm glow behind the trees', 'a small wooden stable on a distant hill under faint stars']],
  '주현절기': ['fresh teal green and pale gold', ['a calm lake with reeds at sunrise', 'a wide river valley in early morning light', 'desert dunes with a faint path before sunrise']],
  '사순절': ['muted violet and sand', ['an empty desert at dusk with one path leading into soft hills', 'dry grass and lone rocks in a still wilderness', 'an old olive tree on a bare hillside at evening']],
  '고난주간': ['deep wine red and charcoal', ['three far away crosses on a low hill at dusk, small in the distance', 'an olive grove at night with low mist', 'a stony path climbing a dark hill']],
  '부활절': ['warm white and soft gold', ['a garden of white lilies at the bottom edge at sunrise', 'an open meadow with dew in the first morning sun', 'an opened stone tomb in a small garden at dawn, far away']],
  '부활절기': ['warm white, soft gold and spring green', ['a spring meadow with small wild flowers at sunrise', 'blossoming fruit trees along the bottom edge', 'a calm sea shore in early morning']],
  '성령강림절': ['warm coral red and amber', ['wind moving through a field of red poppies at sunset', 'glowing evening clouds over low mountains', 'a wheat field bending in the wind in amber light']],
  '성령강림 후': ['soft green and pale gold', ['a misty meadow at dawn with a lone tree in the lower right', 'layered green mountains in morning haze', 'a wheat field with a narrow path in soft light', 'a quiet stream through a green valley']],
};
// 글이 놓일 위쪽을 비우는 말. 이 모델은 빼 달라는 칸이 따로 없어서 바라는 모습으로 적는다
const frame = (scene, color, mood) => `${scene}. Color palette of ${color}. Mood: ${mood}.
Vertical poster background, portrait orientation, one continuous scene.
The upper 60 percent is only open, calm, low-detail sky with a smooth gradient and a hint of soft thin cloud, nothing else in it, clean negative space.
All scenery and focal elements sit low, inside the bottom third of the image.
Soft even light, gentle tonal transitions, no sun disc and no harsh highlights in the upper area.
Soft painterly landscape, muted cinematic colors, refined, subtle film grain.
Wordless image with no text, no letters, no logos, no watermark, no border.`;
const BAD = /누드|나체|알몸|야한|섹시|피투성이|시체|살인|총기|폭력|학살|자살|나치|욱일|\b(nude|naked|sexy|gore|corpse|kill|gun|suicide|nazi)\b/i;
const WRITE = /글씨|글자|제목|로고|텍스트|워터마크|\b(text|letters?|title|logo|watermark)\b/gi; // 글은 앱이 얹는다

const say = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
const pick = (list) => list[Math.floor(Math.random() * list.length)];

async function draw(ai, { model, w, h }, prompt, seed) { // 모델마다 받는 모양이 다르다. 그림은 풀지 않고 그대로 넘겨 계산 시간을 아낀다
  let input = { prompt, seed };
  if (/flux-2/.test(model)) { const f = new FormData(); for (const [k, v] of Object.entries({ prompt, width: w, height: h, seed })) f.append(k, String(v)); const r = new Response(f); input = { multipart: { body: r.body, contentType: r.headers.get('content-type') } }; }
  const r = await ai.run(model, input, { returnRawResponse: true }); if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 400)}`); return r;
}

async function cover(req, env) {
  if (req.method !== 'POST') return say(405, { why: 'fail' });
  let q; try { q = await req.json(); } catch { return say(400, { why: 'fail' }); }
  const word = String(q?.word || '').replace(/\s+/g, ' ').trim().slice(0, 40), scene = word.replace(WRITE, '').trim(); if (BAD.test(word)) return say(400, { why: 'word' });
  const auth = req.headers.get('authorization') || '', rpc = (fn) => fetch(`${SB.url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: SB.key, 'Content-Type': 'application/json', ...(/^Bearer ./.test(auth) ? { Authorization: auth } : {}) }, body: '{}' });
  const t = await rpc('cover_take'); if (!t.ok) return t.status === 401 || t.status === 403 ? say(401, { why: 'login' }) : say(502, { why: 'fail' });
  const got = await t.json(); if (!got.ok) return say(got.why === 'off' ? 403 : 429, { why: got.why });
  const [color, scenes] = SEASONS[q.season] || SEASONS['성령강림 후'], seed = Math.floor(Math.random() * 2 ** 31);
  try {
    const r = await draw(env.AI, got, frame(scene || pick(scenes), color, MOODS[q.mood] || MOODS.calm), seed);
    return new Response(r.body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'x-left': String(got.left), 'x-seed': String(seed) } });
  } catch (e) { // 오류 번호는 workers-ai/platform/errors: 3036 하루 무료 몫 끝, 3040 붐빔
    const m = String(e?.message || e); console.error('cover', got.model, m); await rpc('cover_back').catch(() => {});
    return /3036|daily free allocation/.test(m) ? say(429, { why: 'all' }) : /3040|capacity/i.test(m) ? say(503, { why: 'busy' }) : /nsfw|flagged|3030/i.test(m) ? say(400, { why: 'word' }) : say(502, { why: 'fail' });
  }
}

export default {
  async fetch(req, env) {
    const { pathname } = new URL(req.url); if (pathname === '/api/cover') { try { return await cover(req, env); } catch (e) { console.error(e); return say(502, { why: 'fail' }); } }
    return pathname.startsWith('/api/') ? say(404, { why: 'fail' }) : env.ASSETS.fetch(req);
  },
};
