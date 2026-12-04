begin;

alter table public.attendance_students
  add column if not exists gender text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'attendance_students_gender_check'
      and conrelid = 'public.attendance_students'::regclass
  ) then
    alter table public.attendance_students
      add constraint attendance_students_gender_check
      check (gender is null or gender in ('male', 'female', 'other', 'prefer_not_to_say'))
      not valid;
    alter table public.attendance_students
      validate constraint attendance_students_gender_check;
  end if;
end
$$;

create or replace function public.sync_attendance_student_genders(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_updated integer;
begin
  if not public.has_attendance_role(array['platform_admin', 'attendance_admin']) then
    raise exception 'Only an attendance administrator can import student gender details.';
  end if;
  if p_rows is null or jsonb_typeof(p_rows) is distinct from 'array'
    or jsonb_array_length(p_rows) > 25000 then
    raise exception 'Student gender details must be a JSON array with no more than 25000 rows.';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_rows) as input(student_number text, gender text)
    where nullif(btrim(student_number), '') is null
      or (
        nullif(btrim(gender), '') is not null
        and lower(btrim(gender)) not in (
          'male', 'm', 'female', 'f', 'other', 'prefer not to say', 'prefer_not_to_say'
        )
      )
  ) then
    raise exception 'Student gender rows require a student number and a supported gender value.';
  end if;

  if exists (
    select 1
    from (
      select upper(btrim(student_number)) as student_number,
        case lower(btrim(gender))
          when 'male' then 'male'
          when 'm' then 'male'
          when 'female' then 'female'
          when 'f' then 'female'
          when 'other' then 'other'
          when 'prefer not to say' then 'prefer_not_to_say'
          when 'prefer_not_to_say' then 'prefer_not_to_say'
        end as normalized_gender
      from jsonb_to_recordset(p_rows) as input(student_number text, gender text)
    ) as input
    group by student_number
    having count(distinct normalized_gender) > 1
  ) then
    raise exception 'Student gender rows contain conflicting values for the same student number.';
  end if;

  with input_rows as (
    select upper(btrim(student_number)) as student_number,
      case lower(btrim(gender))
        when 'male' then 'male'
        when 'm' then 'male'
        when 'female' then 'female'
        when 'f' then 'female'
        when 'other' then 'other'
        when 'prefer not to say' then 'prefer_not_to_say'
        when 'prefer_not_to_say' then 'prefer_not_to_say'
      end as gender
    from jsonb_to_recordset(p_rows) as input(student_number text, gender text)
  )
  update public.attendance_students as student
  set gender = input_rows.gender,
      updated_at = now()
  from input_rows
  where upper(student.student_number) = input_rows.student_number
    and input_rows.gender is not null
    and student.gender is distinct from input_rows.gender;

  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

revoke all on function public.sync_attendance_student_genders(jsonb) from public;
grant execute on function public.sync_attendance_student_genders(jsonb) to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication where pubname = 'supabase_realtime'
  ) then
    raise exception 'The supabase_realtime publication is required for live attendance updates.';
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'attendance_records'
  ) then
    execute 'alter publication supabase_realtime add table public.attendance_records';
  end if;
end;
$$;

commit;
