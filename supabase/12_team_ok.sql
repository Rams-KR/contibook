-- 워십 노트 12단계: 새 팀은 마스터 관리자가 승인해야 열린다
-- 아직 본 서버에 실행하지 않았다(2027-01-02). 지금은 이 컴퓨터의 연습용 서버(lab/local)에만 들어 있다. 11 다음에 넣는다.
--
-- 규칙(하람님 2027-01-02). 승인은 두 단계다
--   새 팀: 만들겠다고 신청하면 마스터 관리자가 승인한다. 승인하면 팀이 생기고 신청한 사람이 팀장이 된다.
--   팀원: 전과 같이 팀 코드로 신청하고 그 팀의 팀장이나 마스터 관리자가 승인한다(08, 11).
--   승인 전에는 팀 자체가 없다. 신청만 private.team_asks에 적어 두므로 코드도, 콘티를 넣을 곳도, 부를 사람도 없다.
--   마스터 관리자가 만드는 팀은 바로 열린다. 이미 있던 팀은 그대로 쓴다. 알림은 보내지 않는다.
begin;

create table private.team_asks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  title text not null check (length(title) between 1 and 30),
  roles text[] not null default '{}' check (roles <@ array['leader', 'master', 'session']),
  created_at timestamptz not null default now()
);
create index team_asks_user on private.team_asks (user_id);
alter table private.team_asks enable row level security;
revoke all on private.team_asks from public, anon, authenticated;

-- 팀을 실제로 만드는 곳은 여기 하나다. 앱에서 바로 부를 수 없다
create function private.team_open(u uuid, title text, my_roles text[]) returns uuid language plpgsql security definer set search_path = '' as $$
declare t uuid;
begin
  insert into public.teams (name, created_by, code) values (title, u, private.new_code()) returning id into t;
  insert into public.team_members (team_id, user_id, roles, is_admin) values (t, u, coalesce(my_roles, '{}'), true);
  return t;
end $$;
revoke all on function private.team_open(uuid, text, text[]) from public;

-- 08의 team_make는 팀을 바로 만들었다. 이제는 신청만 적는다. in: 바로 열렸는가
drop function public.team_make(text, text[]);
create function public.team_make(title text, my_roles text[]) returns jsonb language plpgsql security definer set search_path = '' as $$
declare k text := left(trim(coalesce(title, '')), 30); a uuid;
begin
  if auth.uid() is null then raise exception 'login' using errcode = '42501'; end if;
  perform 1 from public.profiles where id = auth.uid() and agreed_at is not null for update; if not found then raise exception 'agree'; end if; -- 한 사람이 한꺼번에 여러 번 눌러도 차례로 센다
  if k = '' then raise exception 'no_name'; end if;
  if (select count(*) from public.teams where created_by = auth.uid() and not personal) >= 20 then raise exception 'too_many'; end if;
  if private.is_master() then return jsonb_build_object('id', private.team_open(auth.uid(), k, my_roles), 'in', true); end if;
  if (select count(*) from private.team_asks where user_id = auth.uid()) >= 3 then raise exception 'too_many_asks'; end if;
  insert into private.team_asks (user_id, title, roles) values (auth.uid(), k, coalesce(my_roles, '{}')) returning id into a;
  return jsonb_build_object('id', a, 'in', false);
end $$;
create function public.team_unask(a uuid) returns void language sql security definer set search_path = '' as $$ delete from private.team_asks where id = a and user_id = auth.uid() $$;

create function public.master_answer(a uuid, ok boolean) returns uuid language plpgsql security definer set search_path = '' as $$
declare r private.team_asks;
begin
  perform private.must_master(); delete from private.team_asks where id = a returning * into r; if not found then raise exception 'gone'; end if; -- 지운 사람만 팀을 만들므로 두 번 눌러도 팀은 하나다
  return case when ok then private.team_open(r.user_id, r.title, r.roles) end;
end $$;

-- 11의 것에 기다리는 새 팀(news)을 더한다
alter function public.master_all() set schema private;
revoke all on function private.master_all() from public, anon, authenticated;
create function public.master_all() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.must_master();
  return private.master_all() || jsonb_build_object('news', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.title, 'by', private.name_of(a.user_id), 'roles', a.roles) order by a.created_at) from private.team_asks a), '[]'));
end $$;

-- news: 내가 신청하고 승인을 기다리는 새 팀, own: 내 공간에 만들어 둔 콘티 수
create or replace function public.team_all() returns jsonb language sql stable security definer set search_path = '' as $$
  select private.team_all() || coalesce((select jsonb_build_object('agreed', p.agreed_at is not null, 'ask', p.agreed_at is null and not p.early) from public.profiles p where p.id = auth.uid()), '{}')
    || jsonb_build_object('boss', private.is_master(), 'bosses', coalesce((select jsonb_agg(b.user_id) from private.masters b where exists (select 1 from public.team_members m join public.team_members me using (team_id) join public.teams t on t.id = m.team_id where m.user_id = b.user_id and me.user_id = auth.uid() and not t.personal)), '[]'))
    || jsonb_build_object('news', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.title) order by a.created_at) from private.team_asks a where a.user_id = auth.uid()), '[]'),
      'own', (select count(*) from public.contis c join public.teams t on t.id = c.team_id where t.personal and t.created_by = auth.uid() and c.deleted_at is null)) $$;

revoke all on function public.team_make(text, text[]), public.team_unask(uuid), public.master_answer(uuid, boolean), public.master_all() from public, anon;
grant execute on function public.team_make(text, text[]), public.team_unask(uuid), public.master_answer(uuid, boolean), public.master_all() to authenticated;
notify pgrst, 'reload schema';

commit;
