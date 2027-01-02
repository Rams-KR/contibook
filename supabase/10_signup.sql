-- 워십 노트 10단계: 가입할 때 실명과 동의 받기
-- 아직 본 서버에 실행하지 않았다(2027-01-02). 지금은 이 컴퓨터의 연습용 서버(lab/local)에만 들어 있다. 08, 09 다음에 넣는다.
--
-- 규칙
--   처음 가입한 사람은 이름을 적고 동의해야 앱에 들어간다. 이름만 받는다. 교회, 부서, 직분은 받지 않는다.
--   동의하지 않은 사람은 팀을 만들거나, 들어가겠다고 알리거나, 팀원이 될 수 없다. 화면만이 아니라 서버에서 막는다.
--   이것을 넣기 전에 가입한 사람은 내 공간을 전처럼 쓴다. 팀을 만들거나 들어갈 때 한 번만 동의를 받는다.
--   들이는 일은 팀장이 한다(08의 team_answer). 승인 전에는 팀원이 아니므로 팀의 콘티와 악보를 읽지 못한다.
begin;

alter table public.profiles
  add column agreed_at timestamptz,                       -- 이름을 쓰는 데 동의한 때. 본인도 바로 고치지 못하고 sign_up으로만 적힌다
  add column agreed_ver text,                             -- 그때 본 동의 글의 판
  add column early boolean not null default false;        -- 이것을 넣기 전에 가입한 사람
update public.profiles set early = true;

create function public.sign_up(n text, v text) returns void language plpgsql security definer set search_path = '' as $$
declare k text := left(regexp_replace(trim(coalesce(n, '')), '\s+', ' ', 'g'), 20);
begin
  if auth.uid() is null then raise exception 'login' using errcode = '42501'; end if;
  if length(k) < 2 then raise exception 'no_real_name'; end if;
  if coalesce(v, '') !~ '^[0-9-]{10}$' then raise exception 'agree'; end if;
  update public.profiles set name = k, agreed_at = coalesce(agreed_at, now()), agreed_ver = coalesce(agreed_ver, v) where id = auth.uid();
end $$;

-- 내 공간은 가입하는 순간 저절로 생기므로 막지 않는다
create function private.must_agree() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.teams where id = new.team_id and not personal) and not exists (select 1 from public.profiles where id = new.user_id and agreed_at is not null) then raise exception 'agree'; end if;
  return new;
end $$;
revoke all on function private.must_agree() from public;
create trigger must_agree before insert on public.team_waits for each row execute function private.must_agree();
create trigger must_agree before insert on public.team_members for each row execute function private.must_agree();

-- team_all에 동의했는지(agreed)와 가입 화면을 보여 줄지(ask)를 더한다. 본래 함수는 안쪽으로 옮기고 그대로 쓴다
alter function public.team_all() set schema private;
revoke all on function private.team_all() from public, anon, authenticated;
create function public.team_all() returns jsonb language sql stable security definer set search_path = '' as $$
  select private.team_all() || coalesce((select jsonb_build_object('agreed', p.agreed_at is not null, 'ask', p.agreed_at is null and not p.early) from public.profiles p where p.id = auth.uid()), '{}') $$;

revoke all on function public.team_all(), public.sign_up(text, text) from public, anon;
grant execute on function public.team_all(), public.sign_up(text, text) to authenticated;
notify pgrst, 'reload schema';

commit;
