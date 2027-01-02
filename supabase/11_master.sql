-- 워십 노트 11단계: 마스터 관리자
-- 아직 본 서버에 실행하지 않았다(2027-01-02). 지금은 이 컴퓨터의 연습용 서버(lab/local)에만 들어 있다. 10 다음에 넣는다.
--
-- 규칙(하람님 2027-01-02)
--   가입 신청은 그 팀의 팀장이나 마스터 관리자가 승인한다. 마스터 관리자에게 알림은 따로 가지 않는다.
--   마스터 관리자는 코드와 승인 없이 어느 팀에나 들어갈 수 있다. 들어가면 밴드 마스터 역할의 팀원이 되고, 팀원 목록에 "관리자"로 보인다. 몰래 보는 길은 없다.
--   누가 마스터 관리자인지는 private.masters에만 있다. 앱에서는 아무도 읽거나 고치지 못하고, Supabase의 SQL Editor에서만 넣는다:
--     insert into private.masters select id from auth.users where email = '하람님 구글 계정';
begin;

create table private.masters (user_id uuid primary key references auth.users on delete cascade);
alter table private.masters enable row level security;
revoke all on private.masters from public, anon, authenticated;
create function private.is_master() returns boolean language sql stable security definer set search_path = '' as
  $$ select exists (select 1 from private.masters where user_id = auth.uid()) $$;
create function private.must_master() returns void language plpgsql security definer set search_path = '' as
  $$ begin if not private.is_master() then raise exception 'not_master' using errcode = '42501'; end if; end $$;
revoke all on function private.is_master(), private.must_master() from public;

-- 08의 것과 같고, 마스터 관리자도 답할 수 있다
create or replace function public.team_answer(t uuid, u uuid, ok boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if private.is_master() then perform 1 from public.teams where id = t and not personal for update; else perform private.must_lead(t); end if;
  delete from public.team_waits where team_id = t and user_id = u;
  if found and ok then insert into public.team_members (team_id, user_id) values (t, u) on conflict do nothing; end if;
end $$;

-- 모든 팀과 기다리는 신청. 혼자 쓰는 내 공간은 나오지 않는다
create function public.master_all() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.must_master();
  return jsonb_build_object(
    'asks', coalesce((select jsonb_agg(jsonb_build_object('t', w.team_id, 'team', t.name, 'id', w.user_id, 'name', private.name_of(w.user_id)) order by w.created_at) from public.team_waits w join public.teams t on t.id = w.team_id), '[]'),
    'teams', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'n', (select count(*) from public.team_members m where m.team_id = t.id),
      'leads', coalesce((select jsonb_agg(private.name_of(m.user_id) order by m.created_at) from public.team_members m where m.team_id = t.id and m.is_admin), '[]'),
      'in', exists (select 1 from public.team_members m where m.team_id = t.id and m.user_id = auth.uid())) order by t.name, t.created_at) from public.teams t where not t.personal), '[]'));
end $$;
create function public.master_enter(t uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.must_master(); perform 1 from public.teams where id = t and not personal for update; if not found then raise exception 'gone'; end if;
  delete from public.team_waits where team_id = t and user_id = auth.uid();
  insert into public.team_members (team_id, user_id, roles) values (t, auth.uid(), '{master}') on conflict do nothing;
end $$;

-- boss: 내가 마스터 관리자인가, bosses: 내 팀에 들어와 있는 마스터 관리자(이름 옆에 표시한다)
create or replace function public.team_all() returns jsonb language sql stable security definer set search_path = '' as $$
  select private.team_all() || coalesce((select jsonb_build_object('agreed', p.agreed_at is not null, 'ask', p.agreed_at is null and not p.early) from public.profiles p where p.id = auth.uid()), '{}')
    || jsonb_build_object('boss', private.is_master(), 'bosses', coalesce((select jsonb_agg(b.user_id) from private.masters b where exists (select 1 from public.team_members m join public.team_members me using (team_id) join public.teams t on t.id = m.team_id where m.user_id = b.user_id and me.user_id = auth.uid() and not t.personal)), '[]')) $$;

revoke all on function public.master_all(), public.master_enter(uuid) from public, anon;
grant execute on function public.master_all(), public.master_enter(uuid) to authenticated;
notify pgrst, 'reload schema';

commit;
