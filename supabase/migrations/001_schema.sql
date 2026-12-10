-- =====================================================================
-- Nirmaan CSR Tracker - schema, row-level security, audit, status view
-- Run once in the Supabase SQL editor (Dashboard > SQL > New query, paste, then Run).
--
-- Design rules
--   * Every table has RLS on; access is decided in the database.
--   * Roles are PER PROJECT (project_members.role):
--       operations   - submits progress on that project
--       partnerships - manages milestones, approves updates, issues donor editions
--       donor_reader - read-only: approved figures + issued editions of that project
--     profiles.is_admin sees and manages everything.
--   * No beneficiary personal data. Track counts, not people. No Aadhaar.
--   * Live progress updates are INCREMENTAL ("45 trained this batch");
--     milestone actual = sum of APPROVED exact updates.
--   * Published reference data (real public figures) is imported with its
--     source + page ("Follow this figure") and never mixed into live totals.
--     Qualified claims such as "60+ women" stay as text and never get a %.
--   * Donor editions are frozen JSON snapshots: no UPDATE/DELETE policy exists.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------
create table public.donors (
  id            uuid primary key default gen_random_uuid(),
  name          text not null unique,
  funding_type  text not null default 'domestic'
                check (funding_type in ('domestic', 'foreign_fcra')),
  contact_email text,
  created_at    timestamptz not null default now()
);

create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  full_name  text,
  is_admin   boolean not null default false,
  donor_id   uuid references public.donors (id) on delete set null,  -- for donor readers
  created_at timestamptz not null default now()
);

create table public.projects (
  id           uuid primary key default gen_random_uuid(),
  donor_id     uuid not null references public.donors (id) on delete cascade,
  program      text not null,                 -- e.g. 'Youth Employment'
  title        text not null,
  location     text,
  budget_inr   numeric(14, 2) check (budget_inr >= 0),
  start_date   date,
  end_date     date,
  is_reference boolean not null default false, -- true = published public data, read-only
  notes        text,
  created_at   timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date)
);

create table public.project_members (
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       text not null check (role in ('operations', 'partnerships', 'donor_reader')),
  primary key (project_id, user_id)
);

create table public.sources (
  id         uuid primary key default gen_random_uuid(),
  publisher  text not null,
  title      text not null,
  type       text,                            -- ngo_annual_report, newsletter, filing…
  url        text check (url is null or url ~ '^https://'),
  created_at timestamptz not null default now()
);

create table public.metrics (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name       text not null,                   -- e.g. 'Youth trained'
  unit       text not null                    -- e.g. 'people', 'kg', 'schools'
);

create table public.tranches (                -- table only tonight; UI is Phase 2
  id                  uuid primary key default gen_random_uuid(),
  project_id          uuid not null references public.projects (id) on delete cascade,
  label               text not null,
  amount_inr          numeric(14, 2) not null check (amount_inr >= 0),
  amount_received_inr numeric(14, 2) not null default 0 check (amount_received_inr >= 0),
  due_date            date,
  status              text not null default 'pending'
                      check (status in ('pending', 'requested', 'partly_paid', 'paid'))
);

create table public.milestones (
  id             uuid primary key default gen_random_uuid(),
  project_id     uuid not null references public.projects (id) on delete cascade,
  title          text not null,
  metric_id      uuid not null references public.metrics (id) on delete cascade,
  start_date     date,
  due_date       date,                          -- required for live projects (UI enforces)
  target_value   numeric(14, 2) check (target_value > 0),  -- null = no exact published target
  target_text    text,                          -- qualified target, e.g. 'Over 5,000 women'
  target_source_id uuid references public.sources (id),
  target_locator text,                          -- page / section of the target's source
  scope_label    text,                          -- e.g. 'Single centre'
  period_label   text,                          -- e.g. 'FY 2021-22'
  tranche_id     uuid references public.tranches (id) on delete set null,
  created_at     timestamptz not null default now()
);

create table public.activities (
  id            uuid primary key default gen_random_uuid(),
  milestone_id  uuid not null references public.milestones (id) on delete cascade,
  title         text not null,
  activity_date date,
  location      text
);

create table public.progress_updates (
  id            uuid primary key default gen_random_uuid(),
  milestone_id  uuid not null references public.milestones (id) on delete cascade,
  origin        text not null default 'live_entry'
                check (origin in ('live_entry', 'public_import', 'spreadsheet_import')),
  value_form    text not null default 'exact' check (value_form in ('exact', 'qualified')),
  metric_value  numeric(14, 2) check (metric_value >= 0),
  reported_text text check (char_length(reported_text) <= 200),   -- e.g. '60+ women'
  note          text check (char_length(note) <= 2000),
  source_id     uuid references public.sources (id),
  locator       text check (char_length(locator) <= 300),        -- page / section
  submitted_by  uuid references auth.users (id) default auth.uid(),
  status        text not null default 'pending'
                check (status in ('pending', 'approved', 'rejected')),
  reviewed_by   uuid references auth.users (id),
  reviewed_at   timestamptz,
  review_note   text check (char_length(review_note) <= 1000),
  created_at    timestamptz not null default now(),
  check ((value_form = 'exact' and metric_value is not null)
      or (value_form = 'qualified' and reported_text is not null)),
  check (origin <> 'live_entry' or submitted_by is not null)
);

create table public.evidence (
  id           uuid primary key default gen_random_uuid(),
  update_id    uuid not null references public.progress_updates (id) on delete cascade,
  storage_path text not null,                 -- '<project_id>/<uuid>.<ext>' in bucket 'evidence'
  mime_type    text not null
               check (mime_type in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  has_consent  boolean not null default false,
  uploaded_by  uuid not null default auth.uid() references auth.users (id),
  created_at   timestamptz not null default now()
);

create table public.donor_reports (            -- frozen "editions"
  id             uuid primary key default gen_random_uuid(),
  project_id     uuid not null references public.projects (id) on delete cascade,
  donor_id       uuid not null references public.donors (id) on delete cascade,
  period_label   text not null,
  revision       int  not null default 1 check (revision > 0),
  issued_by      uuid not null default auth.uid() references auth.users (id),
  issued_at      timestamptz not null default now(),
  frozen_payload jsonb not null,
  unique (project_id, donor_id, period_label, revision)
);

create table public.audit_log (
  id         bigint generated always as identity primary key,
  table_name text not null,
  row_id     uuid,
  action     text not null,
  old_data   jsonb,
  new_data   jsonb,
  changed_by uuid,
  changed_at timestamptz not null default now()
);

create index on public.projects (donor_id);
create index on public.project_members (user_id);
create index on public.metrics (project_id);
create index on public.tranches (project_id);
create index on public.milestones (project_id);
create index on public.activities (milestone_id);
create index on public.progress_updates (milestone_id);
create index on public.progress_updates (status);
create index on public.evidence (update_id);
create index on public.donor_reports (project_id);
create index on public.audit_log (table_name, row_id);

-- ---------------------------------------------------------------------
-- Helper functions (SECURITY DEFINER avoids recursive RLS lookups)
-- ---------------------------------------------------------------------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false)
$$;

create or replace function public.project_role(p_project uuid) returns text
language sql stable security definer set search_path = public as $$
  select role from public.project_members
  where project_id = p_project and user_id = auth.uid()
$$;

create or replace function public.is_staff_on(p_project uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or coalesce(public.project_role(p_project) = 'partnerships', false)
$$;

create or replace function public.is_internal_on(p_project uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or coalesce(public.project_role(p_project) in ('partnerships', 'operations'), false)
$$;

create or replace function public.can_view_project(p_project uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or public.project_role(p_project) is not null
$$;

create or replace function public.is_internal_user() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (
    select 1 from public.project_members
    where user_id = auth.uid() and role in ('partnerships', 'operations')
  )
$$;

create or replace function public.milestone_project(p_milestone uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select project_id from public.milestones where id = p_milestone
$$;

create or replace function public.update_project(p_update uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select m.project_id
  from public.progress_updates u
  join public.milestones m on m.id = u.milestone_id
  where u.id = p_update
$$;

create or replace function public.try_uuid(t text) returns uuid
language plpgsql immutable as $$
begin
  return t::uuid;
exception when others then
  return null;
end
$$;

-- ---------------------------------------------------------------------
-- New auth user -> profile (admin flag comes from app_metadata, which
-- users cannot edit themselves)
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, is_admin)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.email),
    coalesce((new.raw_app_meta_data ->> 'is_admin')::boolean, false)
  );
  return new;
end
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- Audit trail (append-only; written by trigger, readable by admins/staff)
-- ---------------------------------------------------------------------
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log (table_name, row_id, action, old_data, new_data, changed_by)
  values (
    tg_table_name,
    coalesce((to_jsonb(new) ->> 'id')::uuid, (to_jsonb(old) ->> 'id')::uuid),
    tg_op,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end,
    auth.uid()
  );
  return coalesce(new, old);
end
$$;

create trigger audit_projects         after insert or update or delete on public.projects         for each row execute function public.audit_row();
create trigger audit_milestones       after insert or update or delete on public.milestones       for each row execute function public.audit_row();
create trigger audit_progress_updates after insert or update or delete on public.progress_updates for each row execute function public.audit_row();
create trigger audit_donor_reports    after insert on public.donor_reports                         for each row execute function public.audit_row();

-- Reviewing an update stamps who/when automatically and freezes the figures.
create or replace function public.stamp_review() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status and new.status in ('approved', 'rejected') then
    -- independent review: nobody approves or returns their own submission
    if old.submitted_by is not null and old.submitted_by = auth.uid() then
      raise exception 'You cannot review your own update' using errcode = '42501';
    end if;
    new.reviewed_by := auth.uid();
    new.reviewed_at := now();
  end if;
  -- reviewers decide; they do not rewrite what was submitted
  new.metric_value  := old.metric_value;
  new.reported_text := old.reported_text;
  new.value_form    := old.value_form;
  new.milestone_id  := old.milestone_id;
  new.submitted_by  := old.submitted_by;
  new.origin        := old.origin;
  return new;
end
$$;

create trigger stamp_review_progress_updates
  before update on public.progress_updates
  for each row execute function public.stamp_review();

-- ---------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------
alter table public.donors           enable row level security;
alter table public.profiles         enable row level security;
alter table public.projects         enable row level security;
alter table public.project_members  enable row level security;
alter table public.sources          enable row level security;
alter table public.metrics          enable row level security;
alter table public.tranches         enable row level security;
alter table public.milestones       enable row level security;
alter table public.activities       enable row level security;
alter table public.progress_updates enable row level security;
alter table public.evidence         enable row level security;
alter table public.donor_reports    enable row level security;
alter table public.audit_log        enable row level security;

-- donors: internal users see all donors; donor readers see their own
create policy donors_select on public.donors for select to authenticated
  using (public.is_internal_user()
         or id = (select donor_id from public.profiles where id = auth.uid()));
create policy donors_admin_write on public.donors for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- profiles: own row, or admins / internal users (names in feeds); admins edit
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_internal_user());
create policy profiles_admin_write on public.profiles for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- projects
create policy projects_select on public.projects for select to authenticated
  using (public.can_view_project(id));
create policy projects_admin_insert on public.projects for insert to authenticated
  with check (public.is_admin());
create policy projects_staff_update on public.projects for update to authenticated
  using (public.is_staff_on(id)) with check (public.is_staff_on(id));
create policy projects_admin_delete on public.projects for delete to authenticated
  using (public.is_admin());

-- project_members: see your own memberships, staff see their project's team; admins grant
create policy members_select on public.project_members for select to authenticated
  using (user_id = auth.uid() or public.is_staff_on(project_id));
create policy members_admin_write on public.project_members for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- sources: public citations, readable by any signed-in user; internal users add
create policy sources_select on public.sources for select to authenticated using (true);
create policy sources_insert on public.sources for insert to authenticated
  with check (public.is_internal_user());

-- metrics / tranches / milestones: visible with the project; staff write
create policy metrics_select on public.metrics for select to authenticated
  using (public.can_view_project(project_id));
create policy metrics_write on public.metrics for all to authenticated
  using (public.is_staff_on(project_id)) with check (public.is_staff_on(project_id));

create policy tranches_select on public.tranches for select to authenticated
  using (public.is_internal_on(project_id));
create policy tranches_write on public.tranches for all to authenticated
  using (public.is_staff_on(project_id)) with check (public.is_staff_on(project_id));

create policy milestones_select on public.milestones for select to authenticated
  using (public.can_view_project(project_id));
create policy milestones_write on public.milestones for all to authenticated
  using (public.is_staff_on(project_id)) with check (public.is_staff_on(project_id));

-- activities: internal team of the project
create policy activities_select on public.activities for select to authenticated
  using (public.can_view_project(public.milestone_project(milestone_id)));
create policy activities_write on public.activities for all to authenticated
  using (public.is_internal_on(public.milestone_project(milestone_id)))
  with check (public.is_internal_on(public.milestone_project(milestone_id)));

-- progress_updates: internal team sees all; donor readers only approved
create policy updates_select on public.progress_updates for select to authenticated
  using (
    public.is_internal_on(public.milestone_project(milestone_id))
    or (status = 'approved' and public.can_view_project(public.milestone_project(milestone_id)))
  );
-- Ops (or admin) submit live updates only as themselves, only as 'pending'
create policy updates_insert on public.progress_updates for insert to authenticated
  with check (
    origin = 'live_entry'
    and submitted_by = auth.uid()
    and status = 'pending'
    and (public.is_admin()
         or public.project_role(public.milestone_project(milestone_id)) = 'operations')
  );
-- Admins import existing figures (spreadsheet / published reference) as already approved
create policy updates_admin_import on public.progress_updates for insert to authenticated
  with check (public.is_admin() and origin in ('public_import', 'spreadsheet_import'));
-- Only Partnerships on that project (or admin) review
create policy updates_review on public.progress_updates for update to authenticated
  using (public.is_staff_on(public.milestone_project(milestone_id)))
  with check (public.is_staff_on(public.milestone_project(milestone_id)));

-- evidence: internal team only (donor editions carry no photos tonight)
create policy evidence_select on public.evidence for select to authenticated
  using (public.is_internal_on(public.update_project(update_id)));
create policy evidence_insert on public.evidence for insert to authenticated
  with check (uploaded_by = auth.uid() and public.is_internal_on(public.update_project(update_id)));
create policy evidence_staff_update on public.evidence for update to authenticated
  using (public.is_staff_on(public.update_project(update_id)))
  with check (public.is_staff_on(public.update_project(update_id)));

-- donor_reports (editions): staff issue; project viewers read; never updated/deleted
create policy reports_select on public.donor_reports for select to authenticated
  using (
    public.is_internal_on(project_id)
    or (public.project_role(project_id) = 'donor_reader'
        and donor_id = (select donor_id from public.profiles where id = auth.uid()))
  );
create policy reports_insert on public.donor_reports for insert to authenticated
  with check (issued_by = auth.uid() and public.is_staff_on(project_id));

-- audit_log: admins and project staff read; nobody writes directly (trigger does)
create policy audit_select on public.audit_log for select to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------
-- Milestone status view (security_invoker => the caller's RLS applies)
-- Mirrors lib/status.ts - keep the two in sync.
-- ---------------------------------------------------------------------
create or replace view public.milestone_status
with (security_invoker = true) as
with actuals as (
  select milestone_id,
         sum(metric_value) filter (where status = 'approved' and value_form = 'exact') as approved_actual,
         string_agg(reported_text, '; ')
           filter (where status = 'approved' and value_form = 'qualified')         as approved_text,
         count(*) filter (where status = 'pending')                                  as pending_updates,
         max(created_at)                                                             as last_update_at
  from public.progress_updates
  group by milestone_id
),
base as (
  select m.id                                 as milestone_id,
         m.project_id,
         p.donor_id,
         d.name                               as donor_name,
         p.title                              as project_title,
         p.program,
         p.is_reference,
         m.title,
         coalesce(m.start_date, p.start_date) as start_date,
         m.due_date,
         m.scope_label,
         m.period_label,
         mt.name                              as metric_name,
         mt.unit                              as metric_unit,
         m.target_value,
         m.target_text,
         a.approved_actual,
         a.approved_text,
         coalesce(a.pending_updates, 0)       as pending_updates,
         a.last_update_at
  from public.milestones m
  join public.projects p  on p.id = m.project_id
  join public.donors   d  on d.id = p.donor_id
  join public.metrics  mt on mt.id = m.metric_id
  left join actuals a     on a.milestone_id = m.id
),
calc as (
  select b.*,
         case when b.target_value is not null and b.approved_actual is not null
              then round(b.approved_actual / b.target_value, 4) end as progress,
         case when b.due_date is not null and b.start_date is not null then
           least(1, greatest(0,
             (current_date - b.start_date)::numeric / nullif(b.due_date - b.start_date, 0)))
         end as expected
  from base b
)
select c.*,
       case
         when c.is_reference                                         then 'reference'
         when c.progress is null                                     then 'no_data'
         when c.progress >= 1                                        then 'complete'
         when c.due_date is not null and current_date > c.due_date   then 'delayed'
         when c.expected is not null and c.progress < c.expected - 0.30 then 'delayed'
         when c.due_date is not null and (c.due_date - current_date) <= 7
              and c.progress < 0.9                                   then 'at_risk'
         when c.expected is not null and c.progress < c.expected - 0.10 then 'at_risk'
         else 'on_track'
       end as status
from calc c;

-- ---------------------------------------------------------------------
-- Storage: private 'evidence' bucket, 5 MB, images + PDF only.
-- Object path convention: '<project_id>/<random-uuid>.<ext>'
-- Files are shown with short-lived signed URLs (600 s).
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('evidence', 'evidence', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

create policy evidence_objects_select on storage.objects for select to authenticated
  using (bucket_id = 'evidence'
         and public.is_internal_on(public.try_uuid((storage.foldername(name))[1])));

create policy evidence_objects_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'evidence'
              and public.is_internal_on(public.try_uuid((storage.foldername(name))[1])));

-- ---------------------------------------------------------------------
-- API grants. Explicit, because newer Supabase projects may not expose
-- SQL-created tables automatically. Signed-in users get table access and
-- RLS above decides which rows; anonymous visitors get nothing.
-- ---------------------------------------------------------------------
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
grant execute on all functions in schema public to authenticated, service_role;
revoke all on all tables in schema public from anon;
