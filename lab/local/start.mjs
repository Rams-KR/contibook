/* 워십 노트 연습용: 본 사이트 파일을 그대로 열되, 서버 주소 한 줄만 이 컴퓨터의 연습용 서버로 바꿔 끼운다.
   본 사이트 파일은 고치지 않는다. 실제 서버 주소가 화면에 하나라도 남으면 열지 않는다.
     node lab/local/start.mjs        켜기 (http://127.0.0.1:8790)
     node lab/local/start.mjs open   켜고 브라우저로 열기 (연습용 켜기.cmd)
     node lab/local/start.mjs stop   끄기 (넣어 둔 콘티와 계정은 남는다)
     node lab/local/start.mjs push   알림 보내는 함수(supabase/functions/push)만 다시 켜기. 함수를 고쳤을 때 쓴다
   도커는 쓸 때만 돈다: 켤 때 Docker Desktop도 켜고, 창을 닫거나 끄면 연습용 서버와 Docker Desktop을 함께 끈다. 다른 도커 프로그램이 돌고 있으면 Docker Desktop은 그대로 둔다. */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { networkInterfaces, tmpdir } from 'node:os';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = resolve(HERE, '../..'), PORT = 8790, NET = 'worship-note-local', BOOK = join(HERE, 'accounts.local.json');
const LIVE = 'ztbcfguuesuufkxfnelm', OPEN = process.argv[2] === 'open', TEAM = [['leader', '한지우', '찬양 인도자'], ['master', '김서연', '밴드 마스터'], ['session', '박준호', '세션'], ['guest', '최민지', '역할 없음'], ['boss', '하람', '마스터 관리자']];
const show = () => OPEN && spawnSync('cmd', ['/c', 'start', '', `http://127.0.0.1:${PORT}`], { stdio: 'ignore' });
const say = (t) => console.log(t), quit = (t, keep) => { console.error(`\n${t}`); if (woke && !keep) off(); process.exit(1); }; let woke = false; // woke: 이번에 도커를 켰다
const cli = (args, quiet) => spawnSync(`npx --yes supabase@3.8.0 ${args}`, { cwd: HERE, shell: true, windowsHide: true, encoding: 'utf8', stdio: quiet ? 'pipe' : ['ignore', 'inherit', 'inherit'] });

const docker = (...args) => spawnSync('docker', args, { windowsHide: true, encoding: 'utf8' }), ready = () => docker('info').status === 0, wait = (ms) => new Promise((r) => setTimeout(r, ms)), alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const names = () => (docker('ps', '--format', '{{.Names}}').stdout || '').split(/\s+/).filter(Boolean), ours = (n) => n.startsWith('supabase_') && n.endsWith('_worship-note'), MARK = join(tmpdir(), 'worship-note-off');
function off() { // 연습용 서버를 끄고, 다른 것이 돌고 있지 않으면 Docker Desktop도 끈다
  if (!ready()) return '도커는 이미 꺼져 있습니다.'; writeFileSync(MARK, `${process.pid}`);
  try { cli(`stop --network-id ${NET}`, true); const left = names(); if (left.some(ours)) docker('stop', ...left.filter(ours)); const other = left.filter((n) => !ours(n)); if (other.length) return `연습용 서버를 껐습니다. 다른 프로그램이 도커를 쓰고 있어 Docker Desktop은 켜 두었습니다: ${other.join(', ')}`; return docker('desktop', 'stop').status === 0 ? '연습용 서버와 도커를 껐습니다.' : '연습용 서버는 껐지만 Docker Desktop을 끄지 못했습니다. 작업 표시줄의 고래 아이콘에서 꺼 주세요.'; } finally { rmSync(MARK, { force: true }); }
}
if (process.argv[2] === 'after') { while (alive(+process.argv[3])) await wait(1000); off(); process.exit(0); } // 창이 닫히기를 기다렸다가 뒤에서 끈다
if (process.argv[2] === 'stop') {
  say('연습용 서버와 도커를 끕니다. 잠시 걸립니다.'); const shut = await fetch(`http://127.0.0.1:${PORT}/local/off`, { method: 'POST', headers: { 'x-local': '1' } }).then((r) => r.ok, () => false); // 열린 창이 있으면 그 창이 꺼지면서 끈다
  if (!shut) { say(off()); process.exit(0); } for (let i = 0; i < 90 && ready(); i += 1) await wait(1000); say(ready() ? '연습용 서버를 껐습니다. 도커는 아직 켜져 있습니다.' : '연습용 서버와 도커를 껐습니다.'); process.exit(0);
}
for (let i = 0; i < 120 && existsSync(MARK) && alive(+readFileSync(MARK, 'utf8')); i += 1) { if (!i) say('앞서 켠 것을 끄는 중입니다. 끝나면 다시 켭니다.'); await wait(1000); }
if (!ready()) { say('도커를 켭니다. 1분쯤 걸립니다.'); woke = true; docker('desktop', 'start'); for (let i = 0; i < 90 && !ready(); i += 1) await wait(2000); if (!ready()) quit('도커를 켜지 못했습니다. Docker Desktop을 직접 켠 뒤 다시 해 주세요.', true); }
const status = () => { const r = cli('status -o json', true); try { return JSON.parse(r.stdout.slice(r.stdout.indexOf('{'))); } catch { return null; } };
let at = status();
if (!at?.API_URL) {
  say('연습용 서버를 켭니다. 처음에는 내려받느라 몇 분 걸립니다.');
  // Supabase가 권하는, 이 컴퓨터에서만 열리는 망. Docker Desktop(Windows)에서는 듣지 않아 아래에서 한 번 더 살핀다
  if (spawnSync('docker', ['network', 'inspect', NET], { stdio: 'ignore' }).status) execFileSync('docker', ['network', 'create', '-o', 'com.docker.network.bridge.host_binding_ipv4=127.0.0.1', NET], { stdio: 'ignore' });
  if (cli(`start --network-id ${NET} -x imgproxy,edge-runtime,logflare,vector,supavisor,mailpit`).status) quit('연습용 서버를 켜지 못했습니다. 위의 글을 확인해 주세요.');
  at = status();
}
const mine = names().filter(ours); if (mine.length) docker('update', '--restart', 'no', ...mine); // 다음에 도커를 켰을 때 저절로 따라 켜지지 않게
const url = at?.API_URL, key = at?.PUBLISHABLE_KEY || at?.ANON_KEY, admin = at?.SECRET_KEY || at?.SERVICE_ROLE_KEY;
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url || '') || !key || !admin) quit('연습용 서버의 주소를 읽지 못했습니다.');

/* 같은 공유기의 다른 기기에서도 들어올 수 있으면 알린다. 연습용 서버는 비밀번호가 기본값이라 실제 콘티를 넣으면 안 된다 */
const lan = Object.values(networkInterfaces()).flat().filter((x) => x.family === 'IPv4' && !x.internal).map((x) => x.address);
const wide = (await Promise.all(lan.map((ip) => fetch(`http://${ip}:${new URL(url).port}/auth/v1/health`, { signal: AbortSignal.timeout(2000) }).then(() => true, () => false)))).some(Boolean);

/* 연습용 계정. 비밀번호는 처음 켤 때 만들어 이 컴퓨터의 accounts.local.json에만 적는다(저장소에 올리지 않음) */
const made = existsSync(BOOK) ? JSON.parse(readFileSync(BOOK, 'utf8')) : Object.fromEntries(TEAM.map(([id]) => [id, { email: `${id}@worship-note.test`, password: randomBytes(9).toString('base64url') }]));
const book = { ...Object.fromEntries(TEAM.map(([id]) => [id, { email: `${id}@worship-note.test`, password: randomBytes(9).toString('base64url') }])), ...made };
if (!existsSync(BOOK) || TEAM.some(([id]) => !made[id])) writeFileSync(BOOK, `${JSON.stringify(book, null, 2)}\n`);
/* 휴대폰 알림을 보내는 함수. 본 서버와 같은 실행기로 이 컴퓨터에서 돌린다. 알림 키도 연습용을 따로 만들어 accounts.local.json에만 둔다 */
if (!book.push) { const k = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' }); book.push = { public: Buffer.concat([Buffer.from([4]), Buffer.from(k.x, 'base64url'), Buffer.from(k.y, 'base64url')]).toString('base64url'), private: k.d }; writeFileSync(BOOK, `${JSON.stringify({ ...book, new: undefined }, null, 2)}\n`); }
const SENDER = 'supabase_edge_runtime_worship-note', again = process.argv[2] === 'push';
if (again || !names().includes(SENDER)) {
  docker('rm', '-f', SENDER); const env = { SUPABASE_URL: 'http://supabase_kong_worship-note:8000', SUPABASE_ANON_KEY: at.ANON_KEY || key, SUPABASE_SERVICE_ROLE_KEY: at.SERVICE_ROLE_KEY || admin, PUSH_PUBLIC: book.push.public, PUSH_PRIVATE: book.push.private };
  const r = docker('run', '-d', '--rm', '--name', SENDER, '--label', 'com.supabase.cli.project=worship-note', '--network', NET, '-v', `${join(ROOT, 'supabase', 'functions')}:/home/deno/functions:ro`, ...Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]), 'public.ecr.aws/supabase/edge-runtime:v1.79.5', 'start', '--main-service', '/home/deno/functions/push', '-p', '8081');
  if (r.status) say(`알림 보내는 함수를 켜지 못했습니다. 나머지는 그대로 됩니다.\n${r.stderr}`);
}
if (again) { say('알림 보내는 함수를 다시 켰습니다.'); process.exit(0); }
const auth = (path, body, k) => fetch(`${url}/auth/v1/${path}`, { method: 'POST', headers: { apikey: k, 'Content-Type': 'application/json', ...(k === admin ? { Authorization: `Bearer ${k}` } : {}) }, body: JSON.stringify(body) });
const login = (id) => auth('token?grant_type=password', book[id], key);
async function enter(id) { // 본 앱이 이 브라우저에 두는 로그인 모양 그대로(index.html의 Cloud.keep)
  const a = await login(id); if (!a.ok) throw new Error(`로그인 ${a.status}`); const d = await a.json();
  const t = await fetch(`${url}/rest/v1/teams?select=id&personal=eq.true&created_by=eq.${d.user.id}&limit=1`, { headers: { apikey: key, Authorization: `Bearer ${d.access_token}` } }), team = t.ok && (await t.json())[0]?.id; if (!team) throw new Error(`내 공간을 찾지 못함 ${t.status}`);
  return { uid: d.user.id, email: d.user.email, access: d.access_token, refresh: d.refresh_token, exp: Date.now() + d.expires_in * 1000, team };
}
const enroll = (id, name) => auth('admin/users', { ...book[id], email_confirm: true, user_metadata: { name } }, admin);
const sure = async (id, name) => { const k = (await (await login(id)).json()).access_token, h = { apikey: key, Authorization: `Bearer ${k}`, 'Content-Type': 'application/json' }, [me] = await (await fetch(`${url}/rest/v1/profiles?select=agreed_at`, { headers: h })).json(); if (me && !me.agreed_at) await fetch(`${url}/rest/v1/rpc/sign_up`, { method: 'POST', headers: h, body: JSON.stringify({ n: name, v: '2027-01-02' }) }); }; // 팀에 있는 세 사람은 이미 동의한 것으로 둔다. 최민지는 전에 가입했지만 아직 동의하지 않은 사람이다
async function fresh() { // 구글로 처음 들어온 사람. 누를 때마다 지우고 새로 만든다
  book.new = { email: 'new@worship-note.test', password: randomBytes(9).toString('base64url') }; const h = { apikey: admin, Authorization: `Bearer ${admin}` }, l = await (await fetch(`${url}/auth/v1/admin/users?per_page=1000`, { headers: h })).json(), old = l.users?.find((u) => u.email === book.new.email);
  if (old) { await fetch(`${url}/rest/v1/teams?created_by=eq.${old.id}&personal=eq.true`, { method: 'DELETE', headers: h }); await fetch(`${url}/auth/v1/admin/users/${old.id}`, { method: 'DELETE', headers: h }); } const r = await enroll('new', '구글 별명'); if (!r.ok) throw new Error(`새 사람 ${r.status}`);
}
for (const [id, name] of TEAM) {
  if ((await login(id)).ok) { if (id !== 'guest') await sure(id, name); continue; }
  const r = await enroll(id, name); if (!r.ok) quit(`${name} 계정을 만들지 못했습니다: ${r.status} ${await r.text()}`); if (id !== 'guest') await sure(id, name);
}

docker('exec', 'supabase_db_worship-note', 'psql', '-U', 'postgres', '-c', `insert into private.masters select id from auth.users where email = '${book.boss.email}' on conflict do nothing`); // 마스터 관리자는 앱이 아니라 데이터베이스에서만 정한다

const badge = `<div id="local-bar" role="region" aria-label="연습용 서버"><style>#local-bar{position:fixed;left:12px;bottom:12px;z-index:2147483000;font:500 13px/1.4 Pretendard,sans-serif;color:#15161F}#local-bar summary{list-style:none;cursor:pointer;padding:8px 12px;border-radius:10px;background:#FFE08A;box-shadow:0 2px 8px rgba(20,21,31,.16)}#local-bar summary::-webkit-details-marker{display:none}#local-bar div{display:grid;gap:2px;margin-bottom:6px;padding:8px;border-radius:12px;background:#fff;box-shadow:0 4px 20px rgba(20,21,31,.2)}#local-bar details{display:flex;flex-direction:column-reverse}#local-bar button{display:flex;justify-content:space-between;gap:24px;padding:10px 12px;border:0;border-radius:8px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}#local-bar button:hover{background:#F4F4F6}#local-bar small{color:#565869;font-size:12px}@media print{#local-bar{display:none}}</style>
<details><summary>연습용 서버</summary><div>${TEAM.map(([id, n, r]) => `<button data-who="${id}">${n}<small>${r}</small></button>`).join('')}<button data-who="new">새로 가입하기<small>처음부터</small></button></div></details></div>
<script>document.querySelector('#local-bar').addEventListener('click',async(e)=>{const b=e.target.closest('[data-who]');if(!b)return;const r=await fetch('/local/login/'+b.dataset.who,{method:'POST'});if(!r.ok){alert('연습용 서버가 꺼져 있습니다.');return}if(b.dataset.who==='new')['conti-door','conti-team','conti-space','conti-alone'].forEach((k)=>localStorage.removeItem(k));localStorage.setItem('conti-cloud',await r.text());location.reload()});try{const me=JSON.parse(localStorage.getItem('conti-cloud'));if(me)document.querySelector('#local-bar summary').textContent='연습용 서버: '+(${JSON.stringify({ ...Object.fromEntries(TEAM.map(([id, n]) => [book[id].email, n])), 'new@worship-note.test': '새로 가입한 사람' })}[me.email]||me.email)}catch{}</script>`;
async function page(file = 'index.html') { // 서버 주소가 적힌 두 화면: index.html, admin.html
  let h = await readFile(join(ROOT, file), 'utf8'), n = 0;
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
    if (q.url === '/local/off' && q.method === 'POST' && q.headers['x-local']) { out(200, '끔'); say('\n연습용 서버와 도커를 끕니다.'); setTimeout(() => process.exit(0), 300); return; }
    const path = decodeURIComponent(new URL(q.url, 'http://x').pathname).slice(1), who = path.match(/^local\/login\/(\w+)$/)?.[1];
    if (who) { if (q.method !== 'POST' || !(book[who] || who === 'new')) return out(404, ''); if (who === 'new') await fresh(); return out(200, JSON.stringify(await enter(who)), TYPE['.json']); }
    if (path === 'api/cover') return out(403, '{"why":"off"}', TYPE['.json']); // AI 표지는 Cloudflare에서만 그린다
    if (path === '' || path === 'index.html') return out(200, await page(), TYPE['.html']); if (path === 'admin' || path === 'admin.html') return out(200, await page('admin.html'), TYPE['.html']);
    let f = resolve(ROOT, path); if (!f.startsWith(ROOT + sep) || CLOSED.test(path)) return out(404, '없음'); if (!extname(f)) f += existsSync(`${f}.html`) ? '.html' : `${sep}index.html`;
    return out(200, await readFile(f), TYPE[extname(f)] || 'application/octet-stream');
  } catch (e) { if (e.code === 'ENOENT') return out(404, '없음'); console.error(e); return out(500, e.message); }
}).listen(PORT, '127.0.0.1', () => { spawn(process.execPath, [fileURLToPath(import.meta.url), 'after', `${process.pid}`], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); show(); say(`\n열렸습니다: http://127.0.0.1:${PORT}\n자료 들여다보기: ${at.STUDIO_URL || 'http://127.0.0.1:54323'}\n${wide ? '주의: 같은 공유기의 다른 기기에서도 연습용 서버에 들어올 수 있습니다. 실제 콘티는 넣지 마세요. Docker Desktop의 Settings > Resources > Network에서 이 컴퓨터에서만 열리게 바꾸면 됩니다.\n' : ''}이 창을 닫으면 연습용 서버와 도커가 함께 꺼집니다.`); }).on('error', (e) => { if (e.code === 'EADDRINUSE') show(); quit(e.code === 'EADDRINUSE' ? `이미 열려 있습니다: http://127.0.0.1:${PORT}` : e.message, e.code === 'EADDRINUSE'); });
