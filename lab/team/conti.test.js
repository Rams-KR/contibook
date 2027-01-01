const {chromium}=require('playwright');(async()=>{const br=await chromium.launch();const D=__dirname+'/';const ck=(n,v)=>console.log(v?'OK ':'XX ',n);
const p=await br.newPage({viewport:{width:1280,height:900}});p.setDefaultTimeout(4000);p.on('pageerror',e=>console.log('ERR',e.message));await p.goto('file://'+D+'index.html',{waitUntil:'commit'});await p.waitForSelector('.week');
const txt=()=>p.innerText('main'),d=()=>p.innerText('dialog'),b=(a,q='')=>p.click(`[data-a=${a}]${q}`),who=(w)=>p.selectOption('#who',w);
ck('인도자: 확인 현황',/앞의 콘티만 봄/.test(await txt())&&/3명 가운데 1명/.test(await txt()));ck('바뀐 것 없으면 공개 못 누름',await p.isDisabled('[data-a=pub]'));
await who('jun');ck('첫 판만 본 사람: 바뀐 곡',/2곡이 바뀌/.test(await txt())&&/키 G → A/.test(await txt())&&/새 곡/.test(await txt()));
await b('song','[data-i="1"]');ck('A키 코드',/C#|E/.test(await d())&&/F#m/.test(await d()));await p.keyboard.press('ArrowRight');ck('화살표로 다음 곡',/복의 근원/.test(await d()));await b('close');
await b('seen');ck('확인함',await p.isDisabled('[data-a=seen]'));await who('seo');await b('song','[data-i="0"]');const o=await d();ck('밴드마스터는 진행 먼저',o.indexOf('간주')<o.indexOf('Bm'));await b('close');
await who('min');ck('처음 보는 사람: 바뀜 표시 없음',/4곡입니다/.test(await txt())&&!/→/.test(await txt()));
await who('me');await b('key','[data-i="0"][data-n="1"]');await b('move','[data-i="2"][data-n="-1"]');await b('drop','[data-i="3"]');ck('고쳤지만 공개 전',/아직 공개 안 함/.test(await txt()));
await who('seo');ck('팀원에겐 아직 옛 콘티',/내 주를/.test(await txt())&&/확인했습니다/.test(await txt()));await who('me');await b('pub');console.log(await p.innerText('.talk'));await b('close');
await who('seo');ck('공개 뒤 바뀜',/키 D → Eb/.test(await txt())&&/빠진 곡/.test(await txt())&&/순서/.test(await txt()));
await who('me');await b('hide');await who('jun');ck('거두면 준비 중',/준비하고 있어요/.test(await txt()));
await who('new');await b('solo');await p.click('dialog .main');ck('혼자: 공개 단추 없음',/나만 봅니다/.test(await txt())&&!(await p.isVisible('[data-a=pub]')));await b('add','[data-k=holy]');ck('곡 넣기',/거룩/.test(await txt()));
const m=await br.newPage({viewport:{width:360,height:780}});await m.goto('file://'+D+'index.html',{waitUntil:'commit'});await m.waitForSelector('.week');const w=()=>m.evaluate(()=>document.documentElement.scrollWidth);ck('휴대폰 폭',await w()<=360);await m.selectOption('#who','jun');await m.click('[data-a=song][data-i="1"]');await br.close()})().catch(e=>{console.log('FAIL',e.message);process.exit(1)})
