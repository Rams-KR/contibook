-- 워십 노트 3단계: 분석 결과 함께 쓰기
-- 누가 한 번 판독한 유튜브 영상의 키와 템포를 모아, 다른 사람이 같은 영상을 넣으면 바로 채워 준다.
-- 남기는 것은 영상 id, 키, 템포, 박자, 어떻게 알았는지뿐이다. 누가 했는지는 남기지 않는다.
-- voter는 한 사람이 같은 영상에 두 번 세어지지 않게 하는 되돌릴 수 없는 값이다. 영상마다 달라 한 사람의 기록을 이어 볼 수 없다.
-- 표는 바깥에 열지 않는 private에 두고, 로그인한 사람이 아래 두 함수로만 읽고 쓴다.
begin;

create table private.reading_salt (one boolean primary key default true check (one), v text not null default gen_random_uuid()::text || gen_random_uuid()::text);
insert into private.reading_salt default values;

create table private.readings (
  video_id text not null check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  voter text not null,
  key text not null check (key ~ '^[A-G][#b]?m?$'),
  bpm smallint check (bpm between 30 and 260),
  meter text not null default '' check (meter in ('', '4/4', '3/4', '6/8', '2/4', '12/8')),
  how text not null check (how in ('hand', 'ear', 'weak', 'mic')),   -- 손으로 바로잡음, 영상 소리로 판독, 헷갈린 판독, 마이크로 판독
  weight smallint not null,
  updated_at timestamptz not null default now(),
  primary key (video_id, voter)
);
alter table private.reading_salt enable row level security;
alter table private.readings enable row level security;
revoke all on private.reading_salt, private.readings from public, anon, authenticated;

create function public.reading_put(vid text, k text, b integer, m text, how text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); who text; w smallint := case how when 'hand' then 3 when 'ear' then 2 else 1 end;
begin
  if me is null then raise exception 'login' using errcode = '42501'; end if;
  select left(encode(sha256(convert_to(me::text || vid || s.v, 'UTF8')), 'hex'), 32) into who from private.reading_salt s;
  insert into private.readings as r (video_id, voter, key, bpm, meter, how, weight) values (vid, who, k, b, coalesce(m, ''), how, w)
  on conflict (video_id, voter) do update set key = excluded.key, bpm = coalesce(excluded.bpm, r.bpm), meter = coalesce(nullif(excluded.meter, ''), r.meter), how = excluded.how, weight = excluded.weight, updated_at = now()
  where excluded.weight >= r.weight; -- 손으로 바로잡은 값을 뒤에 들은 값이 덮지 않는다
end $$;

-- 영상마다 가장 믿을 만한 값 하나. 무게를 더해 큰 쪽, 같으면 나중 것. 템포는 2 안쪽이면 같은 것으로 본다
create function public.reading_get(vids text[]) returns table (video_id text, key text, bpm smallint, meter text, people integer, agree integer)
language sql stable security definer set search_path = '' as $$
  with v as (select r.* from private.readings r where auth.uid() is not null and r.video_id = any (vids[1:60])),
  k as (select distinct on (x.video_id) x.video_id, x.key, x.n from (select v.video_id, v.key, sum(v.weight) w, count(*)::integer n, max(v.updated_at) t from v group by 1, 2) x order by x.video_id, x.w desc, x.t desc),
  b as (select distinct on (a.video_id) a.video_id, a.bpm, a.meter from v a cross join lateral (select sum(c.weight) w from v c where c.video_id = a.video_id and abs(c.bpm - a.bpm) <= 2) s where a.bpm is not null order by a.video_id, s.w desc, a.weight desc, a.updated_at desc)
  select k.video_id, k.key, b.bpm, coalesce(b.meter, ''), (select count(*)::integer from v where v.video_id = k.video_id), k.n from k left join b using (video_id);
$$;
revoke all on function public.reading_put(text, text, integer, text, text), public.reading_get(text[]) from public, anon;
grant execute on function public.reading_put(text, text, integer, text, text), public.reading_get(text[]) to authenticated;

commit;
