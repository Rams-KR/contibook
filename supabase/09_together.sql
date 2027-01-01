-- 워십 노트 9단계: 함께 고치기(바로 알리기), 내 펜 표시
-- 아직 본 서버에 실행하지 않았다(2027-01-01). 지금은 이 컴퓨터의 연습용 서버(lab/local)에만 들어 있다. 08 다음에 넣는다.
-- 본 서버에 넣기 전에: privacy.html에 "내 펜 표시는 계정에 저장되고 본인만 본다"를 먼저 적는다.
--
-- 규칙
--   내 펜 표시는 쓴 사람만 읽고 쓴다. 팀장도 인도자도 보지 못한다. 팀에서 나가면 그 팀에 적은 표시는 지워진다.
--   무엇이 바뀌면 팀 채널로 "바뀌었다"는 신호만 보낸다. 내용은 담지 않는다. 받은 앱이 자기 권한으로 다시 읽는다.
begin;

create table public.conti_notes (   -- 사람마다, 콘티의 곡마다 한 줄. body: 펜 획(ink)과 글(tx). 자리는 악보 한 쪽(595×842)을 기준으로 적는다
  team_id uuid not null,
  id text not null,
  song text not null check (song ~ '^[a-z0-9]{4,40}$'),   -- 표지는 cover
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  body jsonb not null check (jsonb_typeof(body) = 'object' and length(body::text) < 2000000),
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  primary key (team_id, id, user_id, song),
  foreign key (team_id, id) references public.contis on delete cascade,
  foreign key (team_id, user_id) references public.team_members on delete cascade
);
create function private.stamp_note() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then new.version := 1; else new.version := old.version + 1; new.team_id := old.team_id; new.id := old.id; new.song := old.song; end if;
  new.user_id := auth.uid(); new.updated_at := now(); return new;
end $$;
create trigger stamp_note before insert or update on public.conti_notes for each row execute function private.stamp_note();
alter table public.conti_notes enable row level security;
revoke all on public.conti_notes from anon, authenticated;
grant select, insert, update on public.conti_notes to authenticated;
create policy "내 표시 보기" on public.conti_notes for select to authenticated using (user_id = (select auth.uid()));
create policy "내 표시 적기" on public.conti_notes for insert to authenticated with check (user_id = (select auth.uid()) and (team_id in (select private.my_edit_teams()) or (team_id in (select private.my_teams()) and private.conti_shown(team_id, id))));
create policy "내 표시 고치기" on public.conti_notes for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and (team_id in (select private.my_edit_teams()) or (team_id in (select private.my_teams()) and private.conti_shown(team_id, id))));

-- 확인했어요: 인도자와 밴드 마스터도 서로 고친 것을 확인한다. 이 사람들은 공개하기 전에도 한다
create or replace function public.conti_ok(t uuid, c text, s jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (exists (select 1 from public.team_members where team_id = t and user_id = auth.uid()) and private.conti_shown(t, c))
    and not exists (select 1 from public.team_members m join public.contis x on x.team_id = m.team_id and x.id = c where m.team_id = t and m.user_id = auth.uid() and m.roles && array['leader', 'master']) then raise exception 'gone' using errcode = '42501'; end if;
  insert into public.conti_seen (team_id, id, user_id, songs) values (t, c, auth.uid(), s) on conflict (team_id, id, user_id) do update set songs = excluded.songs, seen_at = now();
end $$;

-- 바로 알리기. 신호를 못 보내도 저장은 그대로 된다. 앱은 신호가 안 오면 10초마다 스스로 확인한다
create function private.tell(t uuid, k text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.teams where id = t and not personal) then perform realtime.send(jsonb_build_object('k', k), 'changed', 'team:' || t, true); end if;
exception when others then null;
end $$;
create function private.tell_row() returns trigger language plpgsql security definer set search_path = '' as $$
begin perform private.tell(coalesce(new.team_id, old.team_id), tg_argv[0]); return null; end $$;
create function private.tell_team() returns trigger language plpgsql security definer set search_path = '' as $$
begin perform private.tell(new.id, 'team'); return null; end $$;
revoke all on function private.tell(uuid, text), private.tell_row(), private.tell_team(), private.stamp_note() from public;
create trigger tell_conti after insert or update on public.contis for each row execute function private.tell_row('conti');
create trigger tell_open after insert or delete on public.conti_opens for each row execute function private.tell_row('conti');
create trigger tell_seen after insert or update on public.conti_seen for each row execute function private.tell_row('seen');
create trigger tell_member after insert or update or delete on public.team_members for each row execute function private.tell_row('team');
create trigger tell_wait after insert or delete on public.team_waits for each row execute function private.tell_row('team');
create trigger tell_name after update on public.teams for each row execute function private.tell_team();
create policy "우리 팀 소식 듣기" on realtime.messages for select to authenticated using (extension = 'broadcast' and (select realtime.topic()) in (select 'team:' || t::text from private.my_teams() t));

notify pgrst, 'reload schema';
commit;
