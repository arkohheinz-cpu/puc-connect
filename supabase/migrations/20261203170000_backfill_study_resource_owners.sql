begin;

alter table public.study_resources
  add column if not exists user_id uuid;

update public.study_resources r
set user_id = u.id
from auth.users u
where r.user_id is null
  and r.file_path is not null
  and split_part(r.file_path, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and u.id::text = split_part(r.file_path, '/', 1);

grant select, insert, update, delete on public.study_resources to authenticated;

drop policy if exists study_resources_profile_owner_delete on public.study_resources;
create policy study_resources_profile_owner_delete on public.study_resources
  as permissive for delete to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists study_resources_profile_owner_delete_guard on public.study_resources;
create policy study_resources_profile_owner_delete_guard on public.study_resources
  as restrictive for delete to public
  using (user_id = (select auth.uid()));

drop policy if exists study_resources_objects_delete on storage.objects;
create policy study_resources_objects_delete on storage.objects
  as permissive for delete to authenticated
  using (
    bucket_id = 'study-resources'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists study_resources_objects_delete_guard on storage.objects;
create policy study_resources_objects_delete_guard on storage.objects
  as restrictive for delete to public
  using (
    bucket_id <> 'study-resources'
    or (storage.foldername(name))[1] = (select auth.uid())::text
  );

commit;
