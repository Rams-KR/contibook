// 팀 규칙 확인: 연습용 서버에서 계정 넷으로 직접 불러 본다. 끝나면 만든 팀을 지운다
import { spawnSync } from 'node:child_process';
const B='http://127.0.0.1:8790', html=await (await fetch(B)).text(), [,url,key]=html.match(/const CLOUD = \{ url: '([^']*)', key: '([^']*)'/);
const who=async(w)=>(await fetch(`${B}/local/login/${w}`,{method:'POST'})).json();
const req=async(u,p,method='GET',body)=>{const r=await fetch(`${url}/${p}`,{method,headers:{apikey:key,...(u?{Authorization:`Bearer ${u.access}`}:{}),...(body?{'Content-Type':'application/json',Prefer:'return=representation'}:{})},body:body&&JSON.stringify(body)});const t=await r.text();let j=null;try{j=JSON.parse(t)}catch{}return {s:r.status,j}};
const rpc=(u,f,b={})=>req(u,`rest/v1/rpc/${f}`,'POST',b);
let bad=0,n=0;const ok=(t,c,x)=>{n++;if(!c){bad++;console.log('실패:',t,JSON.stringify(x))}};
const [L,M,J,G,H]=await Promise.all(['leader','master','session','new','boss'].map(who));
const all=async(u)=>(await rpc(u,'team_all')).j;
// 새 팀: 마스터 관리자(H)가 승인하기 전에는 팀이 없다
let r=await rpc(L,'team_make',{title:'권한 확인 팀',my_roles:['leader']});ok('새 팀은 신청만 됨',r.s===200&&r.j?.in===false,r);const A=r.j.id,had=(await all(L)).teams.length;
ok('신청한 사람에게 기다림으로 보임',(await all(L)).news.some(x=>x.id===A&&x.name==='권한 확인 팀')&&!(await all(L)).teams.some(x=>x.name==='권한 확인 팀'));ok('남에게는 신청이 안 보임',!(await all(M)).news.some(x=>x.id===A));
ok('승인 전 신청 번호로 콘티 못 만듦',(await req(L,'rest/v1/contis','POST',{team_id:A,id:'permtest0',title:'x',body:{}})).s>=400);ok('팀 표에 바로 못 만듦',(await req(L,'rest/v1/teams','POST',{name:'몰래 팀',created_by:L.uid})).s>=400&&(await req(L,'rest/v1/team_members','POST',{team_id:A,user_id:L.uid,roles:['leader'],is_admin:true})).s>=400);
ok('신청 표는 못 읽음',(await req(L,'rest/v1/team_asks')).s>=400);ok('안쪽 함수 못 부름',(await rpc(L,'team_open',{u:L.uid,title:'x',my_roles:[]})).s>=400);
ok('스스로 승인 막힘',(await rpc(L,'master_answer',{a:A,ok:true})).s===403&&(await rpc(M,'master_answer',{a:A,ok:true})).s===403&&[401,403,404].includes((await rpc(null,'master_answer',{a:A,ok:true})).s));
await rpc(M,'team_unask',{a:A});ok('남의 신청은 못 거둠',(await all(L)).news.some(x=>x.id===A));ok('관리자에게 새 팀 신청이 보임',(await rpc(H,'master_all')).j.news.some(x=>x.id===A&&x.by==='한지우'));
r=(await rpc(L,'team_make',{title:'거절할 팀',my_roles:['leader']})).j.id;ok('관리자가 새 팀 거절',(await rpc(H,'master_answer',{a:r,ok:false})).j===null&&!(await all(L)).news.some(x=>x.id===r)&&(await all(L)).teams.length===had);
r=(await rpc(L,'team_make',{title:'거둘 팀',my_roles:[]})).j.id;await rpc(L,'team_unask',{a:r});ok('스스로 거둠',!(await all(L)).news.some(x=>x.id===r));
const extra=[];for(let i=(await all(L)).news.length;i<3;i++)extra.push((await rpc(L,'team_make',{title:'많이 '+i,my_roles:[]})).j.id);ok('신청은 셋까지',(await rpc(L,'team_make',{title:'넷째',my_roles:[]})).j?.message==='too_many_asks');for(const a of extra)await rpc(L,'team_unask',{a});
r=await Promise.all([rpc(H,'master_answer',{a:A,ok:true}),rpc(H,'master_answer',{a:A,ok:true})]);ok('두 번 승인해도 팀은 하나',r.filter(x=>x.s===200).length===1&&(await all(L)).teams.length===had+1,r);const T=r.find(x=>x.s===200).j;
r=await rpc(H,'team_make',{title:'관리자 팀',my_roles:['leader']});ok('관리자가 만들면 바로 열림',r.j?.in===true&&(await all(H)).teams.some(x=>x.id===r.j.id&&x.lead),r);await rpc(H,'team_leave',{t:r.j.id});
const mine=async(u)=>(await all(u)).teams.find(t=>t.id===T);
let t=await mine(L);
// 가입: 새로 온 사람(G)은 이름과 동의 없이는 팀에 다가갈 수 없다
r=await all(G);ok('새 사람에게 가입 화면',r.ask===true&&r.agreed===false,r);ok('전에 가입한 사람은 그대로',(await all(L)).ask===false);
ok('동의 없이 신청 막힘',(await rpc(G,'team_join',{c:t.code})).j?.message==='agree');ok('동의 없이 팀 만들기 막힘',(await rpc(G,'team_make',{title:'x',my_roles:[]})).j?.message==='agree');
const me=`rest/v1/profiles?id=eq.${G.uid}`;ok('동의한 때를 직접 못 씀',(await req(G,me,'PATCH',{agreed_at:new Date().toISOString()})).s>=400&&(await req(G,me,'PATCH',{early:true})).s>=400);
ok('이름 없이 가입 막힘',(await rpc(G,'sign_up',{n:' ',v:'2027-01-02'})).j?.message==='no_real_name');ok('로그인 안 하면 가입 막힘',[401,403,404].includes((await rpc(null,'sign_up',{n:'이새봄',v:'2027-01-02'})).s));
ok('가입',(await rpc(G,'sign_up',{n:'이새봄',v:'2027-01-02'})).s<300);r=(await req(G,`${me}&select=name,agreed_at,agreed_ver`)).j[0];ok('이름과 동의한 때가 남음',r.name==='이새봄'&&!!r.agreed_at&&r.agreed_ver==='2027-01-02'&&(await all(G)).ask===false,r);ok('남의 이름과 동의는 못 봄',(await req(J,me)).j.length===0);
ok('코드 여섯 자리',/^[A-HJKMNP-Z2-9]{6}$/.test(t.code),t);ok('만든 사람이 팀장',t.lead&&t.roles[0]==='leader'&&t.men[0].name==='한지우',t);
ok('남은 팀이 안 보임',!(await mine(J)));ok('로그인 안 하면 막힘',[401,403,404].includes((await rpc(null,'team_all')).s));
ok('틀린 코드',(await rpc(J,'team_find',{c:'ZZZZZZ'})).j===null);r=await rpc(J,'team_find',{c:t.code.toLowerCase()});ok('코드로 찾기',r.j?.name==='권한 확인 팀'&&r.j.leads[0]==='한지우'&&!r.j.in,r);
r=await rpc(J,'team_join',{c:t.code});ok('기다림',r.j?.in===false,r);ok('기다리는 동안 못 봄',!(await mine(J))&&(await all(J)).waits.length>=1);
ok('기다리는 사람이 스스로 들이기 막힘',(await rpc(J,'team_answer',{t:T,u:J.uid,ok:true})).s===403);
t=await mine(L);ok('팀장에게 보임',t.asks[0]?.name==='박준호',t);ok('들이기',(await rpc(L,'team_answer',{t:T,u:J.uid,ok:true})).s<300);
// 마스터 관리자(H): 어느 팀의 신청에나 답하고 들어갈 수 있다. 다른 사람은 팀장이라도 못 한다
ok('관리자 표시',(await all(H)).boss===true&&(await all(L)).boss===false);ok('팀장도 관리자 화면 막힘',(await rpc(L,'master_all')).s===403&&(await rpc(L,'master_enter',{t:T})).s===403&&[401,403,404].includes((await rpc(null,'master_all')).s));
await rpc(G,'team_join',{c:t.code});r=(await rpc(H,'master_all')).j;ok('관리자에게 신청이 보임',r.asks.some(a=>a.t===T&&a.name==='이새봄')&&r.teams.some(x=>x.id===T&&!x.in),r);ok('내 공간은 안 보임',!r.teams.some(x=>x.id===L.team||x.id===J.team));
ok('관리자가 거절',(await rpc(H,'team_answer',{t:T,u:G.uid,ok:false})).s<300&&!(await mine(G))&&(await all(G)).waits.length===0);await rpc(G,'team_join',{c:t.code});ok('관리자가 승인',(await rpc(H,'team_answer',{t:T,u:G.uid,ok:true})).s<300&&!!(await mine(G)));await rpc(L,'team_kick',{t:T,u:G.uid});
ok('신청하지 않은 사람은 관리자도 못 넣음',(await rpc(H,'team_answer',{t:T,u:M.uid,ok:true})).s<300&&!(await mine(M)));ok('들어가기 전에는 관리자도 못 봄',!(await mine(H)));ok('관리자가 들어감',(await rpc(H,'master_enter',{t:T})).s<300&&(await mine(H)).roles[0]==='master');ok('팀원에게 관리자로 보임',(await all(J)).bosses.includes(H.uid));ok('내 공간에는 못 들어감',(await rpc(H,'master_enter',{t:L.team})).s>=400);ok('관리자가 나감',(await rpc(H,'team_leave',{t:T})).s<300&&!(await mine(H)));
await rpc(L,'team_set',{t:T,g:false});r=await rpc(M,'team_join',{c:t.code});ok('확인 끄면 바로 들어옴',r.j?.in===true,r);await rpc(G,'team_join',{c:t.code});
ok('역할 없이 들어옴',(await mine(J)).roles.length===0);ok('세션이 역할 바꾸기 막힘',(await rpc(J,'team_role',{t:T,u:J.uid,r:['leader']})).s===403);
ok('없는 역할 막힘',(await rpc(L,'team_role',{t:T,u:J.uid,r:['boss']})).s>=400);await rpc(L,'team_role',{t:T,u:J.uid,r:['session']});await rpc(L,'team_role',{t:T,u:M.uid,r:['master']});
// 밴드 마스터는 두 명까지. 들어와 있는 마스터 관리자(H)는 세지 않는다
ok('밴드 마스터 둘째',(await rpc(L,'team_role',{t:T,u:G.uid,r:['master']})).s<300);r=await rpc(L,'team_role',{t:T,u:J.uid,r:['session','master']});ok('밴드 마스터 셋째 막힘',r.j?.message==='two_masters',r);ok('이미 밴드 마스터면 다른 역할 더하기',(await rpc(L,'team_role',{t:T,u:G.uid,r:['master','session']})).s<300);ok('밴드 마스터가 스스로 못 바꿈',(await rpc(M,'team_role',{t:T,u:M.uid,r:['leader']})).s===403);await rpc(L,'team_role',{t:T,u:G.uid,r:[]});
ok('표에 바로 쓰기 막힘',(await req(J,`rest/v1/team_members?team_id=eq.${T}&user_id=eq.${J.uid}`,'PATCH',{roles:['leader']})).s>=400&&(await req(J,`rest/v1/teams?id=eq.${T}`,'PATCH',{name:'x'})).s>=400&&(await req(J,'rest/v1/conti_opens','POST',{team_id:T,id:'permtest1'})).s>=400&&(await req(J,'rest/v1/conti_seen','POST',{team_id:T,id:'permtest1',songs:[]})).s>=400);
// 콘티
r=await req(L,'rest/v1/contis','POST',{team_id:T,id:'permtest1',title:'확인',body:{id:'permtest1',songs:[{sheets:[{asset:'permsheet1'}]}]}});ok('인도자가 콘티 만들기',r.s===201,r);
const see=async(u)=>(await req(u,`rest/v1/contis?team_id=eq.${T}&select=id,body`)).j.length;
const put=async(u,f)=>(await fetch(`${url}/storage/v1/object/sheets/${T}/${f}`,{method:'POST',headers:{apikey:key,Authorization:`Bearer ${u.access}`,'Content-Type':'image/png'},body:new Uint8Array([137,80,78,71])})).status,img=async(u,f)=>(await fetch(`${url}/storage/v1/object/authenticated/sheets/${T}/${f}`,{headers:{apikey:key,Authorization:`Bearer ${u.access}`}})).status;
ok('악보 올리기',await put(L,'permsheet1')===200&&await put(L,'permsheet2')===200);ok('세션 악보 올리기 막힘',await put(J,'permsheet3')>=400);
ok('공개 전: 밴드 마스터도 못 봄',await see(M)===0&&await img(M,'permsheet1')>=400);ok('공개 전: 인도자는 봄',await see(L)===1&&await img(L,'permsheet1')===200);
const cat=(u,b)=>req(u,`rest/v1/contis?team_id=eq.${T}&id=eq.permtest1`,'PATCH',b);r=await cat(M,{title:'몰래 고침'});ok('공개 전: 밴드 마스터가 고치기 막힘',!(r.j?.length>0),r);ok('밴드 마스터가 새 콘티 만들기 막힘',(await req(M,'rest/v1/contis','POST',{team_id:T,id:'permtest2',title:'x',body:{}})).s===403);ok('공개 전: 밴드 마스터 확인과 표시 막힘',(await rpc(M,'conti_ok',{t:T,c:'permtest1',s:[]})).s===403&&(await req(M,'rest/v1/conti_notes','POST',{team_id:T,id:'permtest1',song:'abcd1234',body:{}})).s===403);
await rpc(L,'conti_ok',{t:T,c:'permtest1',s:[{id:'z'}]});ok('공개 전: 확인 기록으로도 못 봄',(await req(M,`rest/v1/conti_seen?team_id=eq.${T}`)).j.length===0&&(await req(L,`rest/v1/conti_seen?team_id=eq.${T}`)).j.length===1);ok('공개 전: 세션 못 봄',await see(J)===0);ok('공개 전: 역할 없는 사람 못 봄',await see(G)===0);ok('공개 전: 악보도 못 봄',await img(J,'permsheet1')>=400);
ok('세션이 공개 막힘',(await rpc(J,'conti_open',{t:T,c:'permtest1',yes:true})).s===403);ok('밴드 마스터도 공개 막힘(인도자 있음)',(await rpc(M,'conti_open',{t:T,c:'permtest1',yes:true})).s===403);ok('공개 전 확인 막힘',(await rpc(J,'conti_ok',{t:T,c:'permtest1',s:[]})).s===403);
ok('공개',(await rpc(L,'conti_open',{t:T,c:'permtest1',yes:true})).s<300);ok('공개 뒤: 세션 봄',await see(J)===1&&await see(G)===1);ok('공개 뒤: 그 악보만 봄',await img(J,'permsheet1')===200&&await img(J,'permsheet2')>=400);
ok('공개 뒤: 밴드 마스터 봄',await see(M)===1&&await img(M,'permsheet1')===200&&await img(M,'permsheet2')>=400);r=await cat(M,{deleted_at:new Date().toISOString()});ok('밴드 마스터가 지우기 막힘',r.s===403&&await see(M)===1,r);
// 고치는 중: 한 곡은 한 사람씩
const hold=(u,s='songa')=>rpc(u,'song_hold',{t:T,c:'permtest1',s}),holds=async(u)=>(await rpc(u,'song_holds',{t:T})).j;
r=await hold(L);ok('먼저 고친 사람이 잡음',r.j?.u===L.uid&&r.j.left>50&&r.j.left<=60,r);r=await hold(M);ok('다음 사람은 못 잡음',r.j?.u===L.uid,r);ok('다른 곡은 잡음',(await hold(M,'songb')).j?.u===M.uid);ok('둘 다 보임',(await holds(M)).length===2&&(await holds(L)).length===2);
ok('세션은 못 잡고 못 봄',(await hold(J)).s===403&&(await holds(J)).length===0);ok('남의 것 못 풂',(await rpc(M,'song_free',{t:T,c:'permtest1',s:'songa'})).s<300&&(await hold(M)).j?.u===L.uid);await rpc(L,'song_free',{t:T,c:'permtest1',s:'songa'});ok('풀면 다음 사람이 잡음',(await hold(M)).j?.u===M.uid);ok('표는 바로 못 읽음',(await req(L,'rest/v1/song_holds')).s>=400);
r=await req(J,`rest/v1/contis?team_id=eq.${T}&id=eq.permtest1`,'PATCH',{title:'세션이 고침'});ok('세션 고치기 막힘',!(r.j?.length>0),r);ok('판 번호 그대로',(await req(L,`rest/v1/contis?team_id=eq.${T}&select=version`)).j[0].version===1);
ok('확인했어요',(await rpc(J,'conti_ok',{t:T,c:'permtest1',s:[{id:'a'}]})).s<300&&(await rpc(J,'conti_ok',{t:T,c:'permtest1',s:[{id:'b'}]})).s<300);r=await req(L,`rest/v1/conti_seen?team_id=eq.${T}&select=user_id,songs`);ok('인도자가 확인 현황 봄',r.j.find(x=>x.user_id===J.uid)?.songs[0].id==='b',r);ok('밴드 마스터가 편곡',(await cat(M,{title:'편곡함'})).j?.length===1);ok('다른 팀원 확인은 안 보임',(await req(G,`rest/v1/conti_seen?team_id=eq.${T}`)).j.length===0);
ok('악보함은 인도자만',(await req(L,'rest/v1/songs','POST',{team_id:T,id:'permsong1',body:{}})).s===201&&(await req(J,`rest/v1/songs?team_id=eq.${T}`)).j.length===0&&(await req(M,`rest/v1/songs?team_id=eq.${T}`)).j.length===0&&(await req(M,'rest/v1/songs','POST',{team_id:T,id:'permsong2',body:{}})).s===403);
// 내 표시: 본인만 읽고 쓴다
const at=`rest/v1/conti_notes?team_id=eq.${T}`,ink=(u,x={})=>req(u,'rest/v1/conti_notes?select=version','POST',{team_id:T,id:'permtest1',song:'abcd1234',body:{ink:[],tx:[]},...x});
r=await ink(J);ok('내 표시 쓰기',r.s===201&&r.j[0].version===1,r);ok('남은 내 표시 못 봄',(await req(L,at)).j.length===0&&(await req(M,at)).j.length===0&&(await req(J,at)).j.length===1);
await ink(L,{user_id:J.uid,song:'abcd9999'});r=await req(L,at);ok('남의 이름으로 써도 본인 것이 됨',(await req(J,at)).j.length===1&&r.j.length===1&&r.j[0].user_id===L.uid,r);r=await req(M,at,'PATCH',{body:{ink:[1]}});ok('남의 표시 고치기 막힘',!(r.j?.length>0),r);
r=await req(J,`${at}&version=eq.1&select=version`,'PATCH',{body:{ink:[],tx:[1]}});ok('고치면 판 번호가 오름',r.j?.[0]?.version===2,r);r=await req(J,`${at}&version=eq.1&select=version`,'PATCH',{body:{}});ok('옛 판으로는 못 고침',r.j?.length===0,r);
ok('밴드 마스터도 확인 기록',(await rpc(M,'conti_ok',{t:T,c:'permtest1',s:[{id:'b'}]})).s<300);
// 관리자 페이지: 팀에 들어가지 않은 마스터 관리자(H)는 모든 팀을 보고, 다른 사람은 팀장이라도 아무것도 못 부른다
if(await mine(H))await rpc(H,'team_leave',{t:T});ok('관리자는 이 팀 사람이 아님',!(await mine(H)));
const ADMIN=[['admin_people',{}],['admin_team',{t:T}],['admin_conti',{t:T,c:'permtest1'}],['admin_song',{t:T,s:'permsong1'}],['admin_keys',{}],['admin_key',{v:'aqz-KE-bpKQ',title:'x',good:false}],['admin_key_undo',{n:1}]];
for(const u of [L,M,J,G])ok('다른 사람은 관리자 함수 막힘',(await Promise.all(ADMIN.map(([f,b])=>rpc(u,f,b)))).every(x=>x.s===403));ok('로그인 안 하면 관리자 함수 막힘',(await Promise.all(ADMIN.map(([f,b])=>rpc(null,f,b)))).every(x=>[401,403,404].includes(x.s)));
r=(await rpc(H,'admin_people')).j;ok('관리자가 가입한 사람 봄',r.find(p=>p.id===J.uid)?.teams.some(x=>x.t===T&&x.roles[0]==='session')&&r.find(p=>p.id===H.uid)?.boss,r);r=(await rpc(H,'admin_team',{t:T})).j;ok('관리자가 콘티함과 악보함 봄',r.contis.some(c=>c.id==='permtest1'&&c.open)&&r.songs.some(s=>s.id==='permsong1'),r);
ok('관리자가 콘티와 악보 봄',(await rpc(H,'admin_conti',{t:T,c:'permtest1'})).j?.id==='permtest1'&&await img(H,'permsheet1')===200&&await img(H,'permsheet2')===200);ok('관리자도 콘티를 바로 못 고침',!((await req(H,`rest/v1/contis?team_id=eq.${T}&id=eq.permtest1`,'PATCH',{title:'x'})).j?.length>0));
ok('관리자도 개인 펜 표시는 못 봄',(await req(H,at)).j.length===0&&!JSON.stringify([await rpc(H,'admin_team',{t:T}),await rpc(H,'admin_conti',{t:T,c:'permtest1'}),await rpc(H,'admin_people')]).includes('"ink"'));r=await rpc(H,'admin_team',{t:L.team});ok('관리자도 내 공간은 못 봄',r.s>=400&&(await rpc(H,'admin_conti',{t:L.team,c:'x'})).s>=400,r);
ok('관리자가 역할 바꿈',(await rpc(H,'team_role',{t:T,u:G.uid,r:['session']})).s<300&&(await mine(G)).roles[0]==='session');await rpc(H,'team_role',{t:T,u:G.uid,r:[]});ok('관리자도 밴드 마스터 셋째는 막힘',(await rpc(H,'team_role',{t:T,u:G.uid,r:['master']})).s<300&&(await rpc(H,'team_role',{t:T,u:J.uid,r:['master']})).j?.message==='two_masters');await rpc(H,'team_role',{t:T,u:G.uid,r:[]});
// 키 정답: 엔진이 본 키는 서버 값으로 적는다
await rpc(L,'reading_put',{vid:'permtest_01',k:'D',b:90,m:'4/4',how:'ear'});r=(await rpc(H,'admin_keys')).j;ok('확인할 영상에 나옴',r.todo.some(x=>x.v==='permtest_01'&&x.k==='D'),r);r=await rpc(H,'admin_key',{v:'permtest_01',title:'시험',good:false,k:'G'});ok('실제 키 적기',r.s===200,r);let w=(await rpc(H,'admin_keys')).j.done.find(x=>x.v==='permtest_01');ok('틀림과 실제 키',w?.k==='D'&&w.ok===false&&w.a==='G',w);await rpc(H,'admin_key_undo',{n:w.id});
r=(await rpc(H,'admin_key',{v:'permtest_01',title:'시험',good:true})).j;w=(await rpc(H,'admin_keys')).j.done.find(x=>x.v==='permtest_01');ok('맞음',w?.ok===true&&w.a==='D',w);await rpc(H,'admin_key_undo',{n:r});ok('판독한 적 없는 영상은 못 적음',(await rpc(H,'admin_key',{v:'permtest_99',title:'',good:true})).s>=400);
// 바로 알리기: 팀원만 들을 수 있다
const hear=(u)=>new Promise((ok)=>{const w=new WebSocket(`${url.replace(/^http/,'ws')}/realtime/v1/websocket?apikey=${key}&vsn=1.0.0`),end=(x)=>{clearTimeout(z);w.close();ok(x)},z=setTimeout(()=>end('대답 없음'),8000);w.onopen=()=>w.send(JSON.stringify({topic:`realtime:team:${T}`,event:'phx_join',ref:'1',join_ref:'1',payload:{config:{broadcast:{self:false},presence:{key:''},private:true},access_token:u.access}}));w.onmessage=(e)=>{const m=JSON.parse(e.data);if(m.event==='phx_reply')end(m.payload.status)}});
r=await Promise.all([hear(J),hear({access:key})]);ok('팀원은 소식 들음',r[0]==='ok',r);ok('로그인 안 하면 소식 막힘',r[1]!=='ok',r);
// 휴대폰 알림: 받는 사람은 서버가 정하고, 기기 주소는 아무도 못 본다
const ep='https://fcm.googleapis.com/fcm/send/permtest-',K='B'.repeat(87),sub=(u,e)=>rpc(u,'push_on',{e,p:K,a:'A'.repeat(22)});ok('알림 켜기',(await sub(M,ep+'m')).s<300&&(await sub(L,ep+'l')).s<300);ok('다른 주소로는 못 보내게 함',(await sub(M,'https://evil.example/x')).s>=400&&(await sub(M,'http://127.0.0.1/x')).s>=400);ok('로그인 안 하면 못 켬',[401,403,404].includes((await sub(null,ep+'x')).s));
ok('받을 기기는 앱에서 못 꺼냄',[401,403,404].includes((await rpc(L,'push_take',{u:L.uid,t:T,c:'permtest1',k:'share'})).s)&&[401,403,404].includes((await rpc(M,'push_gone',{es:[ep+'l']})).s)&&(await req(M,'rest/v1/push_subs')).s>=400&&(await req(M,'rest/v1/push_jobs')).s>=400);
r=await Promise.all([rpc(M,'conti_done',{t:T,c:'permtest1'}),rpc(M,'conti_done',{t:T,c:'permtest1'})]);ok('편곡 다 했어요는 같은 모습에 한 번',r.filter(x=>x.j===true).length===1&&(await rpc(M,'conti_done',{t:T,c:'permtest1'})).j===false,r);await req(M,`rest/v1/contis?team_id=eq.${T}&id=eq.permtest1`,'PATCH',{title:'또 편곡'});ok('바뀌면 다시 알림',(await rpc(M,'conti_done',{t:T,c:'permtest1'})).j===true);
ok('인도자와 세션은 편곡 끝을 못 알림',(await rpc(L,'conti_done',{t:T,c:'permtest1'})).s===403&&(await rpc(J,'conti_done',{t:T,c:'permtest1'})).s===403&&(await req(M,'rest/v1/conti_done','POST',{team_id:T,id:'permtest1',user_id:M.uid,version:9})).s>=400);ok('편곡 끝은 인도자가 봄',(await req(L,`rest/v1/conti_done?team_id=eq.${T}`)).j.length===1&&(await req(J,`rest/v1/conti_done?team_id=eq.${T}`)).j.length===0);for(const [u,e] of [[M,'m'],[L,'l']])await rpc(u,'push_off',{e:ep+e});
await rpc(L,'conti_open',{t:T,c:'permtest1',yes:false});ok('거두면 편곡 끝도 지워짐',(await req(L,`rest/v1/conti_done?team_id=eq.${T}`)).j.length===0);ok('거두면 밴드 마스터도 못 봄',await see(M)===0&&await img(M,'permsheet1')>=400);ok('거두면 못 봄',await see(J)===0&&await img(J,'permsheet1')>=400);
// 로테이션(17): 팀장만 짜고, 알린 날만 팀원에게 보이고, 자기 자리만 부탁한다. L 팀장·인도자, M 밴드 마스터, J와 G 세션
{const iso=(n)=>new Date(Date.now()+9*36e5+n*864e5).toISOString().slice(0,10),D1=iso(3),D2=iso(10),OLD=iso(-5),get=async(u)=>rpc(u,'rota_get',{t:T,a:iso(-60),b:iso(200)}),sql=(q)=>spawnSync('docker',['exec','supabase_db_worship-note','psql','-U','postgres','-At','-c',q]).stdout.toString().trim();
const back=async()=>{if(!await mine(G)){await rpc(G,'team_join',{c:(await mine(L)).code});await rpc(L,'team_answer',{t:T,u:G.uid,ok:true})}},had=(await mine(G))?.roles||[];await back();await rpc(L,'team_role',{t:T,u:G.uid,r:['session']});
let g=(await get(L)).j;ok('처음 파트 일곱, 인도자 없음',g.parts.length===7&&!g.parts.some(p=>p.n.includes('인도')),g);const bass=g.parts.find(p=>p.n==='베이스').id,drum=g.parts.find(p=>p.n==='드럼').id;
const LEAD=[['rota_parts_set',{l:[{n:'x'}]}],['rota_days_add',{n:'x',ds:[D1]}],['rota_fill',{m:D1,copy:false}],['rota_tell',{m:D1}],['rota_link',{n:'x',u:J.uid}]];for(const u of [M,J])ok('팀장 아니면 못 짬',(await Promise.all(LEAD.map(([f,b])=>rpc(u,f,{t:T,...b})))).every(x=>x.s===403));
ok('로그인 안 하면 막힘',[401,403,404].includes((await rpc(null,'rota_get',{t:T,a:D1,b:D2})).s));ok('표는 바로 못 읽음',(await req(L,'rest/v1/rota_slots')).s>=400);
await rpc(L,'rota_days_add',{t:T,n:'주일예배',ds:[D1,D2]});await rpc(L,'rota_days_add',{t:T,n:'수요예배',ds:[D1]});ok('같은 날 같은 이름은 막음',(await rpc(L,'rota_days_add',{t:T,n:'주일예배',ds:[D1]})).j?.message==='same_day');
g=(await get(L)).j;const day=(d,n)=>g.days.find(x=>x.d===d&&x.n===n),at=(i)=>g.days.find(x=>x.id===i),d1=day(D1,'주일예배').id,d2=day(D2,'주일예배').id;
ok('남의 팀 사람은 못 넣음',(await rpc(L,'rota_put',{t:T,d:d1,p:bass,us:['00000000-0000-4000-8000-000000000000'],ns:[]})).s>=400);
await rpc(L,'rota_put',{t:T,d:d2,p:bass,us:[G.uid],ns:[]});await rpc(L,'rota_put',{t:T,d:d1,p:bass,us:[J.uid],ns:['가입전'],more:[d2]});g=(await get(L)).j;ok('똑같이 넣기는 빈 칸만',at(d1).slots.length===2&&at(d2).slots.length===1,g.days);
ok('알리기 전에는 팀원에게 안 보임',(await get(J)).j.days.length===0);r=await rpc(L,'rota_tell',{t:T,m:D1});if(D1.slice(0,7)!==D2.slice(0,7))await rpc(L,'rota_tell',{t:T,m:D2});g=(await get(J)).j;ok('알리면 표 전체가 보임',g.days.length===3&&g.days.every(x=>!x.new),[r,g.days]);ok('다시 알리면 받을 사람 없음',(await rpc(L,'rota_tell',{t:T,m:D1})).j===0);
const slot=at(d1).slots.find(x=>x.u===J.uid).id,s2=at(d2).slots[0].id;
ok('남의 자리는 부탁 못 함',(await rpc(J,'rota_ask',{t:T,s:s2,u:M.uid,n:''})).s>=400&&(await rpc(G,'rota_ask',{t:T,s:slot,u:M.uid,n:''})).s>=400);
let w=(await rpc(J,'rota_ask',{t:T,s:slot,u:G.uid,n:'출장'})).j;ok('부탁은 두 사람과 팀장만 봄',(await get(G)).j.swaps.length===1&&(await get(L)).j.swaps.length===1&&(await get(M)).j.swaps.length===0);ok('부탁받지 않은 사람은 답 못 함',(await Promise.all([M,J,L].map(u=>rpc(u,'rota_answer',{w,yes:true})))).every(x=>x.s>=400));
await rpc(L,'rota_put',{t:T,d:d1,p:bass,us:[J.uid],ns:[]});ok('그대로인 사람의 부탁은 이어짐',(await get(G)).j.swaps.length===1);await rpc(G,'rota_answer',{w,yes:false});g=(await get(J)).j;ok('거절하면 그대로',g.swaps[0].st==='no'&&at(d1).slots[0].u===J.uid,g);
w=(await rpc(J,'rota_ask',{t:T,s:slot,u:G.uid,n:''})).j;r=await Promise.all([rpc(G,'rota_answer',{w,yes:true}),rpc(G,'rota_answer',{w,yes:true})]);g=(await get(L)).j;ok('수락하면 바로 바뀜',r.filter(x=>x.s<300).length===1&&at(d1).slots.length===1&&at(d1).slots[0].u===G.uid&&!at(d1).new,[r,g.days]);ok('교체 알림은 부탁한 사람과 팀장에게',(x=>x.includes(J.uid)&&x.includes(L.uid)&&!x.includes(G.uid))(sql(`select who from private.push_jobs where conti='${w}' and kind='swapyes'`)));
w=(await rpc(G,'rota_ask',{t:T,s:at(d1).slots[0].id,u:J.uid,n:''})).j;await rpc(L,'rota_put',{t:T,d:d1,p:bass,us:[M.uid],ns:['가입전']});ok('팀장이 바꾸면 부탁은 없어짐',(await rpc(J,'rota_answer',{w,yes:true})).j?.message==='gone'&&!(await get(J)).j.swaps.some(x=>x.id===w));
await rpc(L,'rota_link',{t:T,n:'가입전',u:J.uid});g=(await get(L)).j;ok('이름을 가입한 사람과 이음',at(d1).slots.some(x=>x.u===J.uid)&&!g.days.some(x=>x.slots.some(y=>y.n==='가입전')));
await rpc(L,'rota_put',{t:T,d:d1,p:bass,us:[J.uid],ns:[]});await req(L,'rest/v1/contis','POST',{team_id:T,id:'permrota1',date:D1,service:'주일 2부 예배',title:'x',body:{id:'permrota1',songs:[]}});ok('그 날짜에 서는 사람만 확인 대상',sql(`select private.rota_who('${T}','permrota1')`)===`{${J.uid}}`);
sql(`update public.contis set date='${iso(40)}' where id='permrota1'`);ok('로테이션 없는 날은 모두',sql(`select private.rota_who('${T}','permrota1') is null`)==='t');sql("delete from public.contis where id='permrota1'");
await rpc(L,'rota_days_add',{t:T,n:'지난 예배',ds:[OLD]});g=(await get(L)).j;const old=day(OLD,'지난 예배').id;await rpc(L,'rota_put',{t:T,d:old,p:drum,us:[G.uid],ns:[]});await rpc(L,'rota_put',{t:T,d:d2,p:bass,us:[G.uid],ns:[]});await rpc(L,'team_kick',{t:T,u:G.uid});g=(await get(L)).j;ok('내보내면 앞자리는 비고 지난 표에는 이름만',at(d2).slots.length===0&&!!at(old).slots[0]?.n&&!at(old).slots[0].u,g.days);
ok('뺀 파트는 지난 표에만',(await rpc(L,'rota_parts_set',{t:T,l:[{id:bass,n:'베이스'},{n:'바이올린'}]})).s<300&&(g=(await get(L)).j).parts.filter(p=>!p.gone).map(p=>p.n).join()==='베이스,바이올린'&&g.parts.some(p=>p.id===drum&&p.gone)&&g.parts.length===3,g.parts);
const nm=(()=>{const d=new Date(`${D1}T00:00Z`);d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+1);return d.toISOString().slice(0,10)})();await rpc(L,'rota_fill',{t:T,m:nm,copy:true});g=(await get(L)).j;const nd=g.days.filter(x=>x.d.startsWith(nm.slice(0,7)));ok('지난달 복사: 주일은 다 있고 사람도 옴',nd.filter(x=>new Date(x.d).getUTCDay()===0).length>=4&&nd.some(x=>x.slots.some(s=>s.u===J.uid)),nd);
await back();await rpc(L,'team_role',{t:T,u:G.uid,r:had})}
// 팀장
ok('팀장 혼자면 못 나감',(await rpc(L,'team_leave',{t:T})).j?.message==='hand_over');ok('팀장 없는 팀 막힘',(await rpc(L,'team_lead',{t:T,us:[]})).s>=400);ok('자기 내보내기 막힘',(await rpc(L,'team_kick',{t:T,u:L.uid})).s>=400);
const old=t.code;r=await rpc(L,'team_code',{t:T});ok('새 코드',r.j!==old&&(await rpc(G,'team_find',{c:old})).j===null,r);
await rpc(L,'team_kick',{t:T,u:G.uid});ok('내보내면 안 보임',!(await mine(G)));await rpc(L,'team_lead',{t:T,us:[L.uid,M.uid]});ok('팀장 둘',(await mine(M)).lead);
ok('인도자 나가기',(await rpc(L,'team_leave',{t:T})).s<300&&!(await mine(L)));ok('인도자 없으면 밴드 마스터가 공개 전 콘티를 봄',await see(M)===1&&(await req(M,`rest/v1/songs?team_id=eq.${T}`)).j.length===1);ok('인도자 없으면 밴드 마스터가 공개',(await rpc(M,'conti_open',{t:T,c:'permtest1',yes:true})).s<300&&await see(J)===1);ok('나간 사람 못 봄',await see(L)===0);
await rpc(J,'team_leave',{t:T});for(const f of ['permsheet1','permsheet2'])await req(M,`storage/v1/object/sheets/${T}/${f}`,'DELETE');ok('마지막 사람이 나가면 지워짐',(await rpc(M,'team_leave',{t:T})).s<300&&!(await mine(M)));
ok('내 공간은 나갈 수 없음',(await rpc(L,'team_leave',{t:L.team})).s>=400&&(await rpc(L,'conti_open',{t:L.team,c:'x',yes:true})).s>=400);
ok('내 공간에서 콘티 그대로',(await req(L,`rest/v1/contis?team_id=eq.${L.team}&select=id`)).j.length>0);
(await import('node:child_process')).spawnSync('docker',['exec','supabase_db_worship-note','psql','-U','postgres','-c',"delete from private.readings where video_id like 'permtest%'"]); // 시험용 판독은 앱으로 지울 수 없어 연습용 데이터베이스에서 바로 지운다
console.log(`${n}개 가운데 ${n-bad}개 통과`);
