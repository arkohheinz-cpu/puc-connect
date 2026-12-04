begin;

alter table public.attendance_roles
  add column if not exists class_assigned text;

alter table public.attendance_roles
  drop constraint if exists attendance_roles_role_check;
alter table public.attendance_roles
  add constraint attendance_roles_role_check
  check (role in ('platform_admin', 'attendance_admin', 'lecturer', 'auditor', 'course_rep'));

alter table public.attendance_roles
  drop constraint if exists attendance_roles_course_rep_assignment_check;
alter table public.attendance_roles
  add constraint attendance_roles_course_rep_assignment_check
  check (
    (role = 'course_rep' and nullif(btrim(class_assigned), '') is not null)
    or (role <> 'course_rep' and class_assigned is null)
  );

create index if not exists attendance_roles_course_rep_class_idx
  on public.attendance_roles (upper(btrim(class_assigned)))
  where role = 'course_rep';

create or replace function public.user_is_course_rep_for_class(p_class_assigned text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
    and nullif(btrim(p_class_assigned), '') is not null
    and exists (
      select 1
      from public.attendance_roles r
      where r.user_id = auth.uid()
        and r.role = 'course_rep'
        and upper(btrim(r.class_assigned)) = upper(btrim(p_class_assigned))
    );
$$;

create or replace function public.user_is_enrolled_in_course_class(p_class_assigned text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
    and nullif(btrim(p_class_assigned), '') is not null
    and (
      exists (
        select 1
        from public.students profile
        where profile.user_id = auth.uid()
          and upper(btrim(coalesce(profile.year, ''))) = upper(btrim(p_class_assigned))
      )
      or exists (
        select 1
        from public.attendance_students s
        where s.auth_user_id = auth.uid()
          and s.is_active
          and upper(btrim(coalesce(s.year, ''))) = upper(btrim(p_class_assigned))
      )
      or exists (
        select 1
        from public.attendance_enrollments e
        join public.attendance_students s on s.id = e.student_id
        join public.attendance_sections section on section.id = e.section_id
        join public.attendance_courses course on course.id = section.course_id
        where s.auth_user_id = auth.uid()
          and s.is_active
          and e.status = 'active'
          and (
            upper(btrim(course.course_code)) = upper(btrim(p_class_assigned))
            or upper(btrim(section.section_code)) = upper(btrim(p_class_assigned))
          )
      )
    )
$$;

create or replace function public.can_manage_course_class(p_class_assigned text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.has_attendance_role(array['platform_admin', 'attendance_admin'])
    or public.user_is_course_rep_for_class(p_class_assigned);
$$;

create or replace function public.can_view_course_class(p_class_assigned text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.can_manage_course_class(p_class_assigned)
    or public.user_is_enrolled_in_course_class(p_class_assigned);
$$;

create or replace function public.list_course_class_section_ids(p_class_assigned text)
returns setof uuid
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.can_view_course_class(p_class_assigned) then
    raise exception 'You cannot view sections outside your assigned class.';
  end if;

  return query
    select distinct section.id
    from public.attendance_sections section
    join public.attendance_courses course on course.id = section.course_id
    where upper(btrim(section.section_code)) = upper(btrim(p_class_assigned))
      or upper(btrim(course.course_code)) = upper(btrim(p_class_assigned))
      or exists (
        select 1
        from public.attendance_enrollments e
        join public.attendance_students s on s.id = e.student_id
        where e.section_id = section.id
          and e.status = 'active'
          and upper(btrim(coalesce(s.year, ''))) = upper(btrim(p_class_assigned))
      );
end;
$$;

create or replace function public.can_manage_attendance_section(section_uuid uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.has_attendance_role(array['platform_admin', 'attendance_admin'])
    or exists (
      select 1 from public.attendance_section_instructors i
      where i.section_id = section_uuid and i.user_id = auth.uid()
    )
    or exists (
      select 1
      from public.attendance_roles r
      join public.attendance_sections section on section.id = section_uuid
      join public.attendance_courses course on course.id = section.course_id
      where r.user_id = auth.uid()
        and r.role = 'course_rep'
        and (
          upper(btrim(r.class_assigned)) = upper(btrim(section.section_code))
          or upper(btrim(r.class_assigned)) = upper(btrim(course.course_code))
          or exists (
            select 1
            from public.attendance_enrollments e
            join public.attendance_students s on s.id = e.student_id
            where e.section_id = section.id
              and e.status = 'active'
              and upper(btrim(coalesce(s.year, ''))) = upper(btrim(r.class_assigned))
          )
        )
    );
$$;

create or replace function public.can_view_attendance_section(section_uuid uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select public.has_attendance_role(array['platform_admin', 'attendance_admin', 'auditor'])
    or public.can_manage_attendance_section(section_uuid)
    or exists (
      select 1
      from public.attendance_enrollments e
      join public.attendance_students s on s.id = e.student_id
      where e.section_id = section_uuid
        and s.auth_user_id = auth.uid()
    );
$$;

drop policy if exists attendance_enrollments_read on public.attendance_enrollments;
create policy attendance_enrollments_read on public.attendance_enrollments
  for select to authenticated
  using (
    public.has_attendance_role(array['platform_admin', 'attendance_admin', 'auditor'])
    or public.can_manage_attendance_section(section_id)
    or public.is_linked_attendance_student(student_id)
  );

revoke all on function public.user_is_course_rep_for_class(text) from public;
revoke all on function public.user_is_enrolled_in_course_class(text) from public;
revoke all on function public.can_manage_course_class(text) from public;
revoke all on function public.can_view_course_class(text) from public;
revoke all on function public.list_course_class_section_ids(text) from public;
grant execute on function public.user_is_course_rep_for_class(text) to authenticated, service_role;
grant execute on function public.user_is_enrolled_in_course_class(text) to authenticated, service_role;
grant execute on function public.can_manage_course_class(text) to authenticated, service_role;
grant execute on function public.can_view_course_class(text) to authenticated, service_role;
grant execute on function public.list_course_class_section_ids(text) to authenticated, service_role;
grant execute on function public.can_manage_attendance_section(uuid) to authenticated, service_role;
grant execute on function public.can_view_attendance_section(uuid) to authenticated, service_role;

create table if not exists public.course_announcements (
  id uuid primary key default gen_random_uuid(),
  class_assigned text not null check (btrim(class_assigned) <> ''),
  title text not null check (btrim(title) <> ''),
  body text not null check (btrim(body) <> ''),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists course_announcements_class_created_idx
  on public.course_announcements (class_assigned, created_at desc);
alter table public.course_announcements enable row level security;
grant select, insert, update, delete on public.course_announcements to authenticated;

drop policy if exists course_announcements_read on public.course_announcements;
create policy course_announcements_read on public.course_announcements
  for select to authenticated
  using (public.can_view_course_class(class_assigned));
drop policy if exists course_announcements_insert on public.course_announcements;
create policy course_announcements_insert on public.course_announcements
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and public.can_manage_course_class(class_assigned)
  );
drop policy if exists course_announcements_update on public.course_announcements;
create policy course_announcements_update on public.course_announcements
  for update to authenticated
  using (public.can_manage_course_class(class_assigned))
  with check (public.can_manage_course_class(class_assigned));
drop policy if exists course_announcements_delete on public.course_announcements;
create policy course_announcements_delete on public.course_announcements
  for delete to authenticated
  using (public.can_manage_course_class(class_assigned));

create table if not exists public.course_class_status (
  id uuid primary key default gen_random_uuid(),
  class_assigned text not null check (btrim(class_assigned) <> ''),
  for_date date not null,
  status text not null check (status in ('holding', 'cancelled', 'lecturer_late')),
  updated_by uuid not null references auth.users(id) on delete cascade,
  updated_at timestamptz not null default now(),
  unique (class_assigned, for_date)
);
create index if not exists course_class_status_date_idx
  on public.course_class_status (for_date, class_assigned);
alter table public.course_class_status enable row level security;
grant select, insert, update, delete on public.course_class_status to authenticated;

drop policy if exists course_class_status_read on public.course_class_status;
create policy course_class_status_read on public.course_class_status
  for select to authenticated
  using (public.can_view_course_class(class_assigned));
drop policy if exists course_class_status_insert on public.course_class_status;
create policy course_class_status_insert on public.course_class_status
  for insert to authenticated
  with check (
    updated_by = auth.uid()
    and public.can_manage_course_class(class_assigned)
  );
drop policy if exists course_class_status_update on public.course_class_status;
create policy course_class_status_update on public.course_class_status
  for update to authenticated
  using (public.can_manage_course_class(class_assigned))
  with check (
    updated_by = auth.uid()
    and public.can_manage_course_class(class_assigned)
  );
drop policy if exists course_class_status_delete on public.course_class_status;
create policy course_class_status_delete on public.course_class_status
  for delete to authenticated
  using (public.can_manage_course_class(class_assigned));

create table if not exists public.course_timetable (
  id uuid primary key default gen_random_uuid(),
  class_assigned text not null check (btrim(class_assigned) <> ''),
  subject text not null check (btrim(subject) <> ''),
  weekday smallint not null check (weekday between 0 and 6),
  starts_at time not null,
  ends_at time not null,
  venue text not null check (btrim(venue) <> ''),
  lecturer text not null check (btrim(lecturer) <> ''),
  created_by uuid not null references auth.users(id) on delete cascade,
  updated_by uuid not null references auth.users(id) on delete cascade,
  updated_at timestamptz not null default now(),
  check (starts_at < ends_at)
);
create index if not exists course_timetable_class_weekday_idx
  on public.course_timetable (class_assigned, weekday, starts_at);
alter table public.course_timetable enable row level security;
grant select, insert, update, delete on public.course_timetable to authenticated;

drop policy if exists course_timetable_read on public.course_timetable;
create policy course_timetable_read on public.course_timetable
  for select to authenticated
  using (public.can_view_course_class(class_assigned));
drop policy if exists course_timetable_insert on public.course_timetable;
create policy course_timetable_insert on public.course_timetable
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and updated_by = auth.uid()
    and public.can_manage_course_class(class_assigned)
  );
drop policy if exists course_timetable_update on public.course_timetable;
create policy course_timetable_update on public.course_timetable
  for update to authenticated
  using (public.can_manage_course_class(class_assigned))
  with check (
    updated_by = auth.uid()
    and public.can_manage_course_class(class_assigned)
  );
drop policy if exists course_timetable_delete on public.course_timetable;
create policy course_timetable_delete on public.course_timetable
  for delete to authenticated
  using (public.can_manage_course_class(class_assigned));

create table if not exists public.course_live_updates (
  id uuid primary key default gen_random_uuid(),
  class_assigned text not null check (btrim(class_assigned) <> ''),
  message text not null check (btrim(message) <> '' and length(message) <= 500),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists course_live_updates_class_created_idx
  on public.course_live_updates (class_assigned, created_at desc);
alter table public.course_live_updates enable row level security;
grant select, insert, update, delete on public.course_live_updates to authenticated;

drop policy if exists course_live_updates_read on public.course_live_updates;
create policy course_live_updates_read on public.course_live_updates
  for select to authenticated
  using (public.can_view_course_class(class_assigned));
drop policy if exists course_live_updates_insert on public.course_live_updates;
create policy course_live_updates_insert on public.course_live_updates
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and public.can_manage_course_class(class_assigned)
  );
drop policy if exists course_live_updates_update on public.course_live_updates;
create policy course_live_updates_update on public.course_live_updates
  for update to authenticated
  using (public.can_manage_course_class(class_assigned))
  with check (public.can_manage_course_class(class_assigned));
drop policy if exists course_live_updates_delete on public.course_live_updates;
create policy course_live_updates_delete on public.course_live_updates
  for delete to authenticated
  using (public.can_manage_course_class(class_assigned));

create or replace function public.assign_course_rep(p_user_id uuid, p_class_assigned text)
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
begin
  if not public.has_attendance_role(array['platform_admin', 'attendance_admin']) then
    raise exception 'Only administrators can assign course representatives.';
  end if;
  if p_user_id is null or nullif(btrim(p_class_assigned), '') is null then
    raise exception 'Select a linked student and an assigned class or course.';
  end if;
  if not exists (
    select 1 from public.attendance_students
    where auth_user_id = p_user_id and is_active
  ) then
    raise exception 'The selected account has no active linked Registrar student record.';
  end if;
  if not (
    exists (
      select 1 from public.attendance_courses
      where upper(btrim(course_code)) = upper(btrim(p_class_assigned))
    )
    or exists (
      select 1 from public.attendance_sections
      where upper(btrim(section_code)) = upper(btrim(p_class_assigned))
    )
    or exists (
      select 1 from public.attendance_students
      where is_active and upper(btrim(coalesce(year, ''))) = upper(btrim(p_class_assigned))
    )
  ) then
    raise exception 'The assigned class or course does not match an imported section, course, or student level.';
  end if;

  insert into public.attendance_roles (user_id, role, class_assigned)
  values (p_user_id, 'course_rep', btrim(p_class_assigned))
  on conflict (user_id, role) do update
    set class_assigned = excluded.class_assigned;
end;
$$;

revoke all on function public.assign_course_rep(uuid, text) from public;
grant execute on function public.assign_course_rep(uuid, text) to authenticated;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'attendance_roles'
    ) then
      alter publication supabase_realtime add table public.attendance_roles;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'attendance_sessions'
    ) then
      alter publication supabase_realtime add table public.attendance_sessions;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'course_announcements'
    ) then
      alter publication supabase_realtime add table public.course_announcements;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'course_class_status'
    ) then
      alter publication supabase_realtime add table public.course_class_status;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'course_timetable'
    ) then
      alter publication supabase_realtime add table public.course_timetable;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'course_live_updates'
    ) then
      alter publication supabase_realtime add table public.course_live_updates;
    end if;
  end if;
end;
$$;

commit;
