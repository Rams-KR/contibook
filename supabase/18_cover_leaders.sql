-- 워십 노트 18단계: AI 표지는 찬양 인도자에게만 연다(하람님 결정 2027-01-02). 08 다음에 넣는다.
-- 어느 팀에서든 인도자 역할을 맡고 있으면 쓸 수 있다. 내 공간에서도 쓴다.
-- "내 공간"은 누구나 인도자로 되어 있으므로 세지 않는다. 승인된 팀의 역할만 본다.
-- 역할과 상관없이 열어 주기: update private.cover_conf set testers = testers || '사용자 id'::uuid;   모두에게 열기: set open = true;   모두 멈추기: set per_day = 0;
begin;

create function private.cover_ok(u uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select u is not null and (exists (select 1 from private.cover_conf c where c.open or u = any (c.testers))
    or exists (select 1 from public.team_members m join public.teams t on t.id = m.team_id where m.user_id = u and not t.personal and 'leader' = any (m.roles)));
$$;
revoke all on function private.cover_ok(uuid) from public, anon, authenticated;

create or replace function public.cover_state() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when private.cover_ok(auth.uid()) then jsonb_build_object('on', true, 'per', c.per_person, 'used', u.n, 'all', greatest(0, c.per_day - t.n), 'left', greatest(0, least(c.per_person - u.n, c.per_day - t.n))) else jsonb_build_object('on', false, 'why', 'role') end
  from private.cover_conf c,
    lateral (select coalesce((select d.n from private.cover_days d where d.user_id = auth.uid() and d.day = (now() at time zone 'Asia/Seoul')::date), 0) as n) u,
    lateral (select coalesce((select d.n from private.cover_total d where d.day = (now() at time zone 'UTC')::date), 0) as n) t;
$$;

create or replace function public.cover_take() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); c private.cover_conf; mine smallint; kst date := (now() at time zone 'Asia/Seoul')::date; utc date := (now() at time zone 'UTC')::date;
begin
  if me is null then raise exception 'login' using errcode = '42501'; end if;
  select * into c from private.cover_conf;
  if not private.cover_ok(me) then return jsonb_build_object('ok', false, 'why', 'off'); end if;
  insert into private.cover_days (user_id, day) values (me, kst) on conflict do nothing;
  update private.cover_days set n = n + 1 where user_id = me and day = kst and n < c.per_person returning n into mine;
  if mine is null then return jsonb_build_object('ok', false, 'why', 'mine'); end if;
  insert into private.cover_total (day) values (utc) on conflict do nothing;
  update private.cover_total set n = n + 1 where day = utc and n < c.per_day;
  if not found then update private.cover_days set n = n - 1 where user_id = me and day = kst; return jsonb_build_object('ok', false, 'why', 'all'); end if;
  return jsonb_build_object('ok', true, 'left', c.per_person - mine, 'model', c.model, 'w', c.w, 'h', c.h);
end $$;

update private.cover_conf set open = false;

commit;
