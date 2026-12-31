-- 워십 노트 6단계: AI 표지를 가벼운 모델로 바꾸고 장수를 늘린다. 함께 쓰는 표지 그림 보관함도 만든다.
-- 한 장에 그림 약 58뉴런 + 글 다듬기 약 7뉴런. 하루 140장이면 약 9,100뉴런으로 무료 몫(1만) 안이다.
begin;

alter table private.cover_conf alter column model set default '@cf/black-forest-labs/flux-1-schnell', alter column per_person set default 30, alter column per_day set default 140, alter column w set default 1024, alter column h set default 1024;
update private.cover_conf set model = '@cf/black-forest-labs/flux-1-schnell', per_person = 30, per_day = 140, w = 1024, h = 1024;

-- 기본 표지 그림: Supabase 화면의 Storage > covers에 그림을 올리면 앱의 "표지 배경"에 이름 순서로 나온다.
-- 파일 이름은 영어와 숫자만 된다(예: 01-dawn.webp). 올리고 지우는 것은 Supabase 화면에서만 할 수 있다.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('covers', 'covers', true, 10485760, array['image/webp', 'image/jpeg', 'image/png']);
create policy "표지 그림 목록 보기" on storage.objects for select to authenticated using (bucket_id = 'covers');

commit;
