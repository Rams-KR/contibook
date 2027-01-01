// 시험 화면 확인: index.html을 브라우저로 연 뒤 이 파일 내용을 콘솔에 붙여 넣는다. 설치할 것은 없다. 끝나면 '처음부터'로 되돌린다.
(async () => {
  const out = [], ck = (n, v) => out.push(`${v ? 'OK' : 'XX'} ${n}`), $ = (q) => document.querySelector(q), $$ = (q) => [...document.querySelectorAll(q)], wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const a = (k, q = '') => { const e = $(`[data-a=${k}]${q}`); if (!e || e.disabled) throw new Error(`못 누름: ${k}${q}`); e.click(); }, set = (id, v) => { $(id).value = v; $(id).dispatchEvent(new Event('change')); }, who = (p) => set('#who', p), main = () => $('main').innerText, song = () => $('#song').innerText, sheet = (q = '#song') => $(`${q} .page svg`).textContent, pan = () => $('.panel').innerText, db = () => JSON.parse(localStorage.getItem('wn-team-lab-3')), conti = () => db().teams[0].conti;
  const ok = () => $('dialog form button:not([type])').click(), open = (i) => a('song', `[data-i="${i}"]`), pen = (type, pts, root = '#song', id = 7) => { const pg = $(`${root} .page`), r = pg.getBoundingClientRect(), ev = (n, [x, y], t) => t.dispatchEvent(new PointerEvent(n, { bubbles: true, cancelable: true, pointerId: id, pointerType: type, pressure: 0.5, clientX: r.left + r.width * x, clientY: r.top + r.height * y })); ev('pointerdown', pts[0], pg); pts.slice(1).forEach((p) => ev('pointermove', p, window)); ev('pointerup', pts[pts.length - 1], window); };
  const tap = (x) => { const el = $('#live .lvpages'), o = (n, t) => t.dispatchEvent(new PointerEvent(n, { bubbles: true, pointerId: 3, pointerType: 'touch', clientX: innerWidth * x, clientY: innerHeight / 2 })); o('pointerdown', el); o('pointerup', window); };
  try {
    a('reset'); set('#dev', 'pc'); a('tab', '[data-k=conti]');
    // 팀원: 바뀐 곡과 확인
    who('jun'); ck('바뀐 곡 2개', /2곡이 바뀌/.test(main()) && /키 G → A/.test(main()) && /새 곡/.test(main())); who('me'); ck('인도자: 1명 확인', /3명 가운데 1명/.test(main()) && /바뀌기 전에 확인함/.test(main())); who('jun'); a('seen'); ck('확인하면 안내가 사라짐', !$('.news') && /확인했습니다/.test(main())); who('me'); ck('인도자에게 바로 보임', /3명 가운데 2명/.test(main()));
    // 연습 값은 나만
    who('jun'); open(1); ck('팀 키로 시작', /A 키, 100%/.test(pan()) && /F#m/.test(sheet())); a('pkey', '[data-n="-1"]'); a('pkey', '[data-n="-1"]'); a('pkey', '[data-n="-1"]'); ck('나만 F#으로', /나만 F# 키로/.test(pan()) && conti().songs[1].key === 'A'); a('teamkey'); ck('팀 키로 돌아옴', /영상도 팀 키 A/.test(pan())); a('rate', '[data-n="-1"]'); ck('템포 95%', /95%/.test(pan()) && /68/.test(pan())); a('teambpm');
    set('#dev', 'pad'); ck('아이패드: 영상은 원곡 키', /원곡 키 G로만/.test(pan()) && /G 키, 100%/.test(pan())); a('origkey'); ck('원곡 키로 맞추기', /모두 G 키/.test(pan()) && /Em/.test(sheet())); set('#dev', 'pc'); ck('기기를 바꾸면 팀 키', /영상도 팀 키 A/.test(pan()));
    a('guitar'); a('capo', '[data-n="2"]'); ck('카포 2칸은 G 코드', /카포 2칸, G 코드/.test(sheet()));
    // 구간 반복
    a('play'); await wait(1400); a('loopa'); await wait(1400); a('loopb'); ck('구간 반복', /까지 반복/.test(pan())); a('play'); a('loopoff');
    // 내 표시: 마우스, 펜, 손가락
    a('tool', '[data-k=pen]'); pen('mouse', [[0.2, 0.5], [0.3, 0.55], [0.4, 0.5]]); a('tool', '[data-k=view]'); pen('mouse', [[0.2, 0.6], [0.4, 0.6]]); ck('보기에서는 안 적힘', conti().my.jun.grace.ink.length === 1); pen('pen', [[0.2, 0.6], [0.3, 0.62], [0.4, 0.6]]); ck('펜은 바로 적힘', conti().my.jun.grace.ink.length === 2); a('tool', '[data-k=pen]'); pen('touch', [[0.2, 0.7], [0.4, 0.7]]); ck('펜을 쓰는 기기에서 손가락은 안 적힘', conti().my.jun.grace.ink.length === 2);
    a('tool', '[data-k=rub]'); pen('mouse', [[0.3, 0.45], [0.3, 0.55], [0.3, 0.58]]); ck('지우개는 지나간 것만', conti().my.jun.grace.ink.length === 1); a('unink'); ck('되돌리기', conti().my.jun.grace.ink.length === 2);
    a('tool', '[data-k=text]'); pen('mouse', [[0.5, 0.7]]); const t = document.activeElement; t.textContent = '패드만'; t.blur(); ck('글 메모', conti().my.jun.grace.tx[0]?.t === '패드만' && /패드만/.test($('#song .tx').textContent)); who('seo'); ck('다른 사람에게는 안 보임', $('#song .tx').textContent === '' && !/카포/.test(sheet())); who('jun');
    // 실시간
    a('poke'); ck('보는 중에 키가 바뀜', /Bb/.test($('.sbar .on').innerText) && /카포 3칸, G 코드/.test(sheet()) && conti().my.jun.grace.ink.length === 2); ck('예전 키에서 적은 표시 알림', /A 키일 때 적은/.test($('.tip').innerText)); a('keep'); ck('그대로 두기', !$('.tip').innerText); a('poke'); ck('큐가 들어옴', /Break/.test(sheet()));
    // 의견
    $('#say').value = '간주를 줄일까요?'; $('#say').form.querySelector('button').click(); ck('의견을 남김', /보냈습니다/.test(pan())); who('me'); a('list'); ck('인도자에게 모임', /간주를 줄일까요/.test(main()) && /새 의견 2/.test(main())); a('read', '[data-i="1"]'); who('jun'); open(1); ck('읽음 표시', /인도자가 읽었습니다/.test(pan()));
    // 예배 모드
    a('live'); const n0 = $('#live .lvn').textContent; ck('예배 모드에 내 표시', /패드만/.test($('#live').textContent) && /카포 3칸/.test($('#live').textContent)); tap(0.9); ck('오른쪽 누르면 다음', $('#live .lvn').textContent !== n0); tap(0.1); ck('왼쪽 누르면 앞', $('#live .lvn').textContent === n0); const k0 = $('#live .page').dataset.k, c0 = conti().my.jun[k0]?.ink.length || 0; pen('pen', [[0.3, 0.8], [0.5, 0.8]], '#live', 9); ck('예배 모드에서 펜으로 적힘', conti().my.jun[k0].ink.length === c0 + 1 && $('#live .lvn').textContent === n0); a('poke'); ck('예배 모드에서도 바로 바뀜', /바꿨습니다/.test($('.lvnote')?.textContent || '')); a('lvclose'); a('list');
    // 인도자
    who('me'); ck('알릴 것이 생김', /바뀐 \d곡 단톡방에 알리기/.test(main())); a('tell'); ck('알림 글', /나 같은 죄인 살리신: 키/.test($('.talk').innerText)); a('close'); a('hide'); who('jun'); ck('거두면 준비 중', /준비하고 있어요/.test(main())); who('me'); a('pub'); ck('다시 공개', /공개했습니다/.test($('.talk').innerText)); a('close'); ck('공개 직후에는 알릴 것 없음', /알림 글 복사/.test(main()));
    // 팀: 승인이 기본
    a('link'); ck('승인이 기본', /알리기/.test($('dialog').innerText)); ok(); ck('기다림', /팀장이 확인하면/.test(main())); who('me'); a('tab', '[data-k=team]'); a('allow'); ck('들이면 역할 대기', /정할 사람 2명/.test(main())); a('roles'); ok(); ck('역할을 안 고르면 막기', /하나 이상/.test($('dialog').innerText)); a('pick', '[data-k=session]'); ok(); a('pick', '[data-k=master]'); ok(); ck('역할을 다 정함', !/정할 사람/.test(main())); who('jun'); ck('팀원은 역할을 못 바꿈', !$('[data-a=role]') && !$('button.man'));
    ck('가로로 넘치지 않음', document.documentElement.scrollWidth <= innerWidth); a('tab', '[data-k=conti]');
  } catch (e) { out.push(`XX 멈춤: ${e.message}`); }
  $('#dlg').open && $('#dlg').close(); a('reset'); who('jun'); console.log(out.join('\n')); return out;
})();
