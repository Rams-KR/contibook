-- 워십 노트 16단계: 관리자 페이지(/admin)와 키 정답 표
-- 아직 본 서버에 실행하지 않았다(2027-01-02). 지금은 이 컴퓨터의 연습용 서버(lab/local)에만 들어 있다. 15 다음에 넣는다.
--
-- 규칙(하람님 2027-01-02)
--   마스터 관리자(private.masters)만 쓴다. 페이지 주소를 알아도, 아래 함수를 직접 불러도 다른 사람에게는 아무것도 나오지 않는다.
--   가입한 사람을 모두 보고 역할, 팀장, 내보내기를 대신 정할 수 있다. 팀 승인은 12, 가입 승인은 11의 것을 그대로 쓴다.
--   모든 팀의 콘티와 악보를 본다. 팀에 들어가지 않아도 된다. 보기만 하고, 고치려면 전처럼 팀에 들어간다(master_enter).
--   보이지 않는 것: 팀원의 개인 펜 표시(conti_notes는 본인만 읽는다. 여기에도 읽는 함수를 두지 않는다), 혼자 쓰는 내 공간.
--   키 정답은 private.key_answers에 쌓기만 한다. 모델 학습은 나중에 로컬에서 따로 한다.
begin;

-- 팀장이 하는 일(역할, 팀장 정하기, 내보내기, 팀 이름, 코드)을 마스터 관리자도 한다
create or replace function private.must_lead(t uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.teams where id = t and not personal for update;
  if not found or not (private.is_master() or exists (select 1 from public.team_members where team_id = t and user_id = auth.uid() and is_admin)) then raise exception 'not_lead' using errcode = '42501'; end if;
end $$;

-- 가입한 사람 모두
create function public.admin_people() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.must_master();
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'email', u.email, 'since', p.created_at, 'last', u.last_sign_in_at, 'agreed', p.agreed_at is not null or p.early, 'boss', exists (select 1 from private.masters b where b.user_id = p.id),
    'teams', coalesce((select jsonb_agg(jsonb_build_object('t', t.id, 'name', t.name, 'roles', m.roles, 'lead', m.is_admin) order by m.created_at) from public.team_members m join public.teams t on t.id = m.team_id where m.user_id = p.id and not t.personal), '[]'),
    'waits', coalesce((select jsonb_agg(jsonb_build_object('t', t.id, 'name', t.name) order by w.created_at) from public.team_waits w join public.teams t on t.id = w.team_id where w.user_id = p.id), '[]'),
    'news', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.title) order by a.created_at) from private.team_asks a where a.user_id = p.id), '[]')) order by p.created_at desc)
    from public.profiles p join auth.users u on u.id = p.id), '[]');
end $$;

-- 한 팀의 콘티함과 악보함. 목록에는 곡 이름과 키만 담는다
create function public.admin_team(t uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.must_master(); if not exists (select 1 from public.teams where id = t and not personal) then raise exception 'gone'; end if;
  return jsonb_build_object(
    'contis', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'date', c.date, 'service', c.service, 'title', c.title, 'at', c.updated_at, 'open', exists (select 1 from public.conti_opens o where o.team_id = t and o.id = c.id),
      'songs', coalesce((select jsonb_agg(jsonb_build_object('t', s.v ->> 'title', 'k', s.v ->> 'key') order by s.n) from jsonb_array_elements(c.body -> 'songs') with ordinality s(v, n) where not coalesce((s.v ->> 'out')::boolean, false)), '[]')) order by c.date desc nulls last, c.updated_at desc)
      from public.contis c where c.team_id = t and c.deleted_at is null and jsonb_typeof(c.body -> 'songs') = 'array'), '[]'),
    'songs', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 't', s.body ->> 'title', 'n', case when jsonb_typeof(s.body -> 'takes') = 'array' then jsonb_array_length(s.body -> 'takes') else 0 end) order by s.body ->> 'title')
      from public.songs s where s.team_id = t and s.deleted_at is null and not coalesce((s.body ->> 'gone')::boolean, false)), '[]'));
end $$;
create function public.admin_conti(t uuid, c text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare b jsonb;
begin
  perform private.must_master(); select x.body into b from public.contis x join public.teams m on m.id = x.team_id where x.team_id = t and x.id = c and x.deleted_at is null and not m.personal; if b is null then raise exception 'gone'; end if; return b;
end $$;
create function public.admin_song(t uuid, s text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare b jsonb;
begin
  perform private.must_master(); select x.body into b from public.songs x join public.teams m on m.id = x.team_id where x.team_id = t and x.id = s and not m.personal; if b is null then raise exception 'gone'; end if; return b;
end $$;

-- 악보 그림도 팀 것은 모두 본다. 내 공간의 것은 못 본다
create function private.boss_sheet(t text) returns boolean language sql stable security definer set search_path = '' as
  $$ select private.is_master() and exists (select 1 from public.teams where id::text = t and not personal) $$;
revoke all on function private.boss_sheet(text) from public; grant execute on function private.boss_sheet(text) to authenticated;
create policy "관리자가 팀 악보 보기" on storage.objects for select to authenticated using (bucket_id = 'sheets' and private.boss_sheet((storage.foldername(name))[1]));

-- 키 정답. 한 번 누를 때마다 한 줄. 같은 영상을 다시 누르면 줄이 늘고 마지막 것을 쓴다
create table private.key_answers (
  id bigint generated always as identity primary key,
  video_id text not null check (video_id ~ '^[A-Za-z0-9_-]{11}$'),   -- 유튜브 영상
  title text not null default '' check (length(title) <= 200),        -- 곡 이름
  engine_key text check (engine_key ~ '^[A-G][#b]?m?$'),              -- 그때 엔진이 본 키. 남아 있지 않으면 비운다
  engine_how text check (engine_how in ('ear', 'weak', 'mic')),       -- 영상 소리, 헷갈린 판독, 마이크
  engine_bpm smallint,
  is_right boolean not null,                                          -- 맞음, 틀림
  answer_key text check (answer_key ~ '^[A-G][#b]?m?$'),              -- 실제 키. 틀린 것만 알고 키를 모르면 비운다
  created_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  check (not is_right or (engine_key is not null and answer_key = engine_key))
);
create index key_answers_video on private.key_answers (video_id, id desc);
alter table private.key_answers enable row level security;
revoke all on private.key_answers from public, anon, authenticated;

-- 영상마다 엔진이 본 키 하나(무게를 더해 큰 쪽)와, 쓰는 사람이 손으로 고친 키
create function private.key_seen() returns table (video_id text, key text, how text, bpm smallint, hand text, people bigint, at timestamptz) language sql stable security definer set search_path = '' as $$
  select v.video_id, e.key, e.how, e.bpm, h.key, v.n, v.at from (select r.video_id, count(*) n, max(r.updated_at) at from private.readings r group by 1) v
  left join lateral (select r.key, (array_agg(r.how order by r.weight desc, r.updated_at desc))[1] how, (array_agg(r.bpm order by r.weight desc, r.updated_at desc))[1] bpm from private.readings r where r.video_id = v.video_id and r.how <> 'hand' group by r.key order by sum(r.weight) desc, max(r.updated_at) desc limit 1) e on true
  left join lateral (select r.key from private.readings r where r.video_id = v.video_id and r.how = 'hand' group by r.key order by count(*) desc, max(r.updated_at) desc limit 1) h on true $$;
revoke all on function private.key_seen() from public;

create function public.admin_keys() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.must_master();
  return (with names as (select distinct on (vid) vid, title from (select substring(s ->> 'link' from '(?:v=|youtu\.be/|shorts/|embed/|live/)([A-Za-z0-9_-]{11})') vid, s ->> 'title' title, c.updated_at from public.contis c join public.teams t on t.id = c.team_id and not t.personal cross join lateral jsonb_array_elements(case when jsonb_typeof(c.body -> 'songs') = 'array' then c.body -> 'songs' else '[]' end) s) x where vid is not null and coalesce(title, '') <> '' order by vid, updated_at desc),
    last as (select distinct on (a.video_id) a.* from private.key_answers a order by a.video_id, a.id desc)
    select jsonb_build_object(
      'todo', coalesce((select jsonb_agg(jsonb_build_object('v', k.video_id, 't', coalesce(n.title, ''), 'k', k.key, 'how', k.how, 'bpm', k.bpm, 'hand', k.hand, 'n', k.people) order by (k.hand is not null and k.hand is distinct from k.key) desc, (k.how = 'weak') desc nulls last, k.people desc, k.at desc) from private.key_seen() k left join names n on n.vid = k.video_id where not exists (select 1 from last l where l.video_id = k.video_id)), '[]'),
      'done', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'v', l.video_id, 't', l.title, 'k', l.engine_key, 'ok', l.is_right, 'a', l.answer_key, 'at', l.created_at) order by l.id desc) from last l), '[]')));
end $$;
-- 엔진이 본 키는 화면이 보낸 값이 아니라 서버에 있는 값으로 적는다
create function public.admin_key(v text, title text, good boolean, k text default null) returns bigint language plpgsql security definer set search_path = '' as $$
declare e record; n bigint;
begin
  perform private.must_master(); select s.key, s.how, s.bpm into e from private.key_seen() s where s.video_id = v; if not found then raise exception 'gone'; end if; if good and e.key is null then raise exception 'no_engine'; end if;
  insert into private.key_answers (video_id, title, engine_key, engine_how, engine_bpm, is_right, answer_key) values (v, left(coalesce(title, ''), 200), e.key, e.how, e.bpm, good or coalesce(k = e.key, false), case when good then e.key else k end) returning id into n; return n;
end $$;
create function public.admin_key_undo(n bigint) returns void language plpgsql security definer set search_path = '' as $$   -- 잘못 누른 것을 거둔다
begin perform private.must_master(); delete from private.key_answers where id = n; end $$;

revoke all on function public.admin_people(), public.admin_team(uuid), public.admin_conti(uuid, text), public.admin_song(uuid, text), public.admin_keys(), public.admin_key(text, text, boolean, text), public.admin_key_undo(bigint) from public, anon;
grant execute on function public.admin_people(), public.admin_team(uuid), public.admin_conti(uuid, text), public.admin_song(uuid, text), public.admin_keys(), public.admin_key(text, text, boolean, text), public.admin_key_undo(bigint) to authenticated;
notify pgrst, 'reload schema';
commit;
