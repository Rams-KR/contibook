/* 워십 노트 연습용: 본 사이트 파일을 그대로 열되, 서버 주소 한 줄만 이 컴퓨터의 연습용 서버로 바꿔 끼운다.
   본 사이트 파일은 고치지 않는다. 실제 서버 주소가 화면에 하나라도 남으면 열지 않는다.
     node lab/local/start.mjs        켜기 (http://127.0.0.1:8790)
     node lab/local/start.mjs open   켜고 브라우저로 열기 (연습용 켜기.cmd)
     node lab/local/start.mjs stop   끄기 (넣어 둔 콘티와 계정은 남는다) */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = resolve(HERE, '../..'), PORT = 8790, NET = 'worship-note-local', BOOK = join(HERE, 'accounts.local.json');
const LIVE = 'ztbcfguuesuufkxfnelm', OPEN = process.argv[2] === 'open', TEAM = [['leader', '한지우', '찬양 인도자'], ['master', '김서연', '밴드 마스터'], ['session', '박준호', '세션'], ['guest', '최민지', '역할 없음']];
const show = () => OPEN && spawnSync('cmd', ['/c', 'start', '', `http://127.0.0.1:${PORT}`], { stdio: 'ignore' });
const say = (t) => console.log(t), quit = (t) => { console.error(`\n${t}`); process.exit(1); };
const cli = (args, quiet) => spawnSync(`npx --yes supabase@3.8.0 ${args}`, { cwd: HERE, shell: true, encoding: 'utf8', stdio: quiet ? 'pipe' : ['ignore', 'inherit', 'inherit'] });

if (process.argv[2] === 'stop') { cli(`stop --network-id ${NET}`); process.exit(0); }
try { execFileSync('docker', ['info'], { stdio: 'ignore' }); } catch { quit('도커가 꺼져 있습니다. Docker Desktop을 켠 뒤 다시 해 주세요.'); }
const status = () => { const r = cli('status -o json', true); try { return JSON.parse(r.stdout.slice(r.stdout.indexOf('{'))); } catch { return null; } };
let at = status();
if (!at?.API_URL) {
  say('연습용 서버를 켭니다. 처음에는 내려받느라 몇 분 걸립니다.');
  // Supabase가 권하는, 이 컴퓨터에서만 열리는 망. Docker Desktop(Windows)에서는 듣지 않아 아래에서 한 번 더 살핀다
  if (spawnSync('docker', ['network', 'inspect', NET], { stdio: 'ignore' }).status) execFileSync('docker', ['network', 'create', '-o', 'com.docker.network.bridge.host_binding_ipv4=127.0.0.1', NET], { stdio: 'ignore' });
  if (cli(`start --network-id ${NET} -x imgproxy,edge-runtime,logflare,vector,supavisor,mailpit`).status) quit('연습용 서버를 켜지 못했습니다. 위의 글을 확인해 주세요.');
  at = status();
}
const url = at?.API_URL, key = at?.PUBLISHABLE_KEY || at?.ANON_KEY, admin = at?.SECRET_KEY || at?.SERVICE_ROLE_KEY;
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url || '') || !key || !admin) quit('연습용 서버의 주소를 읽지 못했습니다.');

/* 같은 공유기의 다른 기기에서도 들어올 수 있으면 알린다. 연습용 서버는 비밀번호가 기본값이라 실제 콘티를 넣으면 안 된다 */
const lan = Object.values(networkInterfaces()).flat().filter((x) => x.family === 'IPv4' && !x.internal).map((x) => x.address);
const wide = (await Promise.all(lan.map((ip) => fetch(`http://${ip}:${new URL(url).port}/auth/v1/health`, { signal: AbortSignal.timeout(2000) }).then(() => true, () => false)))).some(Boolean);

/* 연습용 계정. 비밀번호는 처음 켤 때 만들어 이 컴퓨터의 accounts.local.json에만 적는다(저장소에 올리지 않음) */
const book = existsSync(BOOK) ? JSON.parse(readFileSync(BOOK, 'utf8')) : Object.fromEntries(TEAM.map(([id]) => [id, { email: `${id}@worship-note.test`, password: randomBytes(9).toString('base64url') }]));
if (!existsSync(BOOK)) writeFileSync(BOOK, `${JSON.stringify(book, null, 2)}\n`);
const auth = (path, body, k) => fetch(`${url}/auth/v1/${path}`, { method: 'POST', headers: { apikey: k, 'Content-Type': 'application/json', ...(k === admin ? { Authorization: `Bearer ${k}` } : {}) }, body: JSON.stringify(body) });
const login = (id) => auth('token?grant_type=password', book[id], key);
async function enter(id) { // 본 앱이 이 브라우저에 두는 로그인 모양 그대로(index.html의 Cloud.keep)
  const a = await login(id); if (!a.ok) throw new Error(`로그인 ${a.status}`); const d = await a.json();
  const t = await fetch(`${url}/rest/v1/teams?select=id&personal=eq.true&created_by=eq.${d.user.id}&limit=1`, { headers: { apikey: key, Authorization: `Bearer ${d.access_token}` } }), team = t.ok && (await t.json())[0]?.id; if (!team) throw new Error(`내 공간을 찾지 못함 ${t.status}`);
  return { uid: d.user.id, email: d.user.email, access: d.access_token, refresh: d.refresh_token, exp: Date.now() + d.expires_in * 1000, team };
}
for (const [id, name] of TEAM) {
  if ((await login(id)).ok) continue;
  const r = await auth('admin/users', { ...book[id], email_confirm: true, user_metadata: { name } }, admin); if (!r.ok) quit(`${name} 계정을 만들지 못했습니다: ${r.status} ${await r.text()}`);
}

const badge = `<div id="local-bar" role="region" aria-label="연습용 서버"><style>#local-bar{position:fixed;left:12px;bottom:12px;z-index:2147483000;font:500 13px/1.4 Pretendard,sans-serif;color:#15161F}#local-bar summary{list-style:none;cursor:pointer;padding:8px 12px;border-radius:10px;background:#FFE08A;box-shadow:0 2px 8px rgba(20,21,31,.16)}#local-bar summary::-webkit-details-marker{display:none}#local-bar div{display:grid;gap:2px;margin-bottom:6px;padding:8px;border-radius:12px;background:#fff;box-shadow:0 4px 20px rgba(20,21,31,.2)}#local-bar details{display:flex;flex-direction:column-reverse}#local-bar button{display:flex;justify-content:space-between;gap:24px;padding:10px 12px;border:0;border-radius:8px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}#local-bar button:hover{background:#F4F4F6}#local-bar small{color:#565869;font-size:12px}@media print{#local-bar{display:none}}</style>
<details><summary>연습용 서버</summary><div>${TEAM.map(([id, n, r]) => `<button data-who="${id}">${n}<small>${r}</small></button>`).join('')}</div></details></div>
<script>document.querySelector('#local-bar').addEventListener('click',async(e)=>{const b=e.target.closest('[data-who]');if(!b)return;const r=await fetch('/local/login/'+b.dataset.who,{method:'POST'});if(!r.ok){alert('연습용 서버가 꺼져 있습니다.');return}localStorage.setItem('conti-cloud',await r.text());location.reload()});try{const me=JSON.parse(localStorage.getItem('conti-cloud'));if(me)document.querySelector('#local-bar summary').textContent='연습용 서버: '+(${JSON.stringify(Object.fromEntries(TEAM.map(([id, n]) => [book[id].email, n])))}[me.email]||me.email)}catch{}</script>`;
async function page() {
  let h = await readFile(join(ROOT, 'index.html'), 'utf8'), n = 0;
  h = h.replace(/const CLOUD = \{ url: '[^']*', key: '[^']*' \};/g, () => { n += 1; return `const CLOUD = { url: '${url}', key: '${key}' };`; });
  if (n !== 1 || h.includes(LIVE)) throw new Error('실제 서버 주소가 남아 있어 열지 않습니다');
  const end = h.lastIndexOf('</body>'); return end < 0 ? h + badge : h.slice(0, end) + badge + h.slice(end);
}
const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.zip': 'application/zip', '.wasm': 'application/wasm', '.css': 'text/css; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };
const CLOSED = /^(\.|lab\/local|supabase|worker\.js|wrangler\.jsonc|HANDOFF\.md)/; // 본 사이트도 내보내지 않는 것
createServer(async (q, r) => {
  const out = (code, body, type = 'text/plain; charset=utf-8') => r.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(body);
  try {
    if (![`127.0.0.1:${PORT}`, `localhost:${PORT}`].includes(q.headers.host)) return out(403, '이 컴퓨터에서만 열립니다');
    const path = decodeURIComponent(new URL(q.url, 'http://x').pathname).slice(1), who = path.match(/^local\/login\/(\w+)$/)?.[1];
    if (who) { if (q.method !== 'POST' || !book[who]) return out(404, ''); return out(200, JSON.stringify(await enter(who)), TYPE['.json']); }
    if (path === 'api/cover') return out(403, '{"why":"off"}', TYPE['.json']); // AI 표지는 Cloudflare에서만 그린다
    if (path === '' || path === 'index.html') return out(200, await page(), TYPE['.html']);
    let f = resolve(ROOT, path); if (!f.startsWith(ROOT + sep) || CLOSED.test(path)) return out(404, '없음'); if (!extname(f)) f += existsSync(`${f}.html`) ? '.html' : `${sep}index.html`;
    return out(200, await readFile(f), TYPE[extname(f)] || 'application/octet-stream');
  } catch (e) { if (e.code === 'ENOENT') return out(404, '없음'); console.error(e); return out(500, e.message); }
}).listen(PORT, '127.0.0.1', () => { show(); say(`\n열렸습니다: http://127.0.0.1:${PORT}\n자료 들여다보기: ${at.STUDIO_URL || 'http://127.0.0.1:54323'}\n${wide ? '주의: 같은 공유기의 다른 기기에서도 연습용 서버에 들어올 수 있습니다. 실제 콘티는 넣지 마세요. Docker Desktop의 Settings > Resources > Network에서 이 컴퓨터에서만 열리게 바꾸면 됩니다.\n' : ''}이 창을 닫으면 화면이 닫힙니다.`); }).on('error', (e) => { if (e.code === 'EADDRINUSE') show(); quit(e.code === 'EADDRINUSE' ? `이미 열려 있습니다: http://127.0.0.1:${PORT}` : e.message); });
