-- 워십 노트 17단계: 로테이션(누가 언제 어느 파트에 서는지)
-- 아직 본 서버에 실행하지 않았다(2027-01-02). 지금은 이 컴퓨터의 연습용 서버(lab/local)에만 들어 있다. 16 다음에 넣는다. push 함수도 함께 다시 배포한다.
--
-- 규칙(하람님 2027-01-02)
--   표를 짜고 고치는 것은 팀장만 한다. 팀원은 팀장이 알린 날부터 표 전체를 보고, 자기 자리만 다른 사람에게 부탁할 수 있다.
--   부탁받은 사람이 수락하면 바로 바뀐다. 팀장의 승인은 받지 않고 알림만 간다.
--   콘티 확인과 공유 알림은 그 날짜에 서는 사람에게만 간다. 그 날짜의 로테이션이 없으면 전처럼 모두에게 간다. 밴드 마스터는 편곡을 해야 하므로 늘 알림을 받는다.
--   포지션(누가 어느 파트를 맡는지)은 팀장만 정하고 팀장만 본다. 한 사람이 여러 파트를 맡아도 되고, 달이 바뀌어도 그대로 남는다. 표에 넣을 때 여기서 끌어다 놓는다.
--   가입하지 않은 사람은 이름만 적는다. 주일 말고 다른 예배와 행사도 날짜마다 더한다. 인도자는 표에 넣지 않는다.
-- 표는 앱에서 바로 읽지 못하고 아래 함수로만 읽고 쓴다.
begin;

create table private.rota_parts (   -- 파트. 팀마다 팀장이 정한다
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams on delete cascade,
  name text not null check (length(name) between 1 and 20),
  pos smallint not null default 0,
  gone boolean not null default false   -- 뺀 파트. 지난 표에는 그대로 보인다
);
create index rota_parts_team on private.rota_parts (team_id);
create table private.rota_crew (   -- 포지션: 이 파트를 맡는 사람. 달과 상관없이 남는다
  id bigint primary key generated always as identity,
  part_id uuid not null references private.rota_parts on delete cascade,
  user_id uuid references auth.users on delete cascade,
  name text check (length(name) between 1 and 20),   -- 가입하지 않은 사람
  check ((user_id is null) <> (name is null)),
  unique (part_id, user_id),
  unique (part_id, name)
);
create table private.rota_days (   -- 예배나 행사 하루
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams on delete cascade,
  date date not null,
  name text not null check (length(name) between 1 and 30),
  told text[],   -- 마지막으로 알린 때의 배정('사람:파트'). 비어 있으면(null) 아직 팀장만 본다
  unique (team_id, date, name)
);
create table private.rota_slots (
  id uuid primary key default gen_random_uuid(),
  day_id uuid not null references private.rota_days on delete cascade,
  part_id uuid not null references private.rota_parts on delete cascade,
  user_id uuid references auth.users on delete cascade,
  name text check (length(name) between 1 and 20),   -- 가입하지 않은 사람
  seq bigint generated always as identity,
  check ((user_id is null) <> (name is null)),
  unique (day_id, part_id, user_id)
);
create index rota_slots_user on private.rota_slots (user_id);
create table private.rota_swaps (   -- 교체 부탁
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams on delete cascade,
  slot_id uuid references private.rota_slots on delete set null,   -- 팀장이 그 자리를 바꾸면 비고, 기다리던 부탁은 없어진 것으로 본다
  day_id uuid not null references private.rota_days on delete cascade,
  part_id uuid not null references private.rota_parts on delete cascade,
  by_id uuid not null references auth.users on delete cascade,
  to_id uuid not null references auth.users on delete cascade,
  note text not null default '' check (length(note) <= 100),
  state text not null default 'ask' check (state in ('ask', 'yes', 'no')),
  made_at timestamptz not null default now(),
  done_at timestamptz
);
create unique index rota_swaps_one on private.rota_swaps (slot_id) where state = 'ask';
create index rota_swaps_team on private.rota_swaps (team_id);
alter table private.rota_parts enable row level security;
alter table private.rota_crew enable row level security;
alter table private.rota_days enable row level security;
alter table private.rota_slots enable row level security;
alter table private.rota_swaps enable row level security;
revoke all on private.rota_parts, private.rota_crew, private.rota_days, private.rota_slots, private.rota_swaps from public, anon, authenticated;

create function private.kst() returns date language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Seoul')::date $$;
create function private.rota_now(d uuid) returns text[] language sql stable security definer set search_path = '' as
  $$ select coalesce(array_agg(x order by x), '{}') from (select user_id || ':' || part_id x from private.rota_slots where day_id = d and user_id is not null) s $$;
create function private.is_lead(t uuid) returns boolean language sql stable security definer set search_path = '' as
  $$ select exists (select 1 from public.team_members where team_id = t and user_id = auth.uid() and (is_admin or private.is_master())) $$;
create function private.rota_seed(t uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.rota_parts where team_id = t) then
    insert into private.rota_parts (team_id, name, pos) select t, p, i from unnest(array['메인 건반', '세컨 건반', '통기타', '일렉', '베이스', '드럼']) with ordinality x(p, i);
  end if;
end $$;
-- 이 콘티의 날짜에 서는 사람. 로테이션이 없으면 null. 같은 날 예배가 여럿이면 이름이 같은 것을, 없으면 그날 모두를 본다. 앱의 Rota.of와 같은 규칙이다
create function private.rota_who(t uuid, c text) returns uuid[] language sql stable security definer set search_path = '' as $$
  with k as (select d.id, d.name = x.service as same from private.rota_days d join public.contis x on x.team_id = t and x.id = c and x.date = d.date where d.team_id = t and d.told is not null)
  select array_agg(distinct s.user_id) from private.rota_slots s join k on k.id = s.day_id where s.user_id is not null and (k.same or not exists (select 1 from k where same)) $$;
revoke all on function private.kst(), private.rota_now(uuid), private.is_lead(uuid), private.rota_seed(uuid), private.rota_who(uuid, text) from public;

-- 나가거나 내보낸 사람: 앞으로 설 자리는 비우고, 지난 표에는 이름만 남긴다. 계정을 지웠으면 이름도 남기지 않는다
create function private.rota_left() returns trigger language plpgsql security definer set search_path = '' as $$
declare nm text := left(private.name_of(old.user_id), 20);
begin
  delete from private.rota_swaps where team_id = old.team_id and state = 'ask' and old.user_id in (by_id, to_id);
  delete from private.rota_slots s using private.rota_days d where d.id = s.day_id and d.team_id = old.team_id and s.user_id = old.user_id and (d.date >= private.kst() or nm is null);
  delete from private.rota_crew c using private.rota_parts p where p.id = c.part_id and p.team_id = old.team_id and c.user_id = old.user_id;
  update private.rota_slots s set user_id = null, name = nm from private.rota_days d where d.id = s.day_id and d.team_id = old.team_id and s.user_id = old.user_id;
  return old;
end $$;
revoke all on function private.rota_left() from public;
create trigger rota_left before delete on public.team_members for each row execute function private.rota_left();

-- 표 보기. a부터 b까지. 팀원에게는 알린 날만, 교체 부탁은 두 사람과 팀장에게만 보인다
create function public.rota_get(t uuid, a date, b date) returns jsonb language plpgsql security definer set search_path = '' as $$
declare lead boolean := private.is_lead(t); me uuid := auth.uid();
begin
  if not exists (select 1 from public.team_members m join public.teams x on x.id = m.team_id where m.team_id = t and m.user_id = me and not x.personal) then raise exception 'gone' using errcode = '42501'; end if;
  if b - a > 800 then raise exception 'bad'; end if;
  if lead and not exists (select 1 from private.rota_parts where team_id = t) then perform private.must_lead(t); perform private.rota_seed(t); end if;
  return jsonb_build_object(
    'parts', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'n', p.name, 'gone', p.gone) order by p.pos, p.id) from private.rota_parts p where p.team_id = t), '[]'),
    'crew', case when lead then coalesce((select jsonb_agg(jsonb_build_object('p', c.part_id, 'u', c.user_id, 'n', c.name) order by c.id) from private.rota_crew c join private.rota_parts p on p.id = c.part_id where p.team_id = t and not p.gone), '[]') else '[]' end,
    'days', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'd', d.date, 'n', d.name, 'told', d.told is not null, 'new', lead and (d.told is null or d.told <> private.rota_now(d.id)),
        'slots', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'p', s.part_id, 'u', s.user_id, 'n', s.name) order by s.seq) from private.rota_slots s where s.day_id = d.id), '[]')) order by d.date, d.name)
      from private.rota_days d where d.team_id = t and d.date between a and b and (lead or d.told is not null)), '[]'),
    'swaps', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 's', w.slot_id, 'd', d.date, 'dn', d.name, 'p', w.part_id, 'by', w.by_id, 'to', w.to_id, 'note', w.note, 'st', w.state, 'at', coalesce(w.done_at, w.made_at)) order by coalesce(w.done_at, w.made_at) desc)
      from private.rota_swaps w join private.rota_days d on d.id = w.day_id where w.team_id = t and d.date >= private.kst() and (lead or me in (w.by_id, w.to_id)) and (w.state <> 'ask' or w.slot_id is not null)), '[]'),
    'did', coalesce((select jsonb_object_agg(q.part_id, q.us) from (select s.part_id, jsonb_agg(distinct s.user_id) us from private.rota_slots s join private.rota_days d on d.id = s.day_id where d.team_id = t and s.user_id is not null and (lead or d.told is not null) group by s.part_id) q), '{}'));
end $$;

-- 여기부터 팀장만
create function public.rota_parts_set(t uuid, l jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare keep uuid[];
begin
  perform private.must_lead(t); if jsonb_typeof(l) <> 'array' or jsonb_array_length(l) not between 1 and 30 then raise exception 'bad'; end if;
  select coalesce(array_agg((x ->> 'id')::uuid) filter (where x ->> 'id' is not null), '{}') into keep from jsonb_array_elements(l) x;
  delete from private.rota_slots s using private.rota_parts p, private.rota_days d where p.id = s.part_id and d.id = s.day_id and p.team_id = t and p.id <> all (keep) and d.date >= private.kst();
  update private.rota_parts set gone = true, pos = 999 where team_id = t and id <> all (keep);
  delete from private.rota_parts p where p.team_id = t and p.gone and not exists (select 1 from private.rota_slots s where s.part_id = p.id);
  update private.rota_parts p set name = left(trim(x.v ->> 'n'), 20), pos = x.i, gone = false from jsonb_array_elements(l) with ordinality x(v, i) where p.team_id = t and p.id = (x.v ->> 'id')::uuid;
  insert into private.rota_parts (team_id, name, pos) select t, left(trim(x.v ->> 'n'), 20), x.i from jsonb_array_elements(l) with ordinality x(v, i) where x.v ->> 'id' is null;
  perform private.tell(t, 'rota');
end $$;
-- 포지션 한 칸을 정한다. us는 팀원, ns는 이름만 적는 사람
create function public.rota_crew_set(t uuid, p uuid, us uuid[], ns text[]) returns void language plpgsql security definer set search_path = '' as $$
declare l text[];
begin
  perform private.must_lead(t); us := coalesce(us, '{}');
  select coalesce(array_agg(distinct left(trim(n), 20)), '{}') into l from unnest(ns) n where trim(n) <> '';
  if not exists (select 1 from private.rota_parts where id = p and team_id = t and not gone) then raise exception 'gone'; end if;
  if cardinality(us) + cardinality(l) > 40 or exists (select 1 from unnest(us) u where not exists (select 1 from public.team_members where team_id = t and user_id = u)) then raise exception 'bad'; end if;
  delete from private.rota_crew where part_id = p and ((user_id is not null and user_id <> all (us)) or (name is not null and name <> all (l)));
  insert into private.rota_crew (part_id, user_id) select p, u from unnest(us) with ordinality q(u, i) order by i on conflict do nothing;
  insert into private.rota_crew (part_id, name) select p, n from unnest(l) n on conflict do nothing; perform private.tell(t, 'rota');
end $$;
-- 이미 짜 둔 표에 있는 사람으로 포지션을 채운다. 적어 둔 것은 그대로 둔다
create function public.rota_crew_fill(t uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.must_lead(t);
  insert into private.rota_crew (part_id, user_id, name) select s.part_id, s.user_id, s.name from private.rota_slots s join private.rota_parts p on p.id = s.part_id where p.team_id = t and not p.gone group by 1, 2, 3 order by count(*) desc on conflict do nothing;
  perform private.tell(t, 'rota');
end $$;
create function public.rota_days_add(t uuid, n text, ds date[]) returns integer language plpgsql security definer set search_path = '' as $$
declare k integer;
begin
  perform private.must_lead(t); if coalesce(cardinality(ds), 0) not between 1 and 40 then raise exception 'bad'; end if;
  insert into private.rota_days (team_id, date, name) select distinct t, d, left(trim(n), 30) from unnest(ds) d on conflict do nothing; get diagnostics k = row_count;
  if k = 0 then raise exception 'same_day'; end if; perform private.tell(t, 'rota'); return k;
end $$;
create function public.rota_day_set(t uuid, d uuid, n text, dt date) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.must_lead(t);
  update private.rota_days set told = case when told is not null and date <> dt then '{}' else told end, name = left(trim(n), 30), date = dt where id = d and team_id = t; -- 날짜가 바뀌면 모두에게 다시 알린다
  if not found then raise exception 'gone'; end if; perform private.tell(t, 'rota');
exception when unique_violation then raise exception 'same_day';
end $$;
create function public.rota_day_del(t uuid, d uuid) returns void language plpgsql security definer set search_path = '' as $$
begin perform private.must_lead(t); delete from private.rota_days where id = d and team_id = t; perform private.tell(t, 'rota'); end $$;

-- 한 달을 시작한다: 주일을 모두 넣고, copy면 지난달의 같은 번째 요일에서 사람까지 가져온다. 이미 적은 칸은 그대로 둔다
create function public.rota_fill(t uuid, m date, copy boolean) returns void language plpgsql security definer set search_path = '' as $$
declare a date := date_trunc('month', m)::date; z date := (date_trunc('month', m) + interval '1 month - 1 day')::date; p date := (date_trunc('month', m) - interval '1 month')::date; r record; i uuid;
begin
  perform private.must_lead(t); perform private.rota_seed(t);
  if copy then
    for r in select d.id, d.name, x.g::date g from private.rota_days d join generate_series(a::timestamp, z::timestamp, interval '1 day') x(g) on extract(isodow from x.g) = extract(isodow from d.date) and (extract(day from x.g)::int - 1) / 7 = (extract(day from d.date)::int - 1) / 7
        where d.team_id = t and d.date between p and a - 1 and x.g::date >= private.kst() order by d.date loop
      insert into private.rota_days (team_id, date, name) values (t, r.g, r.name) on conflict (team_id, date, name) do update set name = excluded.name returning id into i;
      insert into private.rota_slots (day_id, part_id, user_id, name) select i, s.part_id, s.user_id, s.name from private.rota_slots s join private.rota_parts q on q.id = s.part_id and not q.gone
        where s.day_id = r.id and not exists (select 1 from private.rota_slots o where o.day_id = i and o.part_id = s.part_id) order by s.seq;
    end loop;
  end if;
  insert into private.rota_days (team_id, date, name) select t, g::date, '주일예배' from generate_series(a::timestamp, z::timestamp, interval '1 day') g
    where extract(isodow from g) = 7 and g::date >= private.kst() and not exists (select 1 from private.rota_days d where d.team_id = t and d.date = g::date);
  perform private.tell(t, 'rota');
end $$;

-- 한 칸을 정한다. us는 팀원, ns는 이름만 적는 사람. more는 똑같이 넣을 다른 날이고, 비어 있는 칸에만 넣는다
create function public.rota_put(t uuid, d uuid, p uuid, us uuid[], ns text[], more uuid[] default '{}') returns void language plpgsql security definer set search_path = '' as $$
declare x uuid; l text[];
begin
  perform private.must_lead(t); us := coalesce(us, '{}');
  select coalesce(array_agg(distinct left(trim(n), 20)), '{}') into l from unnest(ns) n where trim(n) <> '';
  if not exists (select 1 from private.rota_parts where id = p and team_id = t and not gone) or not exists (select 1 from private.rota_days where id = d and team_id = t) then raise exception 'gone'; end if;
  if cardinality(us) + cardinality(l) > 20 or cardinality(more) > 40 or exists (select 1 from unnest(us) u where not exists (select 1 from public.team_members where team_id = t and user_id = u)) then raise exception 'bad'; end if;
  delete from private.rota_slots where day_id = d and part_id = p and ((user_id is not null and user_id <> all (us)) or (name is not null and name <> all (l))); -- 그대로인 사람의 자리는 지우지 않아야 교체 부탁이 이어진다
  foreach x in array array[d] || coalesce(more, '{}') loop
    continue when x <> d and (not exists (select 1 from private.rota_days where id = x and team_id = t) or exists (select 1 from private.rota_slots where day_id = x and part_id = p));
    insert into private.rota_slots (day_id, part_id, user_id) select x, p, u from unnest(us) with ordinality q(u, i) order by i on conflict do nothing;
    insert into private.rota_slots (day_id, part_id, name) select x, p, n from unnest(l) n where not exists (select 1 from private.rota_slots where day_id = x and part_id = p and name = n);
  end loop;
  perform private.tell(t, 'rota');
end $$;
-- 이름만 적어 둔 사람이 가입했다. 그 이름의 자리를 모두 그 사람 것으로 바꾼다
create function public.rota_link(t uuid, n text, u uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.must_lead(t); if not exists (select 1 from public.team_members where team_id = t and user_id = u) then raise exception 'gone'; end if;
  delete from private.rota_slots s using private.rota_days d where d.id = s.day_id and d.team_id = t and s.name = n and exists (select 1 from private.rota_slots o where o.day_id = s.day_id and o.part_id = s.part_id and o.user_id = u);
  update private.rota_slots s set user_id = u, name = null from private.rota_days d where d.id = s.day_id and d.team_id = t and s.name = n;
  insert into private.rota_crew (part_id, user_id) select c.part_id, u from private.rota_crew c join private.rota_parts p on p.id = c.part_id where p.team_id = t and c.name = n on conflict do nothing;
  delete from private.rota_crew c using private.rota_parts p where p.id = c.part_id and p.team_id = t and c.name = n; perform private.tell(t, 'rota');
end $$;

-- 알림. 누가 받는지를 일에 함께 적어 둔다
alter table private.push_jobs drop constraint push_jobs_kind_check;
alter table private.push_jobs add constraint push_jobs_kind_check check (kind in ('share', 'done', 'rota', 'swap', 'swapyes', 'swapno')), add column who uuid[];

-- 이 달을 팀에 알린다. 그때부터 팀원에게 보인다. 처음이면 서는 사람 모두에게, 다시 알리면 자리가 달라진 사람에게만 간다
create function public.rota_tell(t uuid, m date) returns integer language plpgsql security definer set search_path = '' as $$
declare w uuid[];
begin
  perform private.must_lead(t);
  with d as (select id, coalesce(told, '{}') was, private.rota_now(id) now from private.rota_days where team_id = t and date >= private.kst() and date_trunc('month', date) = date_trunc('month', m)),
    x as (select unnest(was) v, id from d union all select unnest(now), id from d), o as (select v from x group by v, id having count(*) = 1)
  select coalesce(array_agg(distinct split_part(v, ':', 1)::uuid), '{}') into w from o;
  update private.rota_days set told = private.rota_now(id) where team_id = t and date >= private.kst() and date_trunc('month', date) = date_trunc('month', m);
  w := array_remove(w, auth.uid()); if cardinality(w) > 0 then insert into private.push_jobs (kind, team_id, conti, by, who) values ('rota', t, to_char(m, 'YYYY-MM'), auth.uid(), w); end if;
  perform private.tell(t, 'rota'); return cardinality(w);
end $$;

-- 여기부터 팀원
create function public.rota_ask(t uuid, s uuid, u uuid, n text) returns uuid language plpgsql security definer set search_path = '' as $$
declare x record; i uuid;
begin
  select l.*, d.date, d.told into x from private.rota_slots l join private.rota_days d on d.id = l.day_id where l.id = s and d.team_id = t for update of l;
  if not found or x.user_id is distinct from auth.uid() or x.told is null or x.date < private.kst() or u = auth.uid() or not exists (select 1 from public.team_members where team_id = t and user_id = u) then raise exception 'gone'; end if;
  if exists (select 1 from private.rota_slots where day_id = x.day_id and part_id = x.part_id and user_id = u) then raise exception 'there'; end if;
  delete from private.rota_swaps where slot_id = s and state = 'ask'; -- 다른 사람에게 다시 부탁하면 앞의 부탁은 거둔다
  insert into private.rota_swaps (team_id, slot_id, day_id, part_id, by_id, to_id, note) values (t, s, x.day_id, x.part_id, auth.uid(), u, left(trim(coalesce(n, '')), 100)) returning id into i;
  insert into private.push_jobs (kind, team_id, conti, by, who) values ('swap', t, i::text, auth.uid(), array[u]); perform private.tell(t, 'rota'); return i;
end $$;
create function public.rota_unask(w uuid) returns void language plpgsql security definer set search_path = '' as $$
declare t uuid;
begin delete from private.rota_swaps where id = w and by_id = auth.uid() and state = 'ask' returning team_id into t; if t is null then raise exception 'gone'; end if; perform private.tell(t, 'rota'); end $$;
create function public.rota_answer(w uuid, yes boolean) returns void language plpgsql security definer set search_path = '' as $$
declare x private.rota_swaps; l private.rota_slots; who uuid[];
begin
  select s.* into l from private.rota_slots s join private.rota_swaps q on q.slot_id = s.id where q.id = w for update of s; -- 팀장이 같은 칸을 고치는 것과 겹치지 않게 자리부터 잠근다
  select * into x from private.rota_swaps where id = w and to_id = auth.uid() and state = 'ask' for update;
  if x.id is null or l.id is null or l.user_id is distinct from x.by_id or not exists (select 1 from private.rota_days where id = x.day_id and date >= private.kst()) or not exists (select 1 from public.team_members where team_id = x.team_id and user_id = auth.uid()) then raise exception 'gone'; end if;
  who := array[x.by_id];
  if yes then
    update private.rota_swaps set state = 'yes', done_at = now() where id = w;
    if exists (select 1 from private.rota_slots where day_id = x.day_id and part_id = x.part_id and user_id = x.to_id) then delete from private.rota_slots where id = l.id; else update private.rota_slots set user_id = x.to_id where id = l.id; end if;
    update private.rota_days set told = (select coalesce(array_agg(distinct v order by v), '{}') from unnest(array_remove(told, x.by_id || ':' || x.part_id) || (x.to_id || ':' || x.part_id)) v) where id = x.day_id; -- 둘 다 아는 일이라 다시 알리지 않는다
    who := who || array(select user_id from public.team_members where team_id = x.team_id and is_admin and user_id not in (x.by_id, x.to_id));
  else update private.rota_swaps set state = 'no', done_at = now() where id = w; end if;
  insert into private.push_jobs (kind, team_id, conti, by, who) values (case when yes then 'swapyes' else 'swapno' end, x.team_id, w::text, auth.uid(), who); perform private.tell(x.team_id, 'rota');
end $$;

-- 받을 기기: 로테이션 알림은 일에 적힌 사람에게, 콘티 공유 알림은 밴드 마스터와 그 날짜에 서는 사람에게 간다
create or replace function public.push_take(u uuid, t uuid, c text, k text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare who uuid[]; o uuid; w uuid[]; h text; ok boolean;
begin
  with j as (update private.push_jobs set taken_at = now() where by = u and team_id = t and conti = c and kind = k and taken_at is null and made_at > now() - interval '10 minutes' returning push_jobs.who)
    select count(*) > 0, (select array_agg(distinct v) from j j2, unnest(j2.who) v) into ok, who from j; if not ok then return null; end if;
  if k not in ('share', 'done') then
    select array_agg(user_id) into who from public.team_members where team_id = t and user_id = any (who); -- 그사이 나간 사람은 뺀다
    if k = 'rota' then h := split_part(c, '-', 2)::int || '월 로테이션'; else select to_char(d.date, 'FMMM"월" FMDD"일 로테이션"') into h from private.rota_swaps s join private.rota_days d on d.id = s.day_id where s.id::text = c and s.team_id = t; if h is null then return null; end if; end if;
    return (select jsonb_build_object('team', x.name, 'head', h, 'subs', coalesce((select jsonb_agg(jsonb_build_object('e', s.endpoint, 'p', s.p256dh, 'a', s.auth)) from private.push_subs s where s.user_id = any (who)), '[]')) from public.teams x where x.id = t);
  end if;
  if not private.conti_shown(t, c) then return null; end if; -- 그사이 거두었다
  if k = 'share' then w := private.rota_who(t, c);
    select array_agg(user_id) into who from public.team_members where team_id = t and user_id <> u and not 'leader' = any (roles) and ('master' = any (roles) or (w is null and 'session' = any (roles)) or user_id = any (w));
  else
    select opened_by into o from public.conti_opens where team_id = t and id = c;
    select array_agg(user_id) into who from public.team_members m where m.team_id = t and m.user_id <> u and 'leader' = any (m.roles)
      and (m.user_id = o or not exists (select 1 from public.team_members x where x.team_id = t and x.user_id = o and 'leader' = any (x.roles)));
  end if;
  return (select jsonb_build_object('team', x.name, 'day', to_char(y.date, 'FMMM"월" FMDD"일"'), 'subs', coalesce((select jsonb_agg(jsonb_build_object('e', s.endpoint, 'p', s.p256dh, 'a', s.auth)) from private.push_subs s where s.user_id = any (who)), '[]')) from public.teams x join public.contis y on y.team_id = x.id and y.id = c where x.id = t);
end $$;

revoke all on function public.rota_get(uuid, date, date), public.rota_parts_set(uuid, jsonb), public.rota_crew_set(uuid, uuid, uuid[], text[]), public.rota_crew_fill(uuid), public.rota_days_add(uuid, text, date[]), public.rota_day_set(uuid, uuid, text, date), public.rota_day_del(uuid, uuid), public.rota_fill(uuid, date, boolean), public.rota_put(uuid, uuid, uuid, uuid[], text[], uuid[]), public.rota_link(uuid, text, uuid), public.rota_tell(uuid, date), public.rota_ask(uuid, uuid, uuid, text), public.rota_unask(uuid), public.rota_answer(uuid, boolean) from public, anon;
grant execute on function public.rota_get(uuid, date, date), public.rota_parts_set(uuid, jsonb), public.rota_crew_set(uuid, uuid, uuid[], text[]), public.rota_crew_fill(uuid), public.rota_days_add(uuid, text, date[]), public.rota_day_set(uuid, uuid, text, date), public.rota_day_del(uuid, uuid), public.rota_fill(uuid, date, boolean), public.rota_put(uuid, uuid, uuid, uuid[], text[], uuid[]), public.rota_link(uuid, text, uuid), public.rota_tell(uuid, date), public.rota_ask(uuid, uuid, uuid, text), public.rota_unask(uuid), public.rota_answer(uuid, boolean) to authenticated;
notify pgrst, 'reload schema';
commit;
