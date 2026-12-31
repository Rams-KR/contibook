-- 워십 노트 5단계: AI 표지의 하루 장수 세기
-- 그림은 Cloudflare의 worker.js가 그린다. 그리기 전에 cover_take로 한 장을 잡고, 그리지 못했으면 cover_back으로 돌려준다.
-- 켜고 끄기, 장수, 모델, 크기는 모두 private.cover_conf 한 줄에 있다. 값을 바꾸면 다시 올리지 않아도 바로 바뀐다.
--   모두에게 켜기:      update private.cover_conf set open = true;
--   몇 사람에게만 켜기: update private.cover_conf set testers = array['사용자 id']::uuid[];
--   장수 바꾸기:        update private.cover_conf set per_person = 10, per_day = 50;
--   모델 바꾸기:        update private.cover_conf set model = '@cf/black-forest-labs/flux-2-klein-4b';
-- per_day는 앱 전체의 하루 장수다. Cloudflare 무료 몫(하루 1만 뉴런, 한 장 약 166)을 넘지 않게 둔다.
begin;

create table private.cover_conf (
  one boolean primary key default true check (one),
  open boolean not null default false,
  testers uuid[] not null default '{}',
  per_person smallint not null default 10 check (per_person between 0 and 200),
  per_day smallint not null default 50 check (per_day between 0 and 5000),
  model text not null default '@cf/black-forest-labs/flux-2-klein-4b' check (model like '@cf/%'),
  w smallint not null default 1088 check (w between 256 and 1920),
  h smallint not null default 1536 check (h between 256 and 1920)
);
insert into private.cover_conf default values;

create table private.cover_days (   -- 사람마다 하루 몇 장(한국 날짜)
  user_id uuid not null references auth.users on delete cascade,
  day date not null,
  n smallint not null default 0,
  backs smallint not null default 0,
  primary key (user_id, day)
);
create table private.cover_total (day date primary key, n integer not null default 0);   -- 앱 전체. Cloudflare 몫이 다시 차는 때(오전 9시, UTC 자정)에 맞춘다
alter table private.cover_conf enable row level security;
alter table private.cover_days enable row level security;
alter table private.cover_total enable row level security;
revoke all on private.cover_conf, private.cover_days, private.cover_total from public, anon, authenticated;

-- 이 사람에게 켜져 있는지, 오늘 몇 장 남았는지
create function public.cover_state() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when auth.uid() is not null and (c.open or auth.uid() = any (c.testers)) then jsonb_build_object('on', true, 'per', c.per_person,
    'left', greatest(0, least(c.per_person - coalesce((select d.n from private.cover_days d where d.user_id = auth.uid() and d.day = (now() at time zone 'Asia/Seoul')::date), 0),
                              c.per_day - coalesce((select t.n from private.cover_total t where t.day = (now() at time zone 'UTC')::date), 0)))) else jsonb_build_object('on', false) end
  from private.cover_conf c;
$$;

create function public.cover_take() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); c private.cover_conf; mine smallint; kst date := (now() at time zone 'Asia/Seoul')::date; utc date := (now() at time zone 'UTC')::date;
begin
  if me is null then raise exception 'login' using errcode = '42501'; end if;
  select * into c from private.cover_conf;
  if not (c.open or me = any (c.testers)) then return jsonb_build_object('ok', false, 'why', 'off'); end if;
  insert into private.cover_days (user_id, day) values (me, kst) on conflict do nothing;
  update private.cover_days set n = n + 1 where user_id = me and day = kst and n < c.per_person returning n into mine;
  if mine is null then return jsonb_build_object('ok', false, 'why', 'mine'); end if;
  insert into private.cover_total (day) values (utc) on conflict do nothing;
  update private.cover_total set n = n + 1 where day = utc and n < c.per_day;
  if not found then update private.cover_days set n = n - 1 where user_id = me and day = kst; return jsonb_build_object('ok', false, 'why', 'all'); end if;
  return jsonb_build_object('ok', true, 'left', c.per_person - mine, 'model', c.model, 'w', c.w, 'h', c.h);
end $$;

-- 그리지 못했을 때 한 장 돌려준다. 앱을 거치지 않고 불러 장수를 늘리지 못하게 하루 세 번까지만
create function public.cover_back() returns void
language plpgsql security definer set search_path = '' as $$
begin
  update private.cover_days set n = n - 1, backs = backs + 1 where user_id = auth.uid() and day = (now() at time zone 'Asia/Seoul')::date and n > 0 and backs < 3;
  if found then update private.cover_total set n = n - 1 where day = (now() at time zone 'UTC')::date and n > 0; end if;
end $$;
revoke all on function public.cover_state(), public.cover_take(), public.cover_back() from public, anon;
grant execute on function public.cover_state(), public.cover_take(), public.cover_back() to authenticated;

commit;
