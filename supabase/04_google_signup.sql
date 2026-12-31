-- 새 가입은 구글로만 받는다. 이미 가입한 계정의 로그인에는 영향이 없다.
-- 넣은 뒤 Supabase 화면의 Authentication > Hooks에서 Before User Created 훅으로 이 함수를 골라 켜야 일한다.
create function public.hook_google_signup_only(event jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select case when event->'user'->'app_metadata'->>'provider' = 'google' then '{}'::jsonb
    else jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', '새 가입은 구글로만 받습니다.')) end;
$$;
revoke all on function public.hook_google_signup_only(jsonb) from public, anon, authenticated;
grant execute on function public.hook_google_signup_only(jsonb) to supabase_auth_admin;
