begin;

drop policy if exists study_resources_access_select on public.study_resources;
create policy study_resources_access_select on public.study_resources
  as permissive for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.can_access_study_resource(program, audience)
    or (
      kind = 'announcement'
      and public.has_attendance_role(array['platform_admin', 'attendance_admin'])
    )
  );

drop policy if exists study_resources_access_select_guard on public.study_resources;
create policy study_resources_access_select_guard on public.study_resources
  as restrictive for select to public
  using (
    (select auth.uid()) is not null
    and (
      user_id = (select auth.uid())
      or public.can_access_study_resource(program, audience)
      or (
        kind = 'announcement'
        and public.has_attendance_role(array['platform_admin', 'attendance_admin'])
      )
    )
  );

drop policy if exists study_resources_profile_owner_insert_guard on public.study_resources;
create policy study_resources_profile_owner_insert_guard on public.study_resources
  as restrictive for insert to public
  with check (
    user_id = (select auth.uid())
    and (
      (
        kind = 'announcement'
        and public.has_attendance_role(array['platform_admin', 'attendance_admin'])
      )
      or (
        kind <> 'announcement'
        and (select public.current_user_has_student_profile())
      )
    )
  );

drop policy if exists study_resources_admin_announcement_insert on public.study_resources;
create policy study_resources_admin_announcement_insert on public.study_resources
  as permissive for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and kind = 'announcement'
    and public.has_attendance_role(array['platform_admin', 'attendance_admin'])
  );

drop policy if exists study_resources_profile_owner_update on public.study_resources;
create policy study_resources_profile_owner_update on public.study_resources
  as permissive for update to authenticated
  using (user_id = (select auth.uid()) and kind <> 'announcement')
  with check (user_id = (select auth.uid()) and kind <> 'announcement');

drop policy if exists study_resources_admin_announcement_update on public.study_resources;
create policy study_resources_admin_announcement_update on public.study_resources
  as permissive for update to authenticated
  using (
    kind = 'announcement'
    and public.has_attendance_role(array['platform_admin', 'attendance_admin'])
  )
  with check (
    kind = 'announcement'
    and public.has_attendance_role(array['platform_admin', 'attendance_admin'])
  );

drop policy if exists study_resources_profile_owner_update_guard on public.study_resources;
create policy study_resources_profile_owner_update_guard on public.study_resources
  as restrictive for update to public
  using (
    (
      user_id = (select auth.uid())
      and kind <> 'announcement'
    )
    or (
      kind = 'announcement'
      and public.has_attendance_role(array['platform_admin', 'attendance_admin'])
    )
  )
  with check (
    (
      user_id = (select auth.uid())
      and kind <> 'announcement'
    )
    or (
      kind = 'announcement'
      and public.has_attendance_role(array['platform_admin', 'attendance_admin'])
    )
  );

drop policy if exists study_resources_profile_owner_delete on public.study_resources;
create policy study_resources_profile_owner_delete on public.study_resources
  as permissive for delete to authenticated
  using (user_id = (select auth.uid()) and kind <> 'announcement');

drop policy if exists study_resources_admin_announcement_delete on public.study_resources;
create policy study_resources_admin_announcement_delete on public.study_resources
  as permissive for delete to authenticated
  using (
    kind = 'announcement'
    and public.has_attendance_role(array['platform_admin', 'attendance_admin'])
  );

drop policy if exists study_resources_profile_owner_delete_guard on public.study_resources;
create policy study_resources_profile_owner_delete_guard on public.study_resources
  as restrictive for delete to public
  using (
    (
      user_id = (select auth.uid())
      and kind <> 'announcement'
    )
    or (
      kind = 'announcement'
      and public.has_attendance_role(array['platform_admin', 'attendance_admin'])
    )
  );

commit;
