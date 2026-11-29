begin;

create table if not exists public.attendance_roles (
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('platform_admin', 'attendance_admin', 'lecturer', 'auditor')),
  created_at timestamptz not null default now(),
  primary key (user_id, role)
);

create table if not exists public.attendance_students (
  id uuid primary key default gen_random_uuid(),
  student_number text not null check (student_number = btrim(student_number) and student_number <> ''),
  full_name text not null check (btrim(full_name) <> ''),
  email text,
  program text,
  department text,
  year text,
  auth_user_id uuid unique references auth.users(id) on delete set null,
  source_system text not null default 'registrar',
  is_active boolean not null default true,
  synced_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists attendance_students_number_idx
  on public.attendance_students (upper(student_number));
create index if not exists attendance_students_name_idx
  on public.attendance_students (full_name);

create table if not exists public.attendance_terms (
  id uuid primary key default gen_random_uuid(),
  term_code text not null unique,
  title text not null default '',
  starts_on date,
  ends_on date,
  created_at timestamptz not null default now(),
  check (starts_on is null or ends_on is null or starts_on <= ends_on)
);

create table if not exists public.attendance_courses (
  id uuid primary key default gen_random_uuid(),
  course_code text not null unique,
  title text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.attendance_sections (
  id uuid primary key default gen_random_uuid(),
  term_id uuid not null references public.attendance_terms(id),
  course_id uuid not null references public.attendance_courses(id),
  section_code text not null,
  external_section_id text,
  created_at timestamptz not null default now(),
  unique (term_id, course_id, section_code)
);
create index if not exists attendance_sections_term_idx
  on public.attendance_sections (term_id, course_id);

create table if not exists public.attendance_section_instructors (
  section_id uuid not null references public.attendance_sections(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (section_id, user_id)
);
create index if not exists attendance_section_instructors_user_idx
  on public.attendance_section_instructors (user_id, section_id);

create table if not exists public.attendance_enrollments (
  section_id uuid not null references public.attendance_sections(id) on delete cascade,
  student_id uuid not null references public.attendance_students(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'withdrawn')),
  source_system text not null default 'registrar',
  synced_at timestamptz not null default now(),
  primary key (section_id, student_id)
);
create index if not exists attendance_enrollments_student_idx
  on public.attendance_enrollments (student_id, status, section_id);

create table if not exists public.attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  section_id uuid not null references public.attendance_sections(id),
  title text not null default '',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  time_zone text not null default 'Africa/Accra',
  late_after_minutes integer not null default 15 check (late_after_minutes between 0 and 720),
  status text not null default 'scheduled' check (status in ('scheduled', 'open', 'closed', 'cancelled')),
  source_system text,
  external_session_id text,
  created_by uuid not null references auth.users(id),
  finalized_by uuid references auth.users(id),
  finalized_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (starts_at < ends_at),
  check ((source_system is null and external_session_id is null)
    or (btrim(source_system) <> '' and btrim(external_session_id) <> ''))
);
create unique index if not exists attendance_sessions_external_idx
  on public.attendance_sessions (source_system, external_session_id)
  where source_system is not null and external_session_id is not null;
create index if not exists attendance_sessions_section_start_idx
  on public.attendance_sessions (section_id, starts_at desc);

create table if not exists public.attendance_import_runs (
  id uuid primary key default gen_random_uuid(),
  source_system text not null,
  import_type text not null check (import_type in ('roster', 'events')),
  status text not null default 'processing' check (status in ('processing', 'completed', 'completed_with_errors', 'failed')),
  received_count integer not null default 0,
  inserted_count integer not null default 0,
  duplicate_count integer not null default 0,
  processed_count integer not null default 0,
  rejected_count integer not null default 0,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  error_summary text
);
create index if not exists attendance_import_runs_started_idx
  on public.attendance_import_runs (started_at desc);

create table if not exists public.attendance_events (
  id uuid primary key default gen_random_uuid(),
  import_run_id uuid not null references public.attendance_import_runs(id),
  source_system text not null,
  external_event_id text not null,
  student_number text not null,
  external_session_id text not null,
  event_type text not null check (event_type in ('check_in', 'check_out')),
  occurred_at timestamptz not null,
  received_at timestamptz not null default now(),
  student_id uuid references public.attendance_students(id),
  session_id uuid references public.attendance_sessions(id),
  processing_status text not null default 'pending' check (processing_status in ('pending', 'processed', 'unmatched', 'rejected')),
  error_message text,
  source_payload jsonb not null default '{}'::jsonb,
  unique (source_system, external_event_id)
);
create index if not exists attendance_events_run_idx
  on public.attendance_events (import_run_id, processing_status);
create index if not exists attendance_events_session_idx
  on public.attendance_events (session_id, occurred_at);

create table if not exists public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.attendance_sessions(id) on delete cascade,
  student_id uuid not null references public.attendance_students(id),
  status text not null check (status in ('present', 'late', 'absent', 'excused')),
  source text not null check (source in ('external', 'manual', 'finalization')),
  first_check_in_at timestamptz,
  marked_by uuid references auth.users(id),
  reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (session_id, student_id)
);
create index if not exists attendance_records_student_idx
  on public.attendance_records (student_id, updated_at desc);
create index if not exists attendance_records_session_status_idx
  on public.attendance_records (session_id, status);

create table if not exists public.attendance_audit_log (
  id bigint generated always as identity primary key,
  record_id uuid not null,
  session_id uuid not null,
  student_id uuid not null,
  action text not null check (action in ('insert', 'update')),
  actor_user_id uuid references auth.users(id),
  actor_source text not null,
  reason text,
  before_state jsonb,
  after_state jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists attendance_audit_session_idx
  on public.attendance_audit_log (session_id, created_at desc);
create index if not exists attendance_audit_student_idx
  on public.attendance_audit_log (student_id, created_at desc);

create or replace function public.has_attendance_role(required_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.attendance_roles
    where user_id = auth.uid()
      and role = any(required_roles)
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
    or exists (
      select 1 from public.attendance_section_instructors i
      where i.section_id = section_uuid and i.user_id = auth.uid()
    )
    or exists (
      select 1
      from public.attendance_enrollments e
      join public.attendance_students s on s.id = e.student_id
      where e.section_id = section_uuid
        and s.auth_user_id = auth.uid()
    );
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
    );
$$;

create or replace function public.is_linked_attendance_student(student_uuid uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.attendance_students s
    where s.id = student_uuid and s.auth_user_id = auth.uid()
  );
$$;

create or replace function public.log_attendance_record_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.attendance_audit_log (
    record_id, session_id, student_id, action, actor_user_id, actor_source,
    reason, before_state, after_state
  )
  values (
    new.id, new.session_id, new.student_id, lower(tg_op), auth.uid(),
    coalesce(auth.role(), 'system'), new.reason,
    case when tg_op = 'UPDATE' then to_jsonb(old) else null end,
    to_jsonb(new)
  );
  return new;
end;
$$;

drop trigger if exists attendance_record_audit on public.attendance_records;
create trigger attendance_record_audit
after insert or update on public.attendance_records
for each row execute function public.log_attendance_record_change();

alter table public.attendance_roles enable row level security;
alter table public.attendance_students enable row level security;
alter table public.attendance_terms enable row level security;
alter table public.attendance_courses enable row level security;
alter table public.attendance_sections enable row level security;
alter table public.attendance_section_instructors enable row level security;
alter table public.attendance_enrollments enable row level security;
alter table public.attendance_sessions enable row level security;
alter table public.attendance_import_runs enable row level security;
alter table public.attendance_events enable row level security;
alter table public.attendance_records enable row level security;
alter table public.attendance_audit_log enable row level security;

grant select, insert, update, delete on public.attendance_roles to authenticated;
grant select, insert, update, delete on public.attendance_students to authenticated;
grant select, insert, update, delete on public.attendance_terms to authenticated;
grant select, insert, update, delete on public.attendance_courses to authenticated;
grant select, insert, update, delete on public.attendance_sections to authenticated;
grant select, insert, update, delete on public.attendance_section_instructors to authenticated;
grant select, insert, update, delete on public.attendance_enrollments to authenticated;
grant select, insert, update, delete on public.attendance_sessions to authenticated;
grant select on public.attendance_import_runs to authenticated;
grant select on public.attendance_events to authenticated;
grant select on public.attendance_records to authenticated;
grant select on public.attendance_audit_log to authenticated;

drop policy if exists attendance_roles_read on public.attendance_roles;
create policy attendance_roles_read on public.attendance_roles
  for select to authenticated
  using (user_id = auth.uid() or public.has_attendance_role(array['platform_admin', 'attendance_admin']));
drop policy if exists attendance_roles_admin_manage on public.attendance_roles;
create policy attendance_roles_admin_manage on public.attendance_roles
  for all to authenticated
  using (public.has_attendance_role(array['platform_admin', 'attendance_admin']))
  with check (public.has_attendance_role(array['platform_admin', 'attendance_admin']));

drop policy if exists attendance_students_read on public.attendance_students;
create policy attendance_students_read on public.attendance_students
  for select to authenticated
  using (
    auth_user_id = auth.uid()
    or public.has_attendance_role(array['platform_admin', 'attendance_admin', 'auditor'])
    or exists (
      select 1 from public.attendance_enrollments e
      where e.student_id = id
        and public.can_manage_attendance_section(e.section_id)
    )
  );
drop policy if exists attendance_students_admin_manage on public.attendance_students;
create policy attendance_students_admin_manage on public.attendance_students
  for all to authenticated
  using (public.has_attendance_role(array['platform_admin', 'attendance_admin']))
  with check (public.has_attendance_role(array['platform_admin', 'attendance_admin']));

drop policy if exists attendance_terms_read on public.attendance_terms;
create policy attendance_terms_read on public.attendance_terms
  for select to authenticated using (true);
drop policy if exists attendance_terms_admin_manage on public.attendance_terms;
create policy attendance_terms_admin_manage on public.attendance_terms
  for all to authenticated
  using (public.has_attendance_role(array['platform_admin', 'attendance_admin']))
  with check (public.has_attendance_role(array['platform_admin', 'attendance_admin']));

drop policy if exists attendance_courses_read on public.attendance_courses;
create policy attendance_courses_read on public.attendance_courses
  for select to authenticated using (true);
drop policy if exists attendance_courses_admin_manage on public.attendance_courses;
create policy attendance_courses_admin_manage on public.attendance_courses
  for all to authenticated
  using (public.has_attendance_role(array['platform_admin', 'attendance_admin']))
  with check (public.has_attendance_role(array['platform_admin', 'attendance_admin']));

drop policy if exists attendance_sections_read on public.attendance_sections;
create policy attendance_sections_read on public.attendance_sections
  for select to authenticated using (public.can_view_attendance_section(id));
drop policy if exists attendance_sections_admin_manage on public.attendance_sections;
create policy attendance_sections_admin_manage on public.attendance_sections
  for all to authenticated
  using (public.has_attendance_role(array['platform_admin', 'attendance_admin']))
  with check (public.has_attendance_role(array['platform_admin', 'attendance_admin']));

drop policy if exists attendance_instructors_read on public.attendance_section_instructors;
create policy attendance_instructors_read on public.attendance_section_instructors
  for select to authenticated
  using (user_id = auth.uid() or public.has_attendance_role(array['platform_admin', 'attendance_admin']));
drop policy if exists attendance_instructors_admin_manage on public.attendance_section_instructors;
create policy attendance_instructors_admin_manage on public.attendance_section_instructors
  for all to authenticated
  using (public.has_attendance_role(array['platform_admin', 'attendance_admin']))
  with check (public.has_attendance_role(array['platform_admin', 'attendance_admin']));

drop policy if exists attendance_enrollments_read on public.attendance_enrollments;
create policy attendance_enrollments_read on public.attendance_enrollments
  for select to authenticated
  using (
    public.has_attendance_role(array['platform_admin', 'attendance_admin', 'auditor'])
    or exists (
      select 1 from public.attendance_section_instructors i
      where i.section_id = attendance_enrollments.section_id and i.user_id = auth.uid()
    )
    or exists (
      select 1
      where public.is_linked_attendance_student(attendance_enrollments.student_id)
    )
  );
drop policy if exists attendance_enrollments_admin_manage on public.attendance_enrollments;
create policy attendance_enrollments_admin_manage on public.attendance_enrollments
  for all to authenticated
  using (public.has_attendance_role(array['platform_admin', 'attendance_admin']))
  with check (public.has_attendance_role(array['platform_admin', 'attendance_admin']));

drop policy if exists attendance_sessions_read on public.attendance_sessions;
create policy attendance_sessions_read on public.attendance_sessions
  for select to authenticated using (public.can_view_attendance_section(section_id));
drop policy if exists attendance_sessions_staff_insert on public.attendance_sessions;
create policy attendance_sessions_staff_insert on public.attendance_sessions
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and status = 'open'
    and finalized_by is null
    and finalized_at is null
    and public.can_manage_attendance_section(section_id)
  );

drop policy if exists attendance_import_runs_staff_read on public.attendance_import_runs;
create policy attendance_import_runs_staff_read on public.attendance_import_runs
  for select to authenticated
  using (public.has_attendance_role(array['platform_admin', 'attendance_admin', 'auditor']));
drop policy if exists attendance_events_staff_read on public.attendance_events;
create policy attendance_events_staff_read on public.attendance_events
  for select to authenticated
  using (
    public.has_attendance_role(array['platform_admin', 'attendance_admin', 'auditor'])
    or (session_id is not null and public.can_manage_attendance_section(
      (select s.section_id from public.attendance_sessions s where s.id = session_id)
    ))
  );

drop policy if exists attendance_records_read on public.attendance_records;
create policy attendance_records_read on public.attendance_records
  for select to authenticated
  using (
    public.has_attendance_role(array['platform_admin', 'attendance_admin', 'auditor'])
    or exists (
      select 1 from public.attendance_sessions s
      where s.id = session_id and public.can_manage_attendance_section(s.section_id)
    )
    or public.is_linked_attendance_student(student_id)
  );

drop policy if exists attendance_audit_read on public.attendance_audit_log;
create policy attendance_audit_read on public.attendance_audit_log
  for select to authenticated
  using (
    public.has_attendance_role(array['platform_admin', 'attendance_admin', 'auditor'])
    or exists (
      select 1 from public.attendance_sessions s
      where s.id = session_id and public.can_manage_attendance_section(s.section_id)
    )
  );

revoke all on function public.has_attendance_role(text[]) from public;
revoke all on function public.can_view_attendance_section(uuid) from public;
revoke all on function public.can_manage_attendance_section(uuid) from public;
revoke all on function public.is_linked_attendance_student(uuid) from public;
grant execute on function public.has_attendance_role(text[]) to authenticated, service_role;
grant execute on function public.can_view_attendance_section(uuid) to authenticated, service_role;
grant execute on function public.can_manage_attendance_section(uuid) to authenticated, service_role;
grant execute on function public.is_linked_attendance_student(uuid) to authenticated, service_role;

commit;
