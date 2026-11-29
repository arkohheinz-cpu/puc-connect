begin;

do $$
begin
  if to_regclass('public.students') is null then
    raise exception 'The public.students table must exist before applying profile ownership.';
  end if;
end;
$$;

alter table public.students
  add column if not exists user_id uuid;

with ranked_profiles as (
  select
    id,
    row_number() over (
      partition by user_id
      order by updated_at desc nulls last, created_at desc nulls last, id desc
    ) as profile_rank
  from public.students
  where user_id is not null
)
update public.students s
set user_id = null
from ranked_profiles ranked
where ranked.id = s.id
  and ranked.profile_rank > 1;

do $$
begin
  if exists (
    select 1
    from public.students
    where user_id is not null
    group by user_id
    having count(*) > 1
  ) then
    raise exception 'Duplicate student profiles share a user_id. Resolve duplicates before applying profile ownership.';
  end if;

  if exists (
    select 1
    from public.students s
    left join auth.users u on u.id = s.user_id
    where s.user_id is not null and u.id is null
  ) then
    raise exception 'Some student profiles reference missing auth users. Resolve them before applying profile ownership.';
  end if;
end;
$$;

update public.students s
set user_id = u.id
from auth.users u
where s.user_id is null
  and u.email_confirmed_at is not null
  and lower(btrim(s.email)) = lower(u.email)
  and (
    select count(*)
    from public.students matching
    where lower(btrim(matching.email)) = lower(u.email)
  ) = 1
  and not exists (
    select 1
    from public.students existing
    where existing.user_id = u.id
  );

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.students'::regclass
      and conname = 'students_user_id_fkey'
  ) then
    alter table public.students
      add constraint students_user_id_fkey
      foreign key (user_id) references auth.users(id) on delete cascade;
  end if;
end;
$$;

create unique index if not exists students_one_profile_per_user_idx
  on public.students (user_id)
  where user_id is not null;

alter table public.students enable row level security;

drop policy if exists students_profile_owner_select on public.students;
create policy students_profile_owner_select on public.students
  as permissive for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists students_profile_owner_insert on public.students;
create policy students_profile_owner_insert on public.students
  as permissive for insert to authenticated
  with check (user_id = (select auth.uid()));
drop policy if exists students_profile_owner_insert_guard on public.students;
create policy students_profile_owner_insert_guard on public.students
  as restrictive for insert to public
  with check (user_id = (select auth.uid()));

drop policy if exists students_profile_owner_update on public.students;
create policy students_profile_owner_update on public.students
  as permissive for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
drop policy if exists students_profile_owner_update_guard on public.students;
create policy students_profile_owner_update_guard on public.students
  as restrictive for update to public
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists students_profile_owner_delete on public.students;
create policy students_profile_owner_delete on public.students
  as permissive for delete to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists students_profile_owner_delete_guard on public.students;
create policy students_profile_owner_delete_guard on public.students
  as restrictive for delete to public
  using (user_id = (select auth.uid()));

create or replace function public.require_verified_student_profile_owner()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_confirmed_at timestamptz;
begin
  if new.user_id is null then
    return new;
  end if;

  if auth.uid() is not null and new.user_id <> auth.uid() then
    raise exception 'A profile can only belong to the signed-in account.';
  end if;

  select u.email_confirmed_at
  into v_confirmed_at
  from auth.users u
  where u.id = new.user_id;

  if v_confirmed_at is null then
    raise exception 'Verify your account email before creating or editing a profile.';
  end if;

  return new;
end;
$$;

drop trigger if exists students_require_verified_owner on public.students;
create trigger students_require_verified_owner
  before insert or update of user_id on public.students
  for each row execute function public.require_verified_student_profile_owner();

commit;
