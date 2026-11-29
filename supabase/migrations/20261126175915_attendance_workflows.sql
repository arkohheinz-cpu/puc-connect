begin;

alter table public.attendance_import_runs
  add column if not exists external_batch_id text;
alter table public.attendance_import_runs
  add column if not exists payload_hash text;
create unique index if not exists attendance_import_runs_batch_idx
  on public.attendance_import_runs (source_system, external_batch_id)
  where external_batch_id is not null;

grant all on public.attendance_roles to service_role;
grant all on public.attendance_students to service_role;
grant all on public.attendance_terms to service_role;
grant all on public.attendance_courses to service_role;
grant all on public.attendance_sections to service_role;
grant all on public.attendance_section_instructors to service_role;
grant all on public.attendance_enrollments to service_role;
grant all on public.attendance_sessions to service_role;
grant all on public.attendance_import_runs to service_role;
grant all on public.attendance_events to service_role;
grant all on public.attendance_records to service_role;
grant all on public.attendance_audit_log to service_role;

create or replace function public.link_attendance_student(p_student_number text)
returns uuid
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_email text;
  v_confirmed_at timestamptz;
  v_student_id uuid;
begin
  if v_user_id is null then
    raise exception 'Sign in before linking your university student number.';
  end if;

  select u.email, u.email_confirmed_at
    into v_email, v_confirmed_at
  from auth.users u
  where u.id = v_user_id;

  if v_email is null or v_confirmed_at is null then
    raise exception 'Verify the email address on your PU Circle account before linking.';
  end if;

  update public.attendance_students s
  set auth_user_id = v_user_id, updated_at = now()
  where upper(s.student_number) = upper(btrim(p_student_number))
    and lower(s.email) = lower(v_email)
    and s.is_active
    and (s.auth_user_id is null or s.auth_user_id = v_user_id)
  returning s.id into v_student_id;

  if v_student_id is null then
    raise exception 'No unlinked active roster record matches that number and your verified account email. Contact the Registrar or attendance administrator.';
  end if;

  return v_student_id;
end;
$$;

create or replace function public.assign_attendance_instructor(p_section_id uuid, p_email text)
returns uuid
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_user_id uuid;
begin
  if not public.has_attendance_role(array['platform_admin', 'attendance_admin']) then
    raise exception 'Only an attendance administrator can assign lecturers.';
  end if;
  select u.id into v_user_id
  from auth.users u
  where lower(u.email) = lower(btrim(p_email))
    and u.email_confirmed_at is not null;
  if v_user_id is null then
    raise exception 'No verified PU Circle account matches that email address.';
  end if;

  insert into public.attendance_roles (user_id, role)
  values (v_user_id, 'lecturer')
  on conflict do nothing;
  insert into public.attendance_section_instructors (section_id, user_id)
  values (p_section_id, v_user_id)
  on conflict do nothing;
  return v_user_id;
end;
$$;

create or replace function public.import_attendance_roster(
  p_rows jsonb,
  p_replace_sections boolean default false,
  p_source_system text default 'registrar'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_received integer;
  v_run_id uuid;
  v_student_count integer;
  v_section_count integer;
  v_enrollment_count integer;
begin
  if not public.has_attendance_role(array['platform_admin', 'attendance_admin']) then
    raise exception 'Only an attendance administrator can import Registrar rosters.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('attendance_roster_import', 0));
  if p_rows is null or jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'Roster import must be a JSON array.';
  end if;
  if jsonb_array_length(p_rows) < 1 or jsonb_array_length(p_rows) > 25000 then
    raise exception 'Roster import must contain between 1 and 25000 rows.';
  end if;
  if p_source_system is null or btrim(p_source_system) = '' then
    raise exception 'A roster source system is required.';
  end if;

  create temporary table attendance_roster_stage on commit drop as
  select distinct
    upper(btrim(x.student_number)) as student_number,
    btrim(x.student_name) as student_name,
    nullif(lower(btrim(x.student_email)), '') as student_email,
    upper(btrim(x.course_code)) as course_code,
    coalesce(btrim(x.course_title), '') as course_title,
    upper(btrim(x.section_code)) as section_code,
    upper(btrim(x.term_code)) as term_code,
    coalesce(btrim(x.term_title), '') as term_title,
    x.term_start as term_start,
    x.term_end as term_end,
    nullif(btrim(x.program), '') as program,
    nullif(btrim(x.department), '') as department,
    nullif(btrim(x.year), '') as year,
    nullif(btrim(x.external_section_id), '') as external_section_id
  from jsonb_to_recordset(p_rows) as x(
    student_number text, student_name text, student_email text,
    course_code text, course_title text, section_code text, term_code text,
    term_title text, term_start date, term_end date, program text,
    department text, year text, external_section_id text
  );

  select count(*) into v_received from attendance_roster_stage;
  if v_received = 0 then
    raise exception 'Roster import contains no usable rows.';
  end if;
  if exists (
    select 1 from attendance_roster_stage
    where student_number is null or student_number = ''
      or student_name is null or student_name = ''
      or course_code is null or course_code = ''
      or section_code is null or section_code = ''
      or term_code is null or term_code = ''
      or (term_start is not null and term_end is not null and term_start > term_end)
      or (student_email is not null and student_email !~* '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$')
  ) then
    raise exception 'Every row needs student number/name, course/section and term codes; check email and date fields.';
  end if;
  if exists (
    select 1 from attendance_roster_stage
    group by term_code
    having count(distinct term_start) > 1 or count(distinct term_end) > 1
  ) then
    raise exception 'Rows for a term must use consistent term dates.';
  end if;
  if exists (
    select 1 from attendance_roster_stage
    group by term_code
    having count(distinct term_title) > 1
  ) then
    raise exception 'Rows for a term must use a consistent term title.';
  end if;
  if exists (
    select 1 from attendance_roster_stage
    group by course_code
    having count(distinct course_title) > 1
  ) then
    raise exception 'Rows for a course must use a consistent course title.';
  end if;
  if exists (
    select 1 from attendance_roster_stage
    group by student_number
    having count(distinct student_name) > 1
      or count(distinct student_email) > 1
      or count(distinct program) > 1
      or count(distinct department) > 1
      or count(distinct year) > 1
  ) then
    raise exception 'Rows for a student number must use consistent identity and program details.';
  end if;
  if exists (
    select 1 from attendance_roster_stage
    group by term_code, course_code, section_code
    having count(distinct external_section_id) > 1
  ) then
    raise exception 'Rows for a section must use a consistent external section ID.';
  end if;

  insert into public.attendance_import_runs (
    source_system, import_type, status, received_count, started_at
  )
  values (p_source_system, 'roster', 'processing', v_received, now())
  returning id into v_run_id;

  insert into public.attendance_students (
    student_number, full_name, email, program, department, year,
    source_system, is_active, synced_at, updated_at
  )
  select student_number, max(student_name), max(student_email),
    max(program), max(department), max(year), p_source_system, true, now(), now()
  from attendance_roster_stage
  group by student_number
  on conflict (upper(student_number)) do update
  set full_name = excluded.full_name,
      email = coalesce(excluded.email, attendance_students.email),
      program = coalesce(excluded.program, attendance_students.program),
      department = coalesce(excluded.department, attendance_students.department),
      year = coalesce(excluded.year, attendance_students.year),
      source_system = excluded.source_system,
      is_active = true,
      synced_at = now(),
      updated_at = now();
  get diagnostics v_student_count = row_count;

  insert into public.attendance_terms (term_code, title, starts_on, ends_on)
  select term_code, max(term_title), min(term_start), max(term_end)
  from attendance_roster_stage
  group by term_code
  on conflict (term_code) do update
  set title = coalesce(nullif(excluded.title, ''), attendance_terms.title),
      starts_on = coalesce(excluded.starts_on, attendance_terms.starts_on),
      ends_on = coalesce(excluded.ends_on, attendance_terms.ends_on);

  insert into public.attendance_courses (course_code, title)
  select course_code, max(course_title)
  from attendance_roster_stage
  group by course_code
  on conflict (course_code) do update
  set title = coalesce(nullif(excluded.title, ''), attendance_courses.title);

  insert into public.attendance_sections (term_id, course_id, section_code, external_section_id)
  select distinct t.id, c.id, r.section_code, r.external_section_id
  from attendance_roster_stage r
  join public.attendance_terms t on t.term_code = r.term_code
  join public.attendance_courses c on c.course_code = r.course_code
  on conflict (term_id, course_id, section_code) do update
  set external_section_id = coalesce(excluded.external_section_id, attendance_sections.external_section_id);
  get diagnostics v_section_count = row_count;

  if p_replace_sections then
    update public.attendance_enrollments e
    set status = 'withdrawn', synced_at = now()
    where e.status = 'active'
      and exists (
        select 1
        from public.attendance_sections s
        join public.attendance_courses c on c.id = s.course_id
        join public.attendance_terms t on t.id = s.term_id
        join attendance_roster_stage r
          on r.course_code = c.course_code
         and r.term_code = t.term_code
         and r.section_code = s.section_code
        where s.id = e.section_id
      )
      and not exists (
        select 1
        from public.attendance_students st
        join attendance_roster_stage r
          on r.student_number = st.student_number
         and r.course_code = (
           select c.course_code from public.attendance_courses c
           join public.attendance_sections s on s.course_id = c.id
           where s.id = e.section_id
         )
        where st.id = e.student_id
          and r.term_code = (
            select t.term_code from public.attendance_terms t
            join public.attendance_sections s on s.term_id = t.id
            where s.id = e.section_id
          )
          and r.section_code = (
            select s.section_code from public.attendance_sections s where s.id = e.section_id
          )
      );
  end if;

  insert into public.attendance_enrollments (section_id, student_id, status, source_system, synced_at)
  select distinct s.id, st.id, 'active', p_source_system, now()
  from attendance_roster_stage r
  join public.attendance_terms t on t.term_code = r.term_code
  join public.attendance_courses c on c.course_code = r.course_code
  join public.attendance_sections s
    on s.term_id = t.id and s.course_id = c.id and s.section_code = r.section_code
  join public.attendance_students st on upper(st.student_number) = r.student_number
  on conflict (section_id, student_id) do update
  set status = 'active', source_system = excluded.source_system, synced_at = now();
  get diagnostics v_enrollment_count = row_count;

  update public.attendance_import_runs
  set status = 'completed', inserted_count = v_enrollment_count,
      completed_at = now()
  where id = v_run_id;

  return jsonb_build_object(
    'importRunId', v_run_id,
    'receivedCount', v_received,
    'studentRowsUpserted', v_student_count,
    'sectionsUpserted', v_section_count,
    'enrollmentsUpserted', v_enrollment_count,
    'withdrawnMissingEnrollments', p_replace_sections
  );
end;
$$;

create or replace function public.mark_attendance(
  p_session_id uuid,
  p_student_id uuid,
  p_status text,
  p_reason text default null
)
returns public.attendance_records
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session public.attendance_sessions%rowtype;
  v_record public.attendance_records%rowtype;
  v_admin boolean := public.has_attendance_role(array['platform_admin', 'attendance_admin']);
begin
  if auth.uid() is null then
    raise exception 'Sign in before changing attendance.';
  end if;
  select * into v_session
  from public.attendance_sessions
  where id = p_session_id
  for update;
  if not found or not public.can_manage_attendance_section(v_session.section_id) then
    raise exception 'You are not assigned to manage this class.';
  end if;
  if p_status is null or p_status not in ('present', 'late', 'absent', 'excused') then
    raise exception 'Invalid attendance status.';
  end if;
  if v_session.status not in ('open', 'closed')
      or (v_session.status = 'closed' and not v_admin) then
    raise exception 'Only open sessions can be marked; only attendance administrators can correct closed sessions.';
  end if;
  if v_session.status = 'open' and p_status = 'absent' then
    raise exception 'Absences are created only when an authorized lecturer finalizes the session.';
  end if;
  if p_status in ('absent', 'excused') and nullif(btrim(p_reason), '') is null then
    raise exception 'A reason is required for absent or excused corrections.';
  end if;
  if p_reason is not null and length(btrim(p_reason)) > 500 then
    raise exception 'Attendance reasons must be 500 characters or fewer.';
  end if;
  if not exists (
    select 1 from public.attendance_enrollments e
    where e.section_id = v_session.section_id
      and e.student_id = p_student_id and e.status = 'active'
  ) then
    raise exception 'This student is not actively enrolled in the session section.';
  end if;
  select * into v_record
  from public.attendance_records
  where session_id = p_session_id and student_id = p_student_id;
  if found then
    if v_record.status = p_status
       and (p_reason is null or btrim(p_reason) = coalesce(v_record.reason, '')) then
      return v_record;
    end if;
    if nullif(btrim(p_reason), '') is null then
      raise exception 'Provide a reason when changing an existing attendance record.';
    end if;
  end if;

  insert into public.attendance_records (
    session_id, student_id, status, source, marked_by, reason, updated_at
  )
  values (
    p_session_id, p_student_id, p_status, 'manual', auth.uid(),
    nullif(btrim(p_reason), ''), now()
  )
  on conflict (session_id, student_id) do update
  set status = excluded.status,
      source = 'manual',
      marked_by = auth.uid(),
      reason = excluded.reason,
      updated_at = now()
  returning * into v_record;
  return v_record;
end;
$$;

create or replace function public.finalize_attendance_session(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session public.attendance_sessions%rowtype;
  v_inserted integer;
  v_admin boolean := public.has_attendance_role(array['platform_admin', 'attendance_admin']);
begin
  if auth.uid() is null then
    raise exception 'Sign in before finalizing attendance.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('attendance_roster_import', 0));
  perform pg_advisory_xact_lock(hashtextextended(p_session_id::text, 0));
  select * into v_session
  from public.attendance_sessions
  where id = p_session_id
  for update;
  if not found or not public.can_manage_attendance_section(v_session.section_id) then
    raise exception 'You are not assigned to manage this class.';
  end if;
  if v_session.status <> 'open' then
    raise exception 'Only an open session can be finalized.';
  end if;
  if now() < v_session.ends_at and not v_admin then
    raise exception 'The scheduled session must end before its roster can be finalized.';
  end if;
  if not exists (
    select 1 from public.attendance_enrollments e
    where e.section_id = v_session.section_id and e.status = 'active'
  ) then
    raise exception 'A session cannot be finalized without an active Registrar roster.';
  end if;
  insert into public.attendance_records (
    session_id, student_id, status, source, marked_by, reason
  )
  select p_session_id, e.student_id, 'absent', 'finalization', auth.uid(),
         'No attendance event was recorded before session finalization.'
  from public.attendance_enrollments e
  where e.section_id = v_session.section_id
    and e.status = 'active'
    and not exists (
      select 1 from public.attendance_records r
      where r.session_id = p_session_id and r.student_id = e.student_id
    )
  on conflict (session_id, student_id) do nothing;
  get diagnostics v_inserted = row_count;

  update public.attendance_sessions
  set status = 'closed', finalized_by = auth.uid(), finalized_at = now(), updated_at = now()
  where id = p_session_id;

  return jsonb_build_object('sessionId', p_session_id, 'absencesCreated', v_inserted);
end;
$$;

create or replace function public.ingest_attendance_events(
  p_source_system text,
  p_batch_id text,
  p_batch_hash text,
  p_events jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_run_id uuid;
  v_received integer;
  v_inserted integer;
  v_processed integer;
  v_rejected integer;
  v_existing_hash text;
  v_session_uuid uuid;
begin
  if auth.role() <> 'service_role' then
    raise exception 'External attendance ingestion is restricted to the server integration.';
  end if;
  if p_events is null or jsonb_typeof(p_events) is distinct from 'array' then
    raise exception 'Event batch must be a JSON array.';
  end if;
  if p_source_system is null or btrim(p_source_system) = ''
      or p_batch_id is null or btrim(p_batch_id) = ''
      or p_batch_hash is null or p_batch_hash !~ '^[0-9a-f]{64}$'
      or jsonb_array_length(p_events) < 1 or jsonb_array_length(p_events) > 5000 then
    raise exception 'Invalid source, batch ID, or event batch size.';
  end if;

  create temporary table attendance_event_stage on commit drop as
  select
    nullif(btrim(x.external_event_id), '') as external_event_id,
    upper(btrim(x.student_number)) as student_number,
    nullif(btrim(x.external_session_id), '') as external_session_id,
    x.event_type,
    x.occurred_at,
    x.payload
  from jsonb_to_recordset(p_events) as x(
    external_event_id text, student_number text, external_session_id text,
    event_type text, occurred_at timestamptz, payload jsonb
  );
  select count(*) into v_received from attendance_event_stage;
  if exists (
    select 1 from attendance_event_stage
    where external_event_id is null or student_number is null or student_number = ''
      or external_session_id is null or event_type is null
      or event_type not in ('check_in', 'check_out')
      or occurred_at is null
  ) then
    raise exception 'Every event needs an event ID, student number, session ID, supported type, and timestamp.';
  end if;
  if (select count(*) from attendance_event_stage)
      <> (select count(distinct external_event_id) from attendance_event_stage) then
    raise exception 'The batch contains repeated external event IDs.';
  end if;

  insert into public.attendance_import_runs (
    source_system, import_type, external_batch_id, payload_hash, status, received_count
  )
  values (p_source_system, 'events', p_batch_id, p_batch_hash, 'processing', v_received)
  on conflict (source_system, external_batch_id)
    where external_batch_id is not null do nothing
  returning id into v_run_id;

  if v_run_id is null then
    select id, payload_hash into v_run_id, v_existing_hash
    from public.attendance_import_runs
    where source_system = p_source_system and external_batch_id = p_batch_id;
    if v_existing_hash is distinct from p_batch_hash then
      raise exception 'Batch ID was reused with a different payload.';
    end if;
    return (
      select jsonb_build_object(
        'importRunId', id, 'receivedCount', received_count,
        'insertedCount', inserted_count, 'duplicateCount', duplicate_count,
        'processedCount', processed_count, 'rejectedCount', rejected_count,
        'idempotentRetry', true
      )
      from public.attendance_import_runs where id = v_run_id
    );
  end if;

  insert into public.attendance_events (
    import_run_id, source_system, external_event_id, student_number,
    external_session_id, event_type, occurred_at, source_payload
  )
  select v_run_id, p_source_system, external_event_id, student_number,
         external_session_id, event_type, occurred_at,
         coalesce(payload, '{}'::jsonb)
  from attendance_event_stage
  on conflict (source_system, external_event_id) do nothing;
  get diagnostics v_inserted = row_count;

  if exists (
    select 1
    from attendance_event_stage staged
    join public.attendance_events existing
      on existing.source_system = p_source_system
      and existing.external_event_id = staged.external_event_id
    where existing.student_number <> staged.student_number
      or existing.external_session_id <> staged.external_session_id
      or existing.event_type <> staged.event_type
      or existing.occurred_at <> staged.occurred_at
  ) then
    raise exception 'An external event ID was reused with different attendance data.';
  end if;

  for v_session_uuid in
    select distinct s.id
    from public.attendance_sessions s
    join attendance_event_stage staged
      on s.source_system = p_source_system
      and s.external_session_id = staged.external_session_id
    order by s.id
  loop
    perform pg_advisory_xact_lock(hashtextextended(v_session_uuid::text, 0));
  end loop;

  update public.attendance_events e
  set student_id = match.student_id,
      session_id = match.session_id,
      processing_status = case
        when match.student_id is null or match.session_id is null then 'unmatched'
        when not match.is_enrolled then 'rejected'
        when match.session_status <> 'open' then 'rejected'
        when match.occurred_at < match.starts_at - interval '30 minutes'
          or match.occurred_at > match.ends_at + interval '30 minutes' then 'rejected'
        else 'processed'
      end,
      error_message = case
        when match.student_id is null then 'Student number is not in the active Registrar roster.'
        when match.session_id is null then 'External session ID is not mapped to a PU Circle session.'
        when not match.is_enrolled then 'Student is not actively enrolled in this section.'
        when match.session_status <> 'open' then 'Attendance session is not open.'
        when match.occurred_at < match.starts_at - interval '30 minutes'
          or match.occurred_at > match.ends_at + interval '30 minutes' then 'Event timestamp is outside the session window.'
        else null
      end
  from (
    select e.id,
      st.id as student_id,
      s.id as session_id,
      s.status as session_status,
      e.occurred_at,
      s.starts_at,
      s.ends_at,
      exists (
        select 1 from public.attendance_enrollments en
        where en.section_id = s.section_id
          and en.student_id = st.id
          and en.status = 'active'
      ) as is_enrolled
    from public.attendance_events e
    left join public.attendance_students st
      on upper(st.student_number) = e.student_number and st.is_active
    left join public.attendance_sessions s
      on s.source_system = e.source_system
      and s.external_session_id = e.external_session_id
    where e.import_run_id = v_run_id and e.processing_status = 'pending'
  ) match
  where e.id = match.id;

  insert into public.attendance_records (
    session_id, student_id, status, source, first_check_in_at
  )
  select distinct on (e.session_id, e.student_id)
    e.session_id, e.student_id,
    case
      when e.occurred_at > s.starts_at + make_interval(mins => s.late_after_minutes) then 'late'
      else 'present'
    end,
    'external', e.occurred_at
  from public.attendance_events e
  join public.attendance_sessions s on s.id = e.session_id
  where e.import_run_id = v_run_id
    and e.processing_status = 'processed'
    and e.event_type = 'check_in'
  order by e.session_id, e.student_id, e.occurred_at
  on conflict (session_id, student_id) do update
  set first_check_in_at = least(attendance_records.first_check_in_at, excluded.first_check_in_at),
      status = case
        when attendance_records.source = 'external'
          and attendance_records.status in ('present', 'late')
        then case
          when least(attendance_records.first_check_in_at, excluded.first_check_in_at)
            > (select s.starts_at + make_interval(mins => s.late_after_minutes)
               from public.attendance_sessions s where s.id = excluded.session_id)
          then 'late'
          else 'present'
        end
        else attendance_records.status
      end,
      updated_at = now();

  select count(*) filter (where processing_status = 'processed'),
         count(*) filter (where processing_status in ('unmatched', 'rejected'))
    into v_processed, v_rejected
  from public.attendance_events
  where import_run_id = v_run_id;

  update public.attendance_import_runs
  set status = case when v_rejected > 0 then 'completed_with_errors' else 'completed' end,
      inserted_count = v_inserted,
      duplicate_count = v_received - v_inserted,
      processed_count = v_processed,
      rejected_count = v_rejected,
      completed_at = now()
  where id = v_run_id;

  return jsonb_build_object(
    'importRunId', v_run_id,
    'receivedCount', v_received,
    'insertedCount', v_inserted,
    'duplicateCount', v_received - v_inserted,
    'processedCount', v_processed,
    'rejectedCount', v_rejected,
    'idempotentRetry', false
  );
end;
$$;

revoke all on function public.link_attendance_student(text) from public;
revoke all on function public.assign_attendance_instructor(uuid, text) from public;
revoke all on function public.import_attendance_roster(jsonb, boolean, text) from public;
revoke all on function public.mark_attendance(uuid, uuid, text, text) from public;
revoke all on function public.finalize_attendance_session(uuid) from public;
revoke all on function public.ingest_attendance_events(text, text, text, jsonb) from public;
grant execute on function public.link_attendance_student(text) to authenticated;
grant execute on function public.assign_attendance_instructor(uuid, text) to authenticated;
grant execute on function public.import_attendance_roster(jsonb, boolean, text) to authenticated;
grant execute on function public.mark_attendance(uuid, uuid, text, text) to authenticated;
grant execute on function public.finalize_attendance_session(uuid) to authenticated;
grant execute on function public.ingest_attendance_events(text, text, text, jsonb) to service_role;

commit;
