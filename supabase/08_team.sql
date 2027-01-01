-- 워십 노트 8단계: 팀 만들기, 초대, 역할, 공개, 확인했어요
-- 아직 본 서버에 실행하지 않았다(2027-01-01). 지금은 이 컴퓨터의 연습용 서버(lab/local)에만 들어 있다.
-- 본 서버에 넣기 전에: privacy.html에 "같은 팀 사람에게 이름이 보인다"와 "공개한 콘티를 팀원이 본다"를 먼저 적는다.
--
-- 규칙
--   팀장(is_admin)은 사람을 부르고, 들이고, 내보내고, 역할을 정한다. 팀장이라도 인도자나 밴드 마스터가 아니면 악보를 고치지 못한다.
--   공개하기 전 콘티는 인도자와 밴드 마스터만 본다. 공개와 거두기는 인도자가 하고, 인도자가 없는 팀은 밴드 마스터가 한다.
--   팀장이 없는 팀은 생기지 않는다.
-- 팀과 사람을 바꾸는 일은 모두 아래 함수로만 한다. 표에 직접 쓰는 권한은 주지 않는다.
begin;

-- 역할은 들어온 뒤 팀장이 정한다. 그때까지 비어 있을 수 있다
alter table public.team_members drop constraint team_members_roles_check;
alter table public.team_members alter column roles set default '{}', add constraint team_members_roles_check check (roles <@ array['leader', 'master', 'session']);

alter table public.teams add column code text unique check (code ~ '^[A-HJKMNP-Z2-9]{6}$'), add column gate boolean not null default true; -- code: 헷갈리는 0 O 1 I L은 뺀다. 내 공간에는 코드가 없다. gate: 팀장이 확인한 뒤 들어오기

create table public.team_waits (   -- 들어오고 싶다고 알린 사람
  team_id uuid not null references public.teams on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (team_id, user_id)
);
create table public.conti_opens (   -- 팀에 공개한 콘티. 콘티의 판 번호를 건드리지 않으려고 따로 둔다
  team_id uuid not null,
  id text not null,
  opened_by uuid references auth.users on delete set null,
  opened_at timestamptz not null default now(),
  primary key (team_id, id),
  foreign key (team_id, id) references public.contis on delete cascade
);
create table public.conti_seen (   -- 팀원이 마지막으로 확인한 모습. 그 뒤로 바뀐 곡을 이것과 견주어 보여 준다
  team_id uuid not null,
  id text not null,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  songs jsonb not null check (jsonb_typeof(songs) = 'array' and length(songs::text) < 60000),
  seen_at timestamptz not null default now(),
  primary key (team_id, id, user_id),
  foreign key (team_id, id) references public.contis on delete cascade,
  foreign key (team_id, user_id) references public.team_members on delete cascade
);
create table private.code_tries (user_id uuid not null references auth.users on delete cascade, hour timestamptz not null, n smallint not null default 0, primary key (user_id, hour)); -- 코드를 마구 넣어 보지 못하게 센다
alter table public.team_waits enable row level security;
alter table public.conti_opens enable row level security;
alter table public.conti_seen enable row level security;
alter table private.code_tries enable row level security;
revoke all on public.team_waits, public.conti_opens, public.conti_seen from anon, authenticated;
revoke all on private.code_tries from public, anon, authenticated;
grant select on public.conti_opens, public.conti_seen to authenticated;

create function private.conti_shown(t uuid, c text) returns boolean language sql stable security definer set search_path = '' as
  $$ select exists (select 1 from public.conti_opens o join public.contis x using (team_id, id) where o.team_id = t and o.id = c and x.deleted_at is null) $$;
-- 악보 그림은 공개한 콘티에 들어 있는 것만 팀원에게 연다
create function private.sheet_shown(t text, f text) returns boolean language sql stable security definer set search_path = '' as
  $$ select f ~ '^[A-Za-z0-9_-]{4,60}$' and exists (select 1 from public.team_members m join public.conti_opens o using (team_id) join public.contis x on x.team_id = o.team_id and x.id = o.id
       where m.user_id = (select auth.uid()) and m.team_id::text = t and x.deleted_at is null and strpos(x.body::text, '"' || f || '"') > 0) $$;
revoke all on function private.conti_shown(uuid, text), private.sheet_shown(text, text) from public;
grant execute on function private.conti_shown(uuid, text), private.sheet_shown(text, text) to authenticated;

drop policy "콘티 보기" on public.contis;
create policy "콘티 보기" on public.contis for select to authenticated using (team_id in (select private.my_edit_teams()) or (team_id in (select private.my_teams()) and private.conti_shown(team_id, id)));
drop policy "곡 보기" on public.songs; -- 악보함에는 공개 전 콘티의 악보도 모이므로, 지금은 고치는 사람만 본다. 팀원에게 여는 방법은 악보함을 팀 것으로 열 때 정한다
create policy "곡 보기" on public.songs for select to authenticated using (team_id in (select private.my_edit_teams()));
drop policy "악보 파일 보기" on storage.objects;
create policy "악보 파일 보기" on storage.objects for select to authenticated
  using (bucket_id = 'sheets' and ((storage.foldername(name))[1] in (select t::text from private.my_edit_teams() t) or private.sheet_shown((storage.foldername(name))[1], storage.filename(name))));
create policy "공개한 콘티 보기" on public.conti_opens for select to authenticated using (team_id in (select private.my_teams()));
create policy "확인한 사람 보기" on public.conti_seen for select to authenticated using (user_id = (select auth.uid()) or team_id in (select private.my_edit_teams()));

-- 팀장이 나가거나 계정을 지워 팀장이 없어지면, 가장 먼저 들어온 사람이 이어받는다
create function private.keep_lead() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.is_admin and not exists (select 1 from public.team_members where team_id = old.team_id and is_admin) then
    update public.team_members set is_admin = true where (team_id, user_id) = (select m.team_id, m.user_id from public.team_members m where m.team_id = old.team_id order by 'leader' = any (m.roles) desc, m.created_at, m.user_id limit 1);
  end if;
  return null;
end $$;
revoke all on function private.keep_lead() from public;
create trigger keep_lead after delete on public.team_members for each row execute function private.keep_lead();

create function private.new_code() returns text language plpgsql volatile security definer set search_path = '' as $$
declare s text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; c text; b bytea;
begin
  loop
    c := ''; b := decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex');
    for i in 0..5 loop c := c || substr(s, 1 + ((get_byte(b, i * 2) * 256 + get_byte(b, i * 2 + 1)) % 31), 1); end loop; -- 7번째 바이트는 uuid 판 번호가 섞여 있지만 코드가 겹치지 않는 데는 충분하다
    exit when not exists (select 1 from public.teams where code = c);
  end loop;
  return c;
end $$;
-- 팀장인지 보고, 두 사람이 한꺼번에 바꾸지 않게 팀을 잠근다
create function private.must_lead(t uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.teams where id = t and not personal for update;
  if not found or not exists (select 1 from public.team_members where team_id = t and user_id = auth.uid() and is_admin) then raise exception 'not_lead' using errcode = '42501'; end if;
end $$;
create function private.name_of(u uuid) returns text language sql stable security definer set search_path = '' as
  $$ select left(coalesce(nullif(trim(p.name), ''), nullif(trim(a.raw_user_meta_data->>'name'), ''), nullif(trim(a.raw_user_meta_data->>'full_name'), ''), '이름 없음'), 30) from auth.users a left join public.profiles p on p.id = a.id where a.id = u $$;
create function private.count_try() returns void language plpgsql security definer set search_path = '' as $$
declare k smallint;
begin
  if auth.uid() is null then raise exception 'login' using errcode = '42501'; end if;
  delete from private.code_tries where user_id = auth.uid() and hour < now() - interval '1 day';
  insert into private.code_tries as c (user_id, hour, n) values (auth.uid(), date_trunc('hour', now()), 1) on conflict (user_id, hour) do update set n = least(c.n + 1, 1000) returning n into k;
  if k > 60 then raise exception 'slow_down' using errcode = 'P0001'; end if;
end $$;
revoke all on function private.new_code(), private.must_lead(uuid), private.name_of(uuid), private.count_try() from public;

-- 내가 속한 팀과 사람, 기다리는 사람을 한 번에 받는다. 이메일은 내보내지 않는다
create function public.team_all() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', private.name_of(auth.uid()),
    'waits', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name) order by w.created_at) from public.team_waits w join public.teams t on t.id = w.team_id where w.user_id = auth.uid()), '[]'),
    'teams', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'personal', t.personal, 'code', t.code, 'gate', t.gate, 'roles', me.roles, 'lead', me.is_admin,
      'men', (select jsonb_agg(jsonb_build_object('id', m.user_id, 'name', private.name_of(m.user_id), 'roles', m.roles, 'lead', m.is_admin) order by m.is_admin desc, m.created_at, m.user_id) from public.team_members m where m.team_id = t.id),
      'asks', case when me.is_admin then coalesce((select jsonb_agg(jsonb_build_object('id', w.user_id, 'name', private.name_of(w.user_id)) order by w.created_at) from public.team_waits w where w.team_id = t.id), '[]') else '[]' end
    ) order by t.personal desc, me.created_at) from public.team_members me join public.teams t on t.id = me.team_id where me.user_id = auth.uid()), '[]')) $$;

create function public.team_make(title text, my_roles text[]) returns uuid language plpgsql security definer set search_path = '' as $$
declare t uuid;
begin
  if auth.uid() is null then raise exception 'login' using errcode = '42501'; end if;
  if trim(coalesce(title, '')) = '' then raise exception 'no_name'; end if;
  if (select count(*) from public.teams where created_by = auth.uid() and not personal) >= 20 then raise exception 'too_many'; end if;
  insert into public.teams (name, created_by, code) values (left(trim(title), 30), auth.uid(), private.new_code()) returning id into t;
  insert into public.team_members (team_id, user_id, roles, is_admin) values (t, auth.uid(), coalesce(my_roles, '{}'), true);
  return t;
end $$;

-- 코드로 팀 찾기. 들어가기 전에 맞는 팀인지 보여 준다
create function public.team_find(c text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare t public.teams;
begin
  perform private.count_try();
  select * into t from public.teams where code = upper(c) and not personal; if not found then return null; end if;
  return jsonb_build_object('id', t.id, 'name', t.name, 'gate', t.gate, 'n', (select count(*) from public.team_members where team_id = t.id),
    'leads', (select jsonb_agg(private.name_of(user_id) order by created_at) from public.team_members where team_id = t.id and is_admin),
    'in', exists (select 1 from public.team_members where team_id = t.id and user_id = auth.uid()), 'wait', exists (select 1 from public.team_waits where team_id = t.id and user_id = auth.uid()));
end $$;
create function public.team_join(c text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare t public.teams;
begin
  perform private.count_try();
  select * into t from public.teams where code = upper(c) and not personal for update; if not found then raise exception 'no_team'; end if;
  if exists (select 1 from public.team_members where team_id = t.id and user_id = auth.uid()) then return jsonb_build_object('id', t.id, 'in', true); end if;
  if (select count(*) from public.team_members where team_id = t.id) >= 200 then raise exception 'full'; end if;
  if t.gate then insert into public.team_waits (team_id, user_id) values (t.id, auth.uid()) on conflict do nothing; return jsonb_build_object('id', t.id, 'in', false); end if;
  delete from public.team_waits where team_id = t.id and user_id = auth.uid(); insert into public.team_members (team_id, user_id) values (t.id, auth.uid()); return jsonb_build_object('id', t.id, 'in', true);
end $$;
create function public.team_unwait(t uuid) returns void language sql security definer set search_path = '' as $$ delete from public.team_waits where team_id = t and user_id = auth.uid() $$;
create function public.team_answer(t uuid, u uuid, ok boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.must_lead(t); delete from public.team_waits where team_id = t and user_id = u;
  if found and ok then insert into public.team_members (team_id, user_id) values (t, u) on conflict do nothing; end if;
end $$;

create function public.team_role(t uuid, u uuid, r text[]) returns void language plpgsql security definer set search_path = '' as $$
begin perform private.must_lead(t); update public.team_members set roles = coalesce(r, '{}') where team_id = t and user_id = u; if not found then raise exception 'gone'; end if; end $$;
create function public.team_lead(t uuid, us uuid[]) returns void language plpgsql security definer set search_path = '' as $$   -- 팀장은 이 사람들이다
begin
  perform private.must_lead(t); if not exists (select 1 from public.team_members where team_id = t and user_id = any (us)) then raise exception 'no_lead'; end if;
  update public.team_members set is_admin = (user_id = any (us)) where team_id = t and is_admin <> (user_id = any (us));
end $$;
create function public.team_kick(t uuid, u uuid) returns void language plpgsql security definer set search_path = '' as $$
begin perform private.must_lead(t); if u = auth.uid() then raise exception 'me'; end if; delete from public.team_members where team_id = t and user_id = u; end $$;
create function public.team_set(t uuid, title text default null, g boolean default null) returns void language plpgsql security definer set search_path = '' as $$
begin perform private.must_lead(t); update public.teams set name = coalesce(nullif(left(trim(title), 30), ''), name), gate = coalesce(g, gate) where id = t; end $$;
create function public.team_code(t uuid) returns text language plpgsql security definer set search_path = '' as $$   -- 새 코드. 전에 보낸 링크로는 더 들어오지 못한다
declare c text; begin perform private.must_lead(t); c := private.new_code(); update public.teams set code = c where id = t; return c; end $$;
create function public.team_leave(t uuid) returns void language plpgsql security definer set search_path = '' as $$   -- 혼자 남은 사람이 나가면 팀과 콘티가 함께 지워진다
declare n integer;
begin
  perform 1 from public.teams where id = t and not personal for update; if not found or not exists (select 1 from public.team_members where team_id = t and user_id = auth.uid()) then raise exception 'gone'; end if;
  select count(*) into n from public.team_members where team_id = t; if n = 1 then delete from public.teams where id = t; return; end if;
  if not exists (select 1 from public.team_members where team_id = t and user_id <> auth.uid() and is_admin) then raise exception 'hand_over'; end if;
  delete from public.team_members where team_id = t and user_id = auth.uid();
end $$;

-- 팀에 공개하고 거두기
create function public.conti_open(t uuid, c text, yes boolean) returns void language plpgsql security definer set search_path = '' as $$
declare r text[];
begin
  select m.roles into r from public.team_members m join public.teams x on x.id = m.team_id and not x.personal where m.team_id = t and m.user_id = auth.uid();
  if r is null or not ('leader' = any (r) or ('master' = any (r) and not exists (select 1 from public.team_members where team_id = t and 'leader' = any (roles)))) then raise exception 'not_leader' using errcode = '42501'; end if;
  if yes then
    if not exists (select 1 from public.contis where team_id = t and id = c and deleted_at is null) then raise exception 'gone'; end if;
    insert into public.conti_opens (team_id, id, opened_by) values (t, c, auth.uid()) on conflict do nothing;
  else delete from public.conti_opens where team_id = t and id = c; end if;
end $$;

create function public.conti_ok(t uuid, c text, s jsonb) returns void language plpgsql security definer set search_path = '' as $$   -- 확인했어요. s는 그때 본 곡들의 모습
begin
  if not exists (select 1 from public.team_members where team_id = t and user_id = auth.uid()) or not private.conti_shown(t, c) then raise exception 'gone' using errcode = '42501'; end if;
  insert into public.conti_seen (team_id, id, user_id, songs) values (t, c, auth.uid(), s) on conflict (team_id, id, user_id) do update set songs = excluded.songs, seen_at = now();
end $$;

revoke all on function public.team_all(), public.team_make(text, text[]), public.team_find(text), public.team_join(text), public.team_unwait(uuid), public.team_answer(uuid, uuid, boolean), public.team_role(uuid, uuid, text[]), public.team_lead(uuid, uuid[]), public.team_kick(uuid, uuid), public.team_set(uuid, text, boolean), public.team_code(uuid), public.team_leave(uuid), public.conti_open(uuid, text, boolean), public.conti_ok(uuid, text, jsonb) from public, anon;
grant execute on function public.team_all(), public.team_make(text, text[]), public.team_find(text), public.team_join(text), public.team_unwait(uuid), public.team_answer(uuid, uuid, boolean), public.team_role(uuid, uuid, text[]), public.team_lead(uuid, uuid[]), public.team_kick(uuid, uuid), public.team_set(uuid, text, boolean), public.team_code(uuid), public.team_leave(uuid), public.conti_open(uuid, text, boolean), public.conti_ok(uuid, text, jsonb) to authenticated;
notify pgrst, 'reload schema';

commit;
