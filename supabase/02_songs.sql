-- 워십 노트 2단계: 내 악보함(곡 보관함)
-- 01_my_space.sql을 실행한 프로젝트의 SQL Editor에서 한 번 실행한다. 이미 있는 콘티와 악보는 건드리지 않는다.
-- 악보 그림은 콘티와 같은 저장소(sheets)를 함께 쓴다. 곡마다 언제 어떤 키로 불렀는지와 그때의 악보, 송폼은 body에 모은다.
begin;

create table public.songs (
  team_id uuid not null references public.teams on delete cascade,
  id text not null check (id ~ '^[a-z0-9]{4,40}$'),   -- 곡 이름에서 만든다. 두 기기에서 같은 곡을 넣어도 한 줄이 된다
  title text not null default '',
  body jsonb not null,
  version integer not null default 1,
  created_by uuid default auth.uid() references auth.users on delete set null,
  updated_by uuid default auth.uid() references auth.users on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (team_id, id)
);
create trigger stamp_song before insert or update on public.songs for each row execute function private.stamp_conti();

alter table public.songs enable row level security;
revoke all on public.songs from anon, authenticated;
grant select, insert, update on public.songs to authenticated;
create policy "곡 보기" on public.songs for select to authenticated using (team_id in (select private.my_teams()));
create policy "곡 넣기" on public.songs for insert to authenticated with check (team_id in (select private.my_edit_teams()));
create policy "곡 고치기" on public.songs for update to authenticated using (team_id in (select private.my_edit_teams())) with check (team_id in (select private.my_edit_teams()));

commit;
