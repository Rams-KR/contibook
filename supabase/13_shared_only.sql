-- 워십 노트 13단계: 공유하기 전 콘티는 인도자만 본다
-- 아직 본 서버에 실행하지 않았다(2027-01-02). 지금은 이 컴퓨터의 연습용 서버(lab/local)에만 들어 있다. 12 다음에 넣는다.
--
-- 규칙(하람님 2027-01-02)
--   만드는 중인 콘티는 찬양 인도자만 보고 고친다. 밴드 마스터는 팀에 공유한 콘티만 보고 편곡한다. 공유를 그만두면 밴드 마스터에게서도 사라진다.
--   콘티를 새로 만들고 지우는 것도 인도자만 한다.
--   인도자가 없는 팀에서는 전과 같이 밴드 마스터가 인도자 일을 한다(08의 conti_open과 같은 기준). 내 공간은 그대로다.
--   악보함(songs)에는 공유 전 콘티의 악보와 송폼도 모이므로 인도자만 읽고 쓴다. 밴드 마스터의 악보함은 앱이 공유한 콘티에서 만든다.
begin;

-- 내가 콘티를 만드는 팀: 인도자이거나, 인도자가 없는 팀의 밴드 마스터
create function private.my_make_teams() returns setof uuid language sql stable security definer set search_path = '' as
  $$ select m.team_id from public.team_members m where m.user_id = (select auth.uid())
       and ('leader' = any (m.roles) or ('master' = any (m.roles) and not exists (select 1 from public.team_members x where x.team_id = m.team_id and 'leader' = any (x.roles)))) $$;
revoke all on function private.my_make_teams() from public;
grant execute on function private.my_make_teams() to authenticated;

drop policy "콘티 보기" on public.contis;
create policy "콘티 보기" on public.contis for select to authenticated using (team_id in (select private.my_make_teams()) or (team_id in (select private.my_teams()) and private.conti_shown(team_id, id)));
drop policy "콘티 만들기" on public.contis;
create policy "콘티 만들기" on public.contis for insert to authenticated with check (team_id in (select private.my_make_teams()));
drop policy "콘티 고치기" on public.contis;
create policy "콘티 고치기" on public.contis for update to authenticated
  using (team_id in (select private.my_make_teams()) or (team_id in (select private.my_edit_teams()) and private.conti_shown(team_id, id)))
  with check (team_id in (select private.my_make_teams()) or (team_id in (select private.my_edit_teams()) and private.conti_shown(team_id, id) and deleted_at is null));

drop policy "곡 보기" on public.songs;
create policy "곡 보기" on public.songs for select to authenticated using (team_id in (select private.my_make_teams()));
drop policy "곡 넣기" on public.songs;
create policy "곡 넣기" on public.songs for insert to authenticated with check (team_id in (select private.my_make_teams()));
drop policy "곡 고치기" on public.songs;
create policy "곡 고치기" on public.songs for update to authenticated using (team_id in (select private.my_make_teams())) with check (team_id in (select private.my_make_teams()));

-- 악보 그림: 올리기는 밴드 마스터도 한다(편곡하며 악보를 넣는다). 보기는 공유한 콘티에 든 것만
drop policy "악보 파일 보기" on storage.objects;
create policy "악보 파일 보기" on storage.objects for select to authenticated
  using (bucket_id = 'sheets' and ((storage.foldername(name))[1] in (select t::text from private.my_make_teams() t) or private.sheet_shown((storage.foldername(name))[1], storage.filename(name))));
drop policy "악보 파일 지우기" on storage.objects;
create policy "악보 파일 지우기" on storage.objects for delete to authenticated
  using (bucket_id = 'sheets' and (storage.foldername(name))[1] in (select t::text from private.my_make_teams() t));

-- 확인 기록에도 곡 이름과 키가 들어 있으므로 같은 기준으로 막는다
drop policy "확인한 사람 보기" on public.conti_seen;
create policy "확인한 사람 보기" on public.conti_seen for select to authenticated
  using (user_id = (select auth.uid()) or team_id in (select private.my_make_teams()) or (team_id in (select private.my_edit_teams()) and private.conti_shown(team_id, id)));
create or replace function public.conti_ok(t uuid, c text, s jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (exists (select 1 from public.team_members where team_id = t and user_id = auth.uid()) and private.conti_shown(t, c))
    and not (t in (select private.my_make_teams()) and exists (select 1 from public.contis where team_id = t and id = c)) then raise exception 'gone' using errcode = '42501'; end if;
  insert into public.conti_seen (team_id, id, user_id, songs) values (t, c, auth.uid(), s) on conflict (team_id, id, user_id) do update set songs = excluded.songs, seen_at = now();
end $$;

drop policy "내 표시 적기" on public.conti_notes;
create policy "내 표시 적기" on public.conti_notes for insert to authenticated with check (user_id = (select auth.uid()) and (team_id in (select private.my_make_teams()) or (team_id in (select private.my_teams()) and private.conti_shown(team_id, id))));
drop policy "내 표시 고치기" on public.conti_notes;
create policy "내 표시 고치기" on public.conti_notes for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and (team_id in (select private.my_make_teams()) or (team_id in (select private.my_teams()) and private.conti_shown(team_id, id))));

notify pgrst, 'reload schema';
commit;
