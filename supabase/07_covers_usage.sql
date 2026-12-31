-- 워십 노트 7단계: 그림 모델을 FLUX.2 klein 4B로 되돌리고(하람님 결정 2026-12-31), 오늘 쓴 장수를 알려 준다.
-- used: 내가 오늘 쓴 장수(한국 시간 0시에 다시 채워짐), all: 앱 전체에 남은 장수(한국 시간 오전 9시에 다시 채워짐)
begin;

alter table private.cover_conf alter column model set default '@cf/black-forest-labs/flux-2-klein-4b', alter column per_person set default 10, alter column per_day set default 50, alter column w set default 1088, alter column h set default 1536;
update private.cover_conf set model = '@cf/black-forest-labs/flux-2-klein-4b', per_person = 10, per_day = 50, w = 1088, h = 1536;

create or replace function public.cover_state() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when auth.uid() is not null and (c.open or auth.uid() = any (c.testers)) then jsonb_build_object('on', true, 'per', c.per_person, 'used', u.n, 'all', greatest(0, c.per_day - t.n), 'left', greatest(0, least(c.per_person - u.n, c.per_day - t.n))) else jsonb_build_object('on', false) end
  from private.cover_conf c,
    lateral (select coalesce((select d.n from private.cover_days d where d.user_id = auth.uid() and d.day = (now() at time zone 'Asia/Seoul')::date), 0) as n) u,
    lateral (select coalesce((select d.n from private.cover_total d where d.day = (now() at time zone 'UTC')::date), 0) as n) t;
$$;

commit;
