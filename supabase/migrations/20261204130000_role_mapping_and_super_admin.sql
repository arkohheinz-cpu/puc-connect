begin;

drop policy if exists attendance_roles_read on public.attendance_roles;
create policy attendance_roles_read on public.attendance_roles
  for select to authenticated
  using (
    user_id = auth.uid()
    or public.has_attendance_role(array['platform_admin'])
  );

drop policy if exists attendance_roles_admin_manage on public.attendance_roles;
create policy attendance_roles_super_admin_manage on public.attendance_roles
  for all to authenticated
  using (public.has_attendance_role(array['platform_admin']))
  with check (public.has_attendance_role(array['platform_admin']));

drop policy if exists attendance_students_admin_manage on public.attendance_students;
create policy attendance_students_super_admin_manage on public.attendance_students
  for all to authenticated
  using (public.has_attendance_role(array['platform_admin']))
  with check (public.has_attendance_role(array['platform_admin']));

drop policy if exists attendance_terms_admin_manage on public.attendance_terms;
create policy attendance_terms_super_admin_manage on public.attendance_terms
  for all to authenticated
  using (public.has_attendance_role(array['platform_admin']))
  with check (public.has_attendance_role(array['platform_admin']));

drop policy if exists attendance_courses_admin_manage on public.attendance_courses;
create policy attendance_courses_super_admin_manage on public.attendance_courses
  for all to authenticated
  using (public.has_attendance_role(array['platform_admin']))
  with check (public.has_attendance_role(array['platform_admin']));

drop policy if exists attendance_sections_admin_manage on public.attendance_sections;
create policy attendance_sections_super_admin_manage on public.attendance_sections
  for all to authenticated
  using (public.has_attendance_role(array['platform_admin']))
  with check (public.has_attendance_role(array['platform_admin']));

drop policy if exists attendance_instructors_admin_manage on public.attendance_section_instructors;
create policy attendance_instructors_super_admin_manage on public.attendance_section_instructors
  for all to authenticated
  using (public.has_attendance_role(array['platform_admin']))
  with check (public.has_attendance_role(array['platform_admin']));

drop policy if exists attendance_enrollments_admin_manage on public.attendance_enrollments;
create policy attendance_enrollments_super_admin_manage on public.attendance_enrollments
  for all to authenticated
  using (public.has_attendance_role(array['platform_admin']))
  with check (public.has_attendance_role(array['platform_admin']));

alter function public.assign_attendance_instructor(uuid, text)
  rename to assign_attendance_instructor_super_admin_impl;
revoke all on function public.assign_attendance_instructor_super_admin_impl(uuid, text)
  from public, anon, authenticated, service_role;
create function public.assign_attendance_instructor(p_section_id uuid, p_email text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_attendance_role(array['platform_admin']) then
    raise exception 'Only a Super Admin can assign lecturers.';
  end if;
  return public.assign_attendance_instructor_super_admin_impl(p_section_id, p_email);
end;
$$;
revoke all on function public.assign_attendance_instructor(uuid, text) from public, anon;
grant execute on function public.assign_attendance_instructor(uuid, text) to authenticated, service_role;

alter function public.import_attendance_roster(jsonb, boolean, text)
  rename to import_attendance_roster_super_admin_impl;
revoke all on function public.import_attendance_roster_super_admin_impl(jsonb, boolean, text)
  from public, anon, authenticated, service_role;
create function public.import_attendance_roster(
  p_rows jsonb,
  p_replace_sections boolean default false,
  p_source_system text default 'registrar'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_attendance_role(array['platform_admin']) then
    raise exception 'Only a Super Admin can import Registrar rosters.';
  end if;
  return public.import_attendance_roster_super_admin_impl(p_rows, p_replace_sections, p_source_system);
end;
$$;
revoke all on function public.import_attendance_roster(jsonb, boolean, text) from public, anon;
grant execute on function public.import_attendance_roster(jsonb, boolean, text) to authenticated, service_role;

alter function public.create_attendance_class(text, text, date, date, text, text, text)
  rename to create_attendance_class_super_admin_impl;
revoke all on function public.create_attendance_class_super_admin_impl(text, text, date, date, text, text, text)
  from public, anon, authenticated, service_role;
create function public.create_attendance_class(
  p_term_code text,
  p_term_title text,
  p_term_starts_on date,
  p_term_ends_on date,
  p_course_code text,
  p_course_title text,
  p_section_code text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_attendance_role(array['platform_admin']) then
    raise exception 'Only a Super Admin can create classes.';
  end if;
  return public.create_attendance_class_super_admin_impl(
    p_term_code, p_term_title, p_term_starts_on, p_term_ends_on,
    p_course_code, p_course_title, p_section_code
  );
end;
$$;
revoke all on function public.create_attendance_class(text, text, date, date, text, text, text)
  from public, anon;
grant execute on function public.create_attendance_class(text, text, date, date, text, text, text)
  to authenticated, service_role;

alter function public.assign_course_rep(uuid, text)
  rename to assign_course_rep_super_admin_impl;
revoke all on function public.assign_course_rep_super_admin_impl(uuid, text)
  from public, anon, authenticated, service_role;
create function public.assign_course_rep(p_user_id uuid, p_class_assigned text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_attendance_role(array['platform_admin']) then
    raise exception 'Only a Super Admin can assign course representatives.';
  end if;
  perform public.assign_course_rep_super_admin_impl(p_user_id, p_class_assigned);
end;
$$;
revoke all on function public.assign_course_rep(uuid, text) from public, anon;
grant execute on function public.assign_course_rep(uuid, text) to authenticated, service_role;

alter function public.sync_attendance_student_genders(jsonb)
  rename to sync_attendance_student_genders_super_admin_impl;
revoke all on function public.sync_attendance_student_genders_super_admin_impl(jsonb)
  from public, anon, authenticated, service_role;
create function public.sync_attendance_student_genders(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_attendance_role(array['platform_admin']) then
    raise exception 'Only a Super Admin can import student gender details.';
  end if;
  return public.sync_attendance_student_genders_super_admin_impl(p_rows);
end;
$$;
revoke all on function public.sync_attendance_student_genders(jsonb) from public, anon;
grant execute on function public.sync_attendance_student_genders(jsonb) to authenticated, service_role;

commit;
