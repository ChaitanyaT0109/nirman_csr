-- 002: keep profiles.is_admin in sync with auth app_metadata.
--
-- Why: Supabase's admin createUser() inserts the auth.users row first and writes
-- app_metadata in a separate UPDATE. The insert-only trigger in 001
-- (handle_new_user) therefore never sees is_admin = true, so seeded admins got
-- profiles.is_admin = false and no admin powers. This trigger copies the flag
-- whenever app_metadata changes. The flag still comes only from app_metadata,
-- which users cannot edit themselves.
--
-- Run once in Supabase -> SQL Editor (safe to re-run).

create or replace function public.sync_admin_flag() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.profiles
     set is_admin = coalesce((new.raw_app_meta_data ->> 'is_admin')::boolean, false)
   where id = new.id;
  return new;
end
$$;

drop trigger if exists on_auth_user_app_meta_updated on auth.users;
create trigger on_auth_user_app_meta_updated
  after update of raw_app_meta_data on auth.users
  for each row
  when (old.raw_app_meta_data is distinct from new.raw_app_meta_data)
  execute function public.sync_admin_flag();

-- Backfill users created before this trigger existed.
update public.profiles p
   set is_admin = coalesce((u.raw_app_meta_data ->> 'is_admin')::boolean, false)
  from auth.users u
 where u.id = p.id
   and p.is_admin is distinct from coalesce((u.raw_app_meta_data ->> 'is_admin')::boolean, false);
