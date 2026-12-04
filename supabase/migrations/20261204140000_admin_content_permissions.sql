begin;

drop policy if exists study_resources_access_select on public.study_resources;
create policy study_resources_access_select on public.study_resources
  as permissive for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.can_access_study_resource(program, audience)
    or public.has_attendance_role(array['platform_admin', 'attendance_admin'])
  );
drop policy if exists study_resources_access_select_guard on public.study_resources;
create policy study_resources_access_select_guard on public.study_resources
  as restrictive for select to public
  using (
    (select auth.uid()) is not null
    and (
      user_id = (select auth.uid())
      or public.can_access_study_resource(program, audience)
      or public.has_attendance_role(array['platform_admin', 'attendance_admin'])
    )
  );

drop policy if exists study_resources_profile_owner_insert on public.study_resources;
drop policy if exists study_resources_profile_owner_insert_guard on public.study_resources;
drop policy if exists study_resources_admin_announcement_insert on public.study_resources;
create policy study_resources_admin_content_insert on public.study_resources
  as permissive for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and public.has_attendance_role(array['platform_admin', 'attendance_admin'])
  );
create policy study_resources_admin_content_insert_guard on public.study_resources
  as restrictive for insert to public
  with check (
    user_id = (select auth.uid())
    and public.has_attendance_role(array['platform_admin', 'attendance_admin'])
  );

drop policy if exists study_resources_profile_owner_update on public.study_resources;
drop policy if exists study_resources_admin_announcement_update on public.study_resources;
drop policy if exists study_resources_profile_owner_update_guard on public.study_resources;
create policy study_resources_admin_content_update on public.study_resources
  as permissive for update to authenticated
  using (public.has_attendance_role(array['platform_admin', 'attendance_admin']))
  with check (public.has_attendance_role(array['platform_admin', 'attendance_admin']));
create policy study_resources_admin_content_update_guard on public.study_resources
  as restrictive for update to public
  using (public.has_attendance_role(array['platform_admin', 'attendance_admin']))
  with check (public.has_attendance_role(array['platform_admin', 'attendance_admin']));

drop policy if exists study_resources_profile_owner_delete on public.study_resources;
drop policy if exists study_resources_admin_announcement_delete on public.study_resources;
drop policy if exists study_resources_profile_owner_delete_guard on public.study_resources;
create policy study_resources_admin_content_delete on public.study_resources
  as permissive for delete to authenticated
  using (public.has_attendance_role(array['platform_admin', 'attendance_admin']));
create policy study_resources_admin_content_delete_guard on public.study_resources
  as restrictive for delete to public
  using (public.has_attendance_role(array['platform_admin', 'attendance_admin']));

drop policy if exists study_resources_objects_insert on storage.objects;
drop policy if exists study_resources_objects_insert_guard on storage.objects;
create policy study_resources_objects_insert on storage.objects
  as permissive for insert to authenticated
  with check (
    bucket_id = 'study-resources'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.has_attendance_role(array['platform_admin', 'attendance_admin'])
  );
create policy study_resources_objects_insert_guard on storage.objects
  as restrictive for insert to public
  with check (
    bucket_id <> 'study-resources'
    or (
      (storage.foldername(name))[1] = (select auth.uid())::text
      and public.has_attendance_role(array['platform_admin', 'attendance_admin'])
    )
  );

drop policy if exists study_resources_objects_delete on storage.objects;
drop policy if exists study_resources_objects_delete_guard on storage.objects;
create policy study_resources_objects_delete on storage.objects
  as permissive for delete to authenticated
  using (
    bucket_id = 'study-resources'
    and public.has_attendance_role(array['platform_admin', 'attendance_admin'])
  );
create policy study_resources_objects_delete_guard on storage.objects
  as restrictive for delete to public
  using (
    bucket_id <> 'study-resources'
    or public.has_attendance_role(array['platform_admin', 'attendance_admin'])
  );

commit;
