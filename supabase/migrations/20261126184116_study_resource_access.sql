begin;

do $$
begin
  if to_regclass('public.students') is null then
    raise exception 'The public.students table must exist before configuring study-resource access.';
  end if;
  if to_regclass('public.study_resources') is null then
    raise exception 'The public.study_resources table must exist before configuring study-resource access.';
  end if;
end;
$$;

alter table public.study_resources
  add column if not exists user_id uuid;

do $$
begin
  if exists (
    select 1
    from public.study_resources r
    left join auth.users u on u.id = r.user_id
    where r.user_id is not null and u.id is null
  ) then
    raise exception 'Some study resources reference missing auth users. Resolve them before applying resource access policies.';
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.study_resources'::regclass
      and conname = 'study_resources_user_id_fkey'
  ) then
    alter table public.study_resources
      add constraint study_resources_user_id_fkey
      foreign key (user_id) references auth.users(id) on delete set null;
  end if;
end;
$$;

create index if not exists study_resources_user_id_idx
  on public.study_resources (user_id);

create or replace function public.current_user_has_student_profile()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.students s
    where s.user_id = auth.uid()
  );
$$;

create or replace function public.can_access_study_resource(
  p_program text,
  p_audience text
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select auth.uid() is not null
    and (
      p_audience = 'all'
      or (
        p_audience = 'program'
        and exists (
          select 1
          from public.students s
          where s.user_id = auth.uid()
            and s.program = p_program
        )
      )
    );
$$;

revoke all on function public.current_user_has_student_profile() from public;
grant execute on function public.current_user_has_student_profile() to anon, authenticated;
revoke all on function public.can_access_study_resource(text, text) from public;
grant execute on function public.can_access_study_resource(text, text) to anon, authenticated;

alter table public.study_resources enable row level security;
grant select, insert, update, delete on public.study_resources to authenticated;

drop policy if exists study_resources_access_select on public.study_resources;
create policy study_resources_access_select on public.study_resources
  as permissive for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.can_access_study_resource(program, audience)
  );
drop policy if exists study_resources_access_select_guard on public.study_resources;
create policy study_resources_access_select_guard on public.study_resources
  as restrictive for select to public
  using (
    (select auth.uid()) is not null
    and (
      user_id = (select auth.uid())
      or public.can_access_study_resource(program, audience)
    )
  );

drop policy if exists study_resources_profile_owner_insert on public.study_resources;
create policy study_resources_profile_owner_insert on public.study_resources
  as permissive for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (select public.current_user_has_student_profile())
  );
drop policy if exists study_resources_profile_owner_insert_guard on public.study_resources;
create policy study_resources_profile_owner_insert_guard on public.study_resources
  as restrictive for insert to public
  with check (
    user_id = (select auth.uid())
    and (select public.current_user_has_student_profile())
  );

drop policy if exists study_resources_profile_owner_update on public.study_resources;
create policy study_resources_profile_owner_update on public.study_resources
  as permissive for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
drop policy if exists study_resources_profile_owner_update_guard on public.study_resources;
create policy study_resources_profile_owner_update_guard on public.study_resources
  as restrictive for update to public
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists study_resources_profile_owner_delete on public.study_resources;
create policy study_resources_profile_owner_delete on public.study_resources
  as permissive for delete to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists study_resources_profile_owner_delete_guard on public.study_resources;
create policy study_resources_profile_owner_delete_guard on public.study_resources
  as restrictive for delete to public
  using (user_id = (select auth.uid()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'study-resources',
  'study-resources',
  false,
  524288000,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'video/mp4',
    'video/quicktime',
    'video/webm'
  ]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists study_resources_objects_select on storage.objects;
create policy study_resources_objects_select on storage.objects
  as permissive for select to authenticated
  using (
    bucket_id = 'study-resources'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or exists (
        select 1
        from public.study_resources r
        where r.file_path = name
      )
    )
  );
drop policy if exists study_resources_objects_select_guard on storage.objects;
create policy study_resources_objects_select_guard on storage.objects
  as restrictive for select to public
  using (
    bucket_id <> 'study-resources'
    or (
      (select auth.uid()) is not null
      and (
        (storage.foldername(name))[1] = (select auth.uid())::text
        or exists (
          select 1
          from public.study_resources r
          where r.file_path = name
        )
      )
    )
  );

drop policy if exists study_resources_objects_insert on storage.objects;
create policy study_resources_objects_insert on storage.objects
  as permissive for insert to authenticated
  with check (
    bucket_id = 'study-resources'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select public.current_user_has_student_profile())
  );
drop policy if exists study_resources_objects_insert_guard on storage.objects;
create policy study_resources_objects_insert_guard on storage.objects
  as restrictive for insert to public
  with check (
    bucket_id <> 'study-resources'
    or (
      (storage.foldername(name))[1] = (select auth.uid())::text
      and (select public.current_user_has_student_profile())
    )
  );

drop policy if exists study_resources_objects_delete on storage.objects;
create policy study_resources_objects_delete on storage.objects
  as permissive for delete to authenticated
  using (
    bucket_id = 'study-resources'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
drop policy if exists study_resources_objects_delete_guard on storage.objects;
create policy study_resources_objects_delete_guard on storage.objects
  as restrictive for delete to public
  using (
    bucket_id <> 'study-resources'
    or (storage.foldername(name))[1] = (select auth.uid())::text
  );

commit;
