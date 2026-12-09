-- =====================================================================
-- 006: MoU line items (milestones) edited in the app, donor logos, consented
--      photos in editions, and "Send to donor".
-- Run once in Supabase -> SQL Editor after 005. Safe to re-run.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Protect reported figures while staff edit line items
--    (milestones_write already lets project staff insert/update/delete)
-- ---------------------------------------------------------------------
create or replace function public.guard_milestone_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  -- Deleting a whole project (or its donor) removes everything under it: allowed.
  if tg_op = 'DELETE' and not exists (select 1 from public.projects where id = old.project_id) then
    return old;
  end if;

  select count(*) into n from public.progress_updates
  where milestone_id = coalesce(old.id, new.id);

  if tg_op = 'DELETE' and n > 0 then
    raise exception 'This line item already has % update(s), so it can''t be deleted. Change its dates or target instead.', n
      using errcode = '23503';
  end if;
  if tg_op = 'UPDATE' and n > 0 and new.metric_id is distinct from old.metric_id then
    raise exception 'This line item already has reported figures, so what it measures can''t change. Add a new line item instead.'
      using errcode = '23503';
  end if;
  if tg_op = 'UPDATE' and new.project_id is distinct from old.project_id then
    raise exception 'A line item can''t move to another project.' using errcode = '42501';
  end if;
  return coalesce(new, old);
end
$$;
drop trigger if exists guard_milestone_change on public.milestones;
create trigger guard_milestone_change before update or delete on public.milestones
  for each row execute function public.guard_milestone_change();

create or replace function public.guard_metric_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.projects where id = old.project_id) then
    return old;  -- the whole project is being deleted
  end if;
  if exists (select 1 from public.milestones where metric_id = old.id) then
    raise exception 'This measure is used by a line item, so it can''t be deleted.' using errcode = '23503';
  end if;
  return old;
end
$$;
drop trigger if exists guard_metric_delete on public.metrics;
create trigger guard_metric_delete before delete on public.metrics
  for each row execute function public.guard_metric_delete();

-- Sensible limits on what staff can type
alter table public.milestones drop constraint if exists milestones_title_len;
alter table public.milestones add constraint milestones_title_len check (char_length(title) between 3 and 200) not valid;
alter table public.milestones drop constraint if exists milestones_dates_order;
alter table public.milestones add constraint milestones_dates_order
  check (start_date is null or due_date is null or due_date >= start_date) not valid;
alter table public.metrics drop constraint if exists metrics_text_len;
alter table public.metrics add constraint metrics_text_len
  check (char_length(name) between 2 and 80 and char_length(unit) between 1 and 40) not valid;

-- ---------------------------------------------------------------------
-- 2. Donor logos: a small public bucket (logos are brand assets, not personal data)
-- ---------------------------------------------------------------------
alter table public.donors add column if not exists logo_path text
  check (logo_path is null or logo_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(png|jpg|webp)$');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('donor-logos', 'donor-logos', true, 524288, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = true, file_size_limit = 524288, allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp'];

-- Object path: '<donor_id>/<random-uuid>.<ext>'. Only staff who may edit that donor can write.
create or replace function public.can_edit_donor(p_donor uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or exists (select 1 from public.project_donors pd
                  where pd.donor_id = p_donor and public.is_staff_on(pd.project_id))
      or exists (select 1 from public.donors d where d.id = p_donor and d.created_by = auth.uid())
$$;

drop policy if exists donor_logos_insert on storage.objects;
create policy donor_logos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'donor-logos' and public.can_edit_donor(public.try_uuid((storage.foldername(name))[1])));
drop policy if exists donor_logos_delete on storage.objects;
create policy donor_logos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'donor-logos' and public.can_edit_donor(public.try_uuid((storage.foldername(name))[1])));

-- ---------------------------------------------------------------------
-- 3. Consented photos in editions: anyone who can see the project may view a photo
--    only if it has consent AND belongs to an APPROVED update. Everything else stays internal.
-- ---------------------------------------------------------------------
create or replace function public.is_shareable_evidence(p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.evidence e
    join public.progress_updates u on u.id = e.update_id
    where e.storage_path = p_path
      and e.has_consent
      and e.mime_type in ('image/jpeg', 'image/png', 'image/webp')
      and u.status = 'approved'
      and public.can_view_project(public.milestone_project(u.milestone_id))
  )
$$;
drop policy if exists evidence_objects_select_shared on storage.objects;
create policy evidence_objects_select_shared on storage.objects for select to authenticated
  using (bucket_id = 'evidence' and public.is_shareable_evidence(name));

-- ---------------------------------------------------------------------
-- 4. Send an edition to the donor: in-app notice to the donor's accounts + a log of every send
-- ---------------------------------------------------------------------
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'donation_received', 'thank_you', 'commitment_reminder', 'donation_request',
  'collection_alert', 'stakeholder_alert', 'update_submitted', 'update_reviewed',
  'access_granted', 'project_status', 'donor_signup', 'account_update', 'edition_sent'));

create table if not exists public.edition_sends (
  id          uuid primary key default gen_random_uuid(),
  report_id   uuid not null references public.donor_reports (id) on delete cascade,
  sent_by     uuid not null default auth.uid() references auth.users (id),
  sent_at     timestamptz not null default now(),
  accounts    integer not null default 0,
  message     text check (message is null or char_length(message) <= 1000)
);
create index if not exists edition_sends_report on public.edition_sends (report_id);
alter table public.edition_sends enable row level security;

drop policy if exists edition_sends_select on public.edition_sends;
create policy edition_sends_select on public.edition_sends for select to authenticated
  using (exists (select 1 from public.donor_reports r where r.id = report_id and public.is_internal_on(r.project_id)));
-- No insert/update/delete policies: sends are recorded only by send_edition() below.
revoke insert, update, delete on public.edition_sends from authenticated, anon;
grant select on public.edition_sends to authenticated;
grant all on public.edition_sends to service_role;

create or replace function public.send_edition(p_report uuid, p_message text default null)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  r        public.donor_reports%rowtype;
  v_title  text;
  v_send   uuid;
  v_users  uuid[];
  n        integer := 0;
begin
  select * into r from public.donor_reports where id = p_report;
  if not found then raise exception 'Edition not found' using errcode = 'P0002'; end if;
  if not public.is_staff_on(r.project_id) then
    raise exception 'Only the Partnerships team on this project can send editions' using errcode = '42501';
  end if;
  if p_message is not null and char_length(p_message) > 1000 then
    raise exception 'Keep the message under 1,000 characters' using errcode = '22001';
  end if;

  select title into v_title from public.projects where id = r.project_id;
  select coalesce(array_agg(p.id), '{}') into v_users
  from public.profiles p
  join auth.users au on au.id = p.id
  where p.donor_id = r.donor_id
    and (au.banned_until is null or au.banned_until < now());

  insert into public.edition_sends (report_id, accounts, message)
  values (p_report, coalesce(array_length(v_users, 1), 0), nullif(trim(p_message), ''))
  returning id into v_send;

  if coalesce(array_length(v_users, 1), 0) > 0 then
    n := public.notify(
      v_users, r.project_id, 'edition_sent',
      'New progress edition: ' || v_title,
      r.period_label || ' · Edition ' || lpad(r.revision::text, 2, '0')
        || coalesce(' — ' || nullif(trim(p_message), ''), ''),
      '/reports/' || p_report,
      'edition:' || v_send);
  end if;
  return n;
end
$$;
revoke execute on function public.send_edition(uuid, text) from public, anon;
grant execute on function public.send_edition(uuid, text) to authenticated, service_role;

-- Audit trail for the new table
drop trigger if exists audit_edition_sends on public.edition_sends;
create trigger audit_edition_sends after insert on public.edition_sends
  for each row execute function public.audit_row();
