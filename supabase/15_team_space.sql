-- 워십 노트 15단계: 밴드 마스터는 한 팀에 두 명까지, 한 곡은 한 사람씩 고치기
-- 아직 본 서버에 실행하지 않았다(2027-01-02). 지금은 이 컴퓨터의 연습용 서버(lab/local)에만 들어 있다. 14 다음에 넣는다.
--
-- 규칙(하람님 2027-01-02)
--   인도자와 밴드 마스터는 콘티마다가 아니라 팀에 정한다. 바꾸는 것은 팀장만 한다(08의 team_role). 밴드 마스터는 한 팀에 두 명까지다.
--   마스터 관리자가 팀에 들어오면 밴드 마스터 역할이 되지만(11), 그 자리는 두 명에 세지 않는다.
--   한 사람이 곡을 고치기 시작하면 다른 사람은 그 곡을 보기만 한다. 누가 먼저인지는 서버가 정한다.
--   표시는 60초짜리다. 앱이 고치는 동안 20초마다 늘린다. 창이 닫히거나 연결이 끊기면 더 늘지 않아 60초 안에 저절로 풀린다.
begin;

create or replace function public.team_role(t uuid, u uuid, r text[]) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.must_lead(t); -- 팀을 잠그므로 두 사람이 한꺼번에 정해도 차례로 센다
  if 'master' = any (r) and not exists (select 1 from private.masters where user_id = u) and not exists (select 1 from public.team_members where team_id = t and user_id = u and 'master' = any (roles))
    and (select count(*) from public.team_members m where m.team_id = t and 'master' = any (m.roles) and not exists (select 1 from private.masters b where b.user_id = m.user_id)) >= 2 then raise exception 'two_masters'; end if;
  update public.team_members set roles = coalesce(r, '{}') where team_id = t and user_id = u; if not found then raise exception 'gone'; end if;
end $$;

create table private.song_holds (   -- 지금 고치는 사람. 한 곡에 한 사람
  team_id uuid not null,
  id text not null,
  song text not null check (length(song) < 60),
  user_id uuid not null references auth.users on delete cascade,
  until timestamptz not null,
  primary key (team_id, id, song),
  foreign key (team_id, id) references public.contis on delete cascade
);
alter table private.song_holds enable row level security;
revoke all on private.song_holds from public, anon, authenticated;
create trigger hold_new after insert or delete on private.song_holds for each row execute function private.tell_row('hold');
create trigger hold_who after update on private.song_holds for each row when (old.user_id <> new.user_id or old.until < now()) execute function private.tell_row('hold'); -- 늘리기만 한 것은 알리지 않는다

create function private.may_edit(t uuid, c text) returns boolean language sql stable security definer set search_path = '' as
  $$ select t in (select private.my_make_teams()) or (t in (select private.my_edit_teams()) and private.conti_shown(t, c)) $$;
revoke all on function private.may_edit(uuid, text) from public;

-- 이 곡을 내가 고친다. 남이 고치는 중이면 그 사람을 돌려준다
create function public.song_hold(t uuid, c text, s text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare h private.song_holds;
begin
  if not private.may_edit(t, c) then raise exception 'gone' using errcode = '42501'; end if;
  if not exists (select 1 from public.contis where team_id = t and id = c) then return null; end if; -- 아직 올리지 않은 새 콘티
  delete from private.song_holds where team_id = t and until < now() - interval '1 day';
  insert into private.song_holds as x (team_id, id, song, user_id, until) values (t, c, s, auth.uid(), now() + interval '60 seconds')
    on conflict (team_id, id, song) do update set user_id = excluded.user_id, until = excluded.until where x.user_id = excluded.user_id or x.until < now();
  select * into h from private.song_holds where team_id = t and id = c and song = s;
  return jsonb_build_object('u', h.user_id, 'left', ceil(extract(epoch from h.until - now())));
end $$;
create function public.song_free(t uuid, c text, s text) returns void language sql security definer set search_path = '' as $$ delete from private.song_holds where team_id = t and id = c and song = s and user_id = auth.uid() $$;
create function public.song_holds(t uuid) returns jsonb language sql stable security definer set search_path = '' as
  $$ select coalesce(jsonb_agg(jsonb_build_object('c', h.id, 's', h.song, 'u', h.user_id, 'left', ceil(extract(epoch from h.until - now())))), '[]') from private.song_holds h where h.team_id = t and h.until > now() and private.may_edit(t, h.id) $$;

revoke all on function public.song_hold(uuid, text, text), public.song_free(uuid, text, text), public.song_holds(uuid) from public, anon;
grant execute on function public.song_hold(uuid, text, text), public.song_free(uuid, text, text), public.song_holds(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
