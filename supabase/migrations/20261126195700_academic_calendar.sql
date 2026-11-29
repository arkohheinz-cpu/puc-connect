begin;

create table if not exists public.academic_calendar_events (
  id uuid primary key default gen_random_uuid(),
  title text not null check (btrim(title) <> ''),
  event_type text not null check (event_type in ('class', 'exam', 'registration', 'holiday', 'academic', 'other')),
  description text,
  section_id uuid references public.attendance_sections(id) on delete set null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  location text,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (starts_at < ends_at),
  check (event_type <> 'class' or section_id is not null)
);

create index if not exists academic_calendar_events_starts_at_idx
  on public.academic_calendar_events (starts_at);
create index if not exists academic_calendar_events_section_starts_at_idx
  on public.academic_calendar_events (section_id, starts_at);

alter table public.academic_calendar_events enable row level security;
grant select, insert, update, delete on public.academic_calendar_events to authenticated;

drop policy if exists academic_calendar_events_read on public.academic_calendar_events;
create policy academic_calendar_events_read on public.academic_calendar_events
  for select to authenticated
  using (section_id is null or public.can_view_attendance_section(section_id));

drop policy if exists academic_calendar_events_insert on public.academic_calendar_events;
create policy academic_calendar_events_insert on public.academic_calendar_events
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and (
      public.has_attendance_role(array['platform_admin', 'attendance_admin'])
      or (
        event_type = 'class'
        and section_id is not null
        and public.can_manage_attendance_section(section_id)
      )
    )
  );

drop policy if exists academic_calendar_events_update on public.academic_calendar_events;
create policy academic_calendar_events_update on public.academic_calendar_events
  for update to authenticated
  using (
    public.has_attendance_role(array['platform_admin', 'attendance_admin'])
    or (
      created_by = auth.uid()
      and event_type = 'class'
      and section_id is not null
      and public.can_manage_attendance_section(section_id)
    )
  )
  with check (
    public.has_attendance_role(array['platform_admin', 'attendance_admin'])
    or (
      created_by = auth.uid()
      and event_type = 'class'
      and section_id is not null
      and public.can_manage_attendance_section(section_id)
    )
  );

drop policy if exists academic_calendar_events_delete on public.academic_calendar_events;
create policy academic_calendar_events_delete on public.academic_calendar_events
  for delete to authenticated
  using (
    public.has_attendance_role(array['platform_admin', 'attendance_admin'])
    or (
      created_by = auth.uid()
      and event_type = 'class'
      and section_id is not null
      and public.can_manage_attendance_section(section_id)
    )
  );

create or replace function public.create_attendance_class(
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
declare
  v_term_id uuid;
  v_course_id uuid;
  v_section_id uuid;
begin
  if not public.has_attendance_role(array['platform_admin', 'attendance_admin']) then
    raise exception 'Only attendance administrators can create classes.';
  end if;

  if nullif(btrim(p_term_code), '') is null
    or nullif(btrim(p_term_title), '') is null
    or nullif(btrim(p_course_code), '') is null
    or nullif(btrim(p_course_title), '') is null
    or nullif(btrim(p_section_code), '') is null then
    raise exception 'Term, course, and section codes and titles are required.';
  end if;

  if p_term_starts_on is not null
    and p_term_ends_on is not null
    and p_term_starts_on > p_term_ends_on then
    raise exception 'The term start date must be before its end date.';
  end if;

  insert into public.attendance_terms (term_code, title, starts_on, ends_on)
  values (btrim(p_term_code), btrim(p_term_title), p_term_starts_on, p_term_ends_on)
  on conflict (term_code) do update
    set title = excluded.title,
        starts_on = coalesce(excluded.starts_on, attendance_terms.starts_on),
        ends_on = coalesce(excluded.ends_on, attendance_terms.ends_on)
  returning id into v_term_id;

  insert into public.attendance_courses (course_code, title)
  values (upper(btrim(p_course_code)), btrim(p_course_title))
  on conflict (course_code) do update
    set title = excluded.title
  returning id into v_course_id;

  insert into public.attendance_sections (term_id, course_id, section_code)
  values (v_term_id, v_course_id, btrim(p_section_code))
  on conflict (term_id, course_id, section_code) do update
    set section_code = excluded.section_code
  returning id into v_section_id;

  return v_section_id;
end;
$$;

revoke all on function public.create_attendance_class(text, text, date, date, text, text, text) from public;
grant execute on function public.create_attendance_class(text, text, date, date, text, text, text) to authenticated;

commit;
