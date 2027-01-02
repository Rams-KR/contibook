-- 워십 노트 14단계: 휴대폰 알림(웹 푸시)
-- 아직 본 서버에 실행하지 않았다(2027-01-02). 지금은 이 컴퓨터의 연습용 서버(lab/local)에만 들어 있다. 13 다음에 넣는다.
-- 보내는 일은 supabase/functions/push가 한다. 본 서버에는 이 SQL, 그 함수, 비밀값(PUSH_PUBLIC, PUSH_PRIVATE)을 함께 넣는다.
--
-- 규칙(하람님 2027-01-02)
--   인도자가 공유하면 그 팀의 밴드 마스터와 세션에게 간다. 인도자와 공유한 본인에게는 가지 않는다. 공유한 뒤에 고치는 것은 알리지 않고, 거뒀다가 다시 공유하면 다시 간다.
--   밴드 마스터가 "편곡 다 했어요"를 누르면 그 콘티를 공유한 인도자에게 간다. 그 사람이 이제 인도자가 아니면 팀의 인도자 모두에게 간다.
--   "편곡 다 했어요"는 같은 모습에 한 번만 간다. 그 뒤에 콘티가 바뀌면 다시 누를 수 있다. 인도자가 없는 팀에서는 쓰지 않는다(밴드 마스터가 직접 공유하므로 받을 사람이 없다).
--   알림에는 팀 이름과 날짜만 넣는다. 곡 이름은 넣지 않는다.
-- 누구에게 보낼지는 모두 여기서 정한다. 앱은 "보내 달라"고만 하고, 받는 사람과 그 기기의 주소를 볼 수 없다.
begin;

create table private.push_subs (   -- 알림을 켠 기기. 한 사람이 여러 대를 쓸 수 있다
  endpoint text primary key check (length(endpoint) < 1000 and endpoint ~ '^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)/'), -- 브라우저 회사의 알림 서버만. 다른 주소로 보내게 시키지 못한다
  user_id uuid not null references auth.users on delete cascade,
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{16,40}$'),
  made_at timestamptz not null default now()
);
create index push_subs_user on private.push_subs (user_id);
create table private.push_jobs (   -- 보낼 일. 한 번 꺼내면 다시 보내지 않는다
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('share', 'done')),
  team_id uuid not null references public.teams on delete cascade,
  conti text not null,
  by uuid not null references auth.users on delete cascade,
  made_at timestamptz not null default now(),
  taken_at timestamptz
);
create table public.conti_done (   -- 편곡 다 했어요. version은 그때의 콘티 판 번호다. 공유를 거두면 함께 지워진다
  team_id uuid not null,
  id text not null,
  user_id uuid not null references auth.users on delete cascade,
  version integer not null,
  done_at timestamptz not null default now(),
  primary key (team_id, id),
  foreign key (team_id, id) references public.conti_opens on delete cascade
);
alter table private.push_subs enable row level security;
alter table private.push_jobs enable row level security;
alter table public.conti_done enable row level security;
revoke all on private.push_subs, private.push_jobs from public, anon, authenticated;
revoke all on public.conti_done from anon, authenticated;
grant select on public.conti_done to authenticated;
create policy "편곡을 마쳤는지 보기" on public.conti_done for select to authenticated using (team_id in (select private.my_edit_teams()));
create trigger tell_done after insert or update on public.conti_done for each row execute function private.tell_row('conti');

-- 이 기기에서 알림 켜고 끄기. 같은 기기를 다른 사람이 쓰면 그 사람 것으로 바뀐다
create function public.push_on(e text, p text, a text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'login' using errcode = '42501'; end if;
  insert into private.push_subs (endpoint, user_id, p256dh, auth) values (e, auth.uid(), p, a) on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, made_at = now();
  delete from private.push_subs where endpoint in (select endpoint from private.push_subs where user_id = auth.uid() order by made_at desc offset 10); -- 한 사람에 열 대까지
end $$;
create function public.push_off(e text) returns void language sql security definer set search_path = '' as $$ delete from private.push_subs where endpoint = e and user_id = auth.uid() $$;

-- 공유하면 보낼 일이 저절로 생긴다
create function private.push_share() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from private.push_jobs where made_at < now() - interval '7 days';
  if new.opened_by is not null then insert into private.push_jobs (kind, team_id, conti, by) values ('share', new.team_id, new.id, new.opened_by); end if; return null;
end $$;
revoke all on function private.push_share() from public;
create trigger push_share after insert on public.conti_opens for each row execute function private.push_share();

-- 편곡 다 했어요. 새로 알리면 참, 이미 알린 모습이면 거짓
create function public.conti_done(t uuid, c text) returns boolean language plpgsql security definer set search_path = '' as $$
declare v integer;
begin
  if not exists (select 1 from public.team_members where team_id = t and user_id = auth.uid() and 'master' = any (roles) and not 'leader' = any (roles)) then raise exception 'not_master_role' using errcode = '42501'; end if;
  if not exists (select 1 from public.team_members where team_id = t and 'leader' = any (roles)) then raise exception 'no_leader'; end if;
  if not private.conti_shown(t, c) then raise exception 'gone'; end if;
  select version into v from public.contis where team_id = t and id = c;
  insert into public.conti_done as d (team_id, id, user_id, version) values (t, c, auth.uid(), v) on conflict (team_id, id) do update set user_id = excluded.user_id, version = excluded.version, done_at = now() where d.version <> excluded.version;
  if not found then return false; end if;
  insert into private.push_jobs (kind, team_id, conti, by) values ('done', t, c, auth.uid()); return true;
end $$;

-- 아래 둘은 보내는 함수(service_role)만 부른다. u가 방금 만든 일을 꺼내고, 받을 기기를 돌려준다
create function public.push_take(u uuid, t uuid, c text, k text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare who uuid[]; o uuid;
begin
  update private.push_jobs set taken_at = now() where by = u and team_id = t and conti = c and kind = k and taken_at is null and made_at > now() - interval '10 minutes'; if not found then return null; end if;
  if not private.conti_shown(t, c) then return null; end if; -- 그사이 거두었다
  if k = 'share' then select array_agg(user_id) into who from public.team_members where team_id = t and user_id <> u and roles && array['master', 'session'] and not 'leader' = any (roles);
  else
    select opened_by into o from public.conti_opens where team_id = t and id = c;
    select array_agg(user_id) into who from public.team_members m where m.team_id = t and m.user_id <> u and 'leader' = any (m.roles)
      and (m.user_id = o or not exists (select 1 from public.team_members x where x.team_id = t and x.user_id = o and 'leader' = any (x.roles)));
  end if;
  return (select jsonb_build_object('team', x.name, 'day', to_char(y.date, 'FMMM"월" FMDD"일"'), 'subs', coalesce((select jsonb_agg(jsonb_build_object('e', s.endpoint, 'p', s.p256dh, 'a', s.auth)) from private.push_subs s where s.user_id = any (who)), '[]')) from public.teams x join public.contis y on y.team_id = x.id and y.id = c where x.id = t);
end $$;
create function public.push_gone(es text[]) returns void language sql security definer set search_path = '' as $$ delete from private.push_subs where endpoint = any (es) $$; -- 앱을 지웠거나 알림을 끈 기기

revoke all on function public.push_on(text, text, text), public.push_off(text), public.conti_done(uuid, text), public.push_take(uuid, uuid, text, text), public.push_gone(text[]) from public, anon, authenticated;
grant execute on function public.push_on(text, text, text), public.push_off(text), public.conti_done(uuid, text) to authenticated;
grant execute on function public.push_take(uuid, uuid, text, text), public.push_gone(text[]) to service_role;
notify pgrst, 'reload schema';
commit;
