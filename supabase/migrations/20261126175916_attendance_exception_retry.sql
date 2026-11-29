begin;

create or replace function public.reprocess_attendance_exceptions(p_limit integer default 5000)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_processed integer := 0;
  v_rejected integer := 0;
  v_unmatched integer := 0;
  v_run_ids uuid[];
  v_session_uuid uuid;
begin
  if not public.has_attendance_role(array['platform_admin', 'attendance_admin']) then
    raise exception 'Only an attendance administrator can retry unmatched events.';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 5000 then
    raise exception 'Retry limit must be between 1 and 5000.';
  end if;

  select array_agg(distinct pending.import_run_id)
    into v_run_ids
  from (
    select e.import_run_id
    from public.attendance_events e
    where e.processing_status in ('unmatched', 'rejected')
    order by e.received_at
    limit p_limit
  ) pending;

  for v_session_uuid in
    select distinct s.id
    from (
      select e.source_system, e.external_session_id
      from public.attendance_events e
      where e.processing_status in ('unmatched', 'rejected')
        and e.import_run_id = any(coalesce(v_run_ids, array[]::uuid[]))
      order by e.received_at
      limit p_limit
    ) pending
    join public.attendance_sessions s
      on s.source_system = pending.source_system
      and s.external_session_id = pending.external_session_id
    order by s.id
  loop
    perform pg_advisory_xact_lock(hashtextextended(v_session_uuid::text, 0));
  end loop;

  with candidates as (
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
    where e.processing_status in ('unmatched', 'rejected')
      and e.import_run_id = any(coalesce(v_run_ids, array[]::uuid[]))
    order by e.received_at
    limit p_limit
  ),
  updated_events as (
    update public.attendance_events e
    set student_id = c.student_id,
        session_id = c.session_id,
        processing_status = case
          when c.student_id is null or c.session_id is null then 'unmatched'
          when not c.is_enrolled then 'rejected'
          when c.session_status <> 'open' then 'rejected'
          when c.occurred_at < c.starts_at - interval '30 minutes'
            or c.occurred_at > c.ends_at + interval '30 minutes' then 'rejected'
          else 'processed'
        end,
        error_message = case
          when c.student_id is null then 'Student number is not in the active Registrar roster.'
          when c.session_id is null then 'External session ID is not mapped to a PU Circle session.'
          when not c.is_enrolled then 'Student is not actively enrolled in this section.'
          when c.session_status <> 'open' then 'Attendance session is not open.'
          when c.occurred_at < c.starts_at - interval '30 minutes'
            or c.occurred_at > c.ends_at + interval '30 minutes' then 'Event timestamp is outside the session window.'
          else null
        end
    from candidates c
    where e.id = c.id
    returning e.*
  ),
  upserted_records as (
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
    from updated_events e
    join public.attendance_sessions s on s.id = e.session_id
    where e.processing_status = 'processed'
      and e.event_type = 'check_in'
    order by e.session_id, e.student_id, e.occurred_at
    on conflict (session_id, student_id) do update
    set first_check_in_at = excluded.first_check_in_at,
        status = excluded.status,
        updated_at = now()
    where public.attendance_records.source = 'external'
      and public.attendance_records.status in ('present', 'late')
      and public.attendance_records.first_check_in_at > excluded.first_check_in_at
    returning id
  )
  select count(*) filter (where processing_status = 'processed'),
         count(*) filter (where processing_status = 'rejected'),
         count(*) filter (where processing_status = 'unmatched')
    into v_processed, v_rejected, v_unmatched
  from updated_events;

  update public.attendance_import_runs r
  set processed_count = (
        select count(*) from public.attendance_events e
        where e.import_run_id = r.id and e.processing_status = 'processed'
      ),
      rejected_count = (
        select count(*) from public.attendance_events e
        where e.import_run_id = r.id and e.processing_status in ('unmatched', 'rejected')
      ),
      status = case
        when exists (
          select 1 from public.attendance_events e
          where e.import_run_id = r.id and e.processing_status in ('unmatched', 'rejected')
        ) then 'completed_with_errors'
        else 'completed'
      end,
      completed_at = now()
  where r.id = any(coalesce(v_run_ids, array[]::uuid[]));

  return jsonb_build_object(
    'processedCount', coalesce(v_processed, 0),
    'rejectedCount', coalesce(v_rejected, 0),
    'unmatchedCount', coalesce(v_unmatched, 0)
  );
end;
$$;

revoke all on function public.reprocess_attendance_exceptions(integer) from public;
grant execute on function public.reprocess_attendance_exceptions(integer) to authenticated;

commit;
