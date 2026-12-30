-- 워십 노트 1단계: 로그인 + 내 공간 저장
-- Supabase 대시보드의 SQL Editor에 통째로 붙여 넣고 한 번 실행한다. 중간에 틀리면 전부 되돌려진다.
-- 콘티는 사람이 아니라 팀에 속한다. 지금은 계정마다 '내 공간' 팀 하나만 저절로 생긴다.
-- 팀 초대, 상태(공유·완성), 수정 기록, 곡 보관함(songs)은 다음 단계에서 표를 더한다.
begin;

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null default '',
  last_role text not null default 'leader' check (last_role in ('leader', 'master', 'session')), -- 마지막에 본 화면. 권한 검사에는 쓰지 않는다
  created_at timestamptz not null default now()
);

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  personal boolean not null default false,
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);

create table public.team_members (
  team_id uuid not null references public.teams on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  roles text[] not null default '{session}' check (cardinality(roles) > 0 and roles <@ array['leader', 'master', 'session']),
  is_admin boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (team_id, user_id)
);
create index on public.team_members (user_id);

create table public.contis (
  team_id uuid not null references public.teams on delete cascade,
  id text not null check (id ~ '^[a-z0-9]{4,40}$'),   -- 앱이 만든 콘티 id를 그대로 쓴다
  date date,                                          -- date, service, title은 목록에 보이려고 본문에서 꺼내 둔 것
  service text not null default '',
  title text not null default '',
  body jsonb not null,                                -- 콘티 한 벌(곡, 송폼, 키, 표지). 이미지는 id만 들어 있다
  version integer not null default 1,                 -- 저장할 때마다 1씩 오른다. 받은 판과 다르면 덮어쓰지 않는다
  created_by uuid default auth.uid() references auth.users on delete set null,
  updated_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,                             -- 휴지통
  primary key (team_id, id)
);

-- 권한을 묻는 도우미. 표의 규칙이 자기 표를 다시 읽어 맴돌지 않게 따로 둔다
create schema private;
grant usage on schema private to authenticated;
create function private.my_teams() returns setof uuid language sql stable security definer set search_path = '' as
  $$ select team_id from public.team_members where user_id = (select auth.uid()) $$;
create function private.my_edit_teams() returns setof uuid language sql stable security definer set search_path = '' as
  $$ select team_id from public.team_members where user_id = (select auth.uid()) and roles && array['leader', 'master'] $$;
revoke all on function private.my_teams(), private.my_edit_teams() from public;
grant execute on function private.my_teams(), private.my_edit_teams() to authenticated;

-- 계정이 생기면 '내 공간'을 만들어 준다
create function private.on_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
declare t uuid;
begin
  insert into public.profiles (id) values (new.id);
  insert into public.teams (name, personal, created_by) values ('내 공간', true, new.id) returning id into t;
  insert into public.team_members (team_id, user_id, roles, is_admin) values (t, new.id, '{leader}', true);
  return new;
end $$;
revoke all on function private.on_new_user() from public;
create trigger on_new_user after insert on auth.users for each row execute function private.on_new_user();

-- 판 번호와 고친 사람은 화면이 아니라 서버가 적는다
create function private.stamp_conti() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then new.version := 1; new.created_by := auth.uid(); new.created_at := now();
  else new.version := old.version + 1; new.created_by := old.created_by; new.created_at := old.created_at; new.team_id := old.team_id; new.id := old.id; end if;
  new.updated_by := auth.uid(); new.updated_at := now();
  return new;
end $$;
create trigger stamp_conti before insert or update on public.contis for each row execute function private.stamp_conti();

-- 로그인하지 않으면 아무것도 못 한다. 로그인해도 아래에 적은 것만 된다
alter table public.profiles enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.contis enable row level security;
revoke all on public.profiles, public.teams, public.team_members, public.contis from anon, authenticated;
grant select on public.profiles, public.teams, public.team_members to authenticated;
grant update (name, last_role) on public.profiles to authenticated;
grant select, insert, update on public.contis to authenticated;

create policy "내 정보 보기" on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy "내 정보 고치기" on public.profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy "내 팀 보기" on public.teams for select to authenticated using (id in (select private.my_teams()));
create policy "우리 팀 사람 보기" on public.team_members for select to authenticated using (team_id in (select private.my_teams()));
create policy "콘티 보기" on public.contis for select to authenticated using (team_id in (select private.my_teams()));
create policy "콘티 만들기" on public.contis for insert to authenticated with check (team_id in (select private.my_edit_teams()));
create policy "콘티 고치기" on public.contis for update to authenticated using (team_id in (select private.my_edit_teams())) with check (team_id in (select private.my_edit_teams()));

-- 악보 파일: 비공개. 첫 폴더 이름이 내 팀 id일 때만 보고 올린다
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('sheets', 'sheets', false, 10485760, array['image/webp', 'image/png', 'image/jpeg']);
create policy "악보 파일 보기" on storage.objects for select to authenticated
  using (bucket_id = 'sheets' and (storage.foldername(name))[1] in (select t::text from private.my_teams() t));
create policy "악보 파일 올리기" on storage.objects for insert to authenticated
  with check (bucket_id = 'sheets' and (storage.foldername(name))[1] in (select t::text from private.my_edit_teams() t));
create policy "악보 파일 지우기" on storage.objects for delete to authenticated
  using (bucket_id = 'sheets' and (storage.foldername(name))[1] in (select t::text from private.my_edit_teams() t));

commit;
