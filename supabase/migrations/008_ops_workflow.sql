-- =====================================================================
-- 008: Nirmaan's real Ops workflow.
--   * Projects carry the Ops tracker's fields: vertical, place, beneficiaries, type, RAG + reason.
--   * Line items are agreed in two steps: Partnerships enter them (draft) -> Ops check
--     feasibility (accept, or propose new dates/target) -> agreed. Only agreed items are
--     tracked and shown to donors.
--   * Ops report a monthly status + note per line item (deliverables), as in the tracker.
--   * Budget revisions need the donor's decision, which arrives by email and is recorded here.
--   * A per-project communication log, and a readable project history for staff.
--   * A "projects seeking funding" list for donors that reveals no other donor.
-- Run once in Supabase -> SQL Editor after 007. Safe to re-run.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Projects: Ops tracker fields
-- ---------------------------------------------------------------------
alter table public.projects add column if not exists vertical        text;
alter table public.projects add column if not exists project_type    text;
alter table public.projects add column if not exists beneficiaries   integer;
alter table public.projects add column if not exists district        text;
alter table public.projects add column if not exists state           text;
alter table public.projects add column if not exists started_fy      text;
alter table public.projects add column if not exists seeking_funding boolean not null default false;
alter table public.projects add column if not exists rag             text;
alter table public.projects add column if not exists rag_reason      text;
alter table public.projects add column if not exists rag_set_by      uuid references auth.users (id) on delete set null;
alter table public.projects add column if not exists rag_set_at      timestamptz;

alter table public.projects drop constraint if exists projects_vertical_check;
alter table public.projects add constraint projects_vertical_check check (vertical is null or vertical in (
  'holistic_education', 'economic_empowerment', 'health_wellbeing', 'environment_sustainability',
  'rural_development', 'disaster_relief', 'community_development'));
alter table public.projects drop constraint if exists projects_type_check;
alter table public.projects add constraint projects_type_check
  check (project_type is null or project_type in ('new', 'renewal', 'multi_year'));
alter table public.projects drop constraint if exists projects_beneficiaries_check;
alter table public.projects add constraint projects_beneficiaries_check
  check (beneficiaries is null or beneficiaries >= 0);
alter table public.projects drop constraint if exists projects_place_len;
alter table public.projects add constraint projects_place_len check (
  (district is null or char_length(district) <= 80) and (state is null or char_length(state) <= 80));
alter table public.projects drop constraint if exists projects_started_fy_check;
alter table public.projects add constraint projects_started_fy_check
  check (started_fy is null or started_fy ~ '^FY \d{4}-\d{2}$');
alter table public.projects drop constraint if exists projects_rag_check;
alter table public.projects add constraint projects_rag_check check (rag is null or rag in ('red', 'amber', 'green'));
alter table public.projects drop constraint if exists projects_rag_reason_check;
alter table public.projects add constraint projects_rag_reason_check check (
  (rag_reason is null or char_length(rag_reason) <= 500)
  and (rag is null or rag = 'green' or char_length(trim(coalesce(rag_reason, ''))) >= 5)) not valid;

create index if not exists projects_vertical_idx on public.projects (vertical);
create index if not exists projects_status_idx on public.projects (status);

-- Existing projects: vertical from the programme name (reference projects stay without one)
update public.projects set vertical = case
    when program in ('Youth Employment', 'Economic Empowerment', 'Women in Technology') then 'economic_empowerment'
    when program in ('School Transformation', 'Education', 'Holistic Education')     then 'holistic_education'
    when program in ('Environment', 'Environment & Sustainability')                  then 'environment_sustainability'
    when program in ('Village Development', 'Rural Development')                     then 'rural_development'
    when program in ('Health', 'Health & Well-being')                                then 'health_wellbeing'
    when program in ('Inclusion & Livelihoods', 'Community Development')             then 'community_development'
    when program in ('Disaster Relief', 'Disaster Relief & Rehabilitation')          then 'disaster_relief'
  end
where vertical is null and not is_reference;

-- Who set the RAG and when is stamped here; the live budget can only change through a
-- donor-approved revision (decide_change_request). SECURITY INVOKER on purpose: inside
-- that security-definer function current_user is the function owner, so it may update;
-- a direct API call runs as 'authenticated' and is blocked. Seeds run as service_role.
create or replace function public.guard_project_change() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.rag is not null then
      new.rag_set_by := auth.uid();
      new.rag_set_at := now();
    end if;
    return new;
  end if;

  if new.rag is distinct from old.rag or new.rag_reason is distinct from old.rag_reason then
    new.rag_set_by := auth.uid();
    new.rag_set_at := now();
  else
    new.rag_set_by := old.rag_set_by;
    new.rag_set_at := old.rag_set_at;
  end if;

  if current_user = 'authenticated' and not public.is_admin() then
    if old.budget_inr is not null
       and new.budget_inr is distinct from old.budget_inr
       and old.status <> 'planning' then
      raise exception 'The budget of a running project changes only through a budget revision approved by the donor.'
        using errcode = '42501';
    end if;
    -- no stepping back to 'planning' to edit the budget freely
    if new.status = 'planning' and old.status <> 'planning' then
      raise exception 'A project that has started can''t go back to planning.' using errcode = '42501';
    end if;
  end if;
  return new;
end
$$;
drop trigger if exists guard_project_change on public.projects;
create trigger guard_project_change before insert or update on public.projects
  for each row execute function public.guard_project_change();

-- ---------------------------------------------------------------------
-- 2. Line items: kind + two-step agreement
-- ---------------------------------------------------------------------
alter table public.milestones add column if not exists kind         text not null default 'number';
alter table public.milestones add column if not exists review_state text not null default 'draft';
alter table public.milestones add column if not exists agreed_at    timestamptz;
alter table public.milestones add column if not exists agreed_by    uuid references auth.users (id) on delete set null;

alter table public.milestones drop constraint if exists milestones_kind_check;
alter table public.milestones add constraint milestones_kind_check check (kind in ('number', 'deliverable'));
alter table public.milestones drop constraint if exists milestones_review_state_check;
alter table public.milestones add constraint milestones_review_state_check
  check (review_state in ('draft', 'change_proposed', 'agreed'));

-- Existing line items were agreed before this workflow existed. (Runs first: rows created
-- after this migration have 'review_state' in their audit record, so a re-run skips them.)
update public.milestones set review_state = 'agreed', agreed_at = created_at
where agreed_at is null and review_state = 'draft'
  and not exists (select 1 from public.audit_log a where a.table_name = 'milestones' and a.row_id = milestones.id
                  and a.new_data ? 'review_state');
update public.milestones m set kind = 'deliverable'
from public.metrics mt
where mt.id = m.metric_id and mt.name = 'Deliverable' and mt.unit = 'done' and m.kind <> 'deliverable';

-- Partnerships can't skip the Ops feasibility check: from the API, new line items start as
-- drafts and the agreement fields only change through the functions below. SECURITY INVOKER
-- on purpose (same reasoning as guard_project_change).
create or replace function public.guard_line_item_state() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if current_user = 'authenticated' and not public.is_admin() then
    if tg_op = 'INSERT' then
      new.review_state := 'draft';
      new.agreed_at := null;
      new.agreed_by := null;
    else
      new.review_state := old.review_state;
      new.agreed_at := old.agreed_at;
      new.agreed_by := old.agreed_by;
    end if;
  end if;
  return new;
end
$$;
drop trigger if exists guard_line_item_state on public.milestones;
create trigger guard_line_item_state before insert or update on public.milestones
  for each row execute function public.guard_line_item_state();

create or replace function public.milestone_is_tracked(p_milestone uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.milestones where id = p_milestone and agreed_at is not null)
$$;

-- Ops can report on a line item only once it is agreed, on a live (non-reference) project
create or replace function public.can_report_on(p_milestone uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.milestones m join public.projects p on p.id = m.project_id
    where m.id = p_milestone and m.agreed_at is not null
      and not p.is_reference and p.status not in ('completed', 'cancelled'))
$$;

-- Donors see only agreed line items (and only updates on them)
drop policy if exists milestones_select on public.milestones;
create policy milestones_select on public.milestones for select to authenticated
  using (public.is_internal_on(project_id)
         or (agreed_at is not null and public.can_view_project(project_id)));

-- ---------------------------------------------------------------------
-- 3. Progress updates: monthly status + note
-- ---------------------------------------------------------------------
alter table public.progress_updates add column if not exists reported_status text;
alter table public.progress_updates add column if not exists period_month    date;

alter table public.progress_updates drop constraint if exists progress_updates_reported_status_check;
alter table public.progress_updates add constraint progress_updates_reported_status_check
  check (reported_status is null or reported_status in ('on_track', 'at_risk', 'delayed', 'completed'));

update public.progress_updates
set period_month = date_trunc('month', created_at at time zone 'Asia/Kolkata')::date
where period_month is null;
alter table public.progress_updates
  alter column period_month set default (date_trunc('month', now() at time zone 'Asia/Kolkata'))::date;
alter table public.progress_updates alter column period_month set not null;
alter table public.progress_updates drop constraint if exists progress_updates_period_month_check;
alter table public.progress_updates add constraint progress_updates_period_month_check
  check (extract(day from period_month) = 1);
create index if not exists progress_updates_month_idx on public.progress_updates (milestone_id, period_month);

-- Replace the unnamed value-form checks from 001 (their generated names vary) with named ones
do $$
declare
  c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.progress_updates'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%value_form%'
      and conname not in ('progress_updates_value_form_allowed', 'progress_updates_value_shape')
  loop
    execute format('alter table public.progress_updates drop constraint %I', c.conname);
  end loop;
end
$$;
alter table public.progress_updates drop constraint if exists progress_updates_value_form_allowed;
alter table public.progress_updates add constraint progress_updates_value_form_allowed
  check (value_form in ('exact', 'qualified', 'status'));
alter table public.progress_updates drop constraint if exists progress_updates_value_shape;
alter table public.progress_updates add constraint progress_updates_value_shape check (
     (value_form = 'exact'     and metric_value is not null)
  or (value_form = 'qualified' and reported_text is not null)
  or (value_form = 'status'    and metric_value is null
                               and (reported_status is not null or char_length(trim(coalesce(note, ''))) > 0)));

-- Reviewers decide; they do not rewrite what was submitted (now also status, month and note)
create or replace function public.stamp_review() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status and new.status in ('approved', 'rejected') then
    if old.submitted_by is not null and old.submitted_by = auth.uid() then
      raise exception 'You cannot review your own update' using errcode = '42501';
    end if;
    new.reviewed_by := auth.uid();
    new.reviewed_at := now();
  end if;
  new.metric_value    := old.metric_value;
  new.reported_text   := old.reported_text;
  new.reported_status := old.reported_status;
  new.period_month    := old.period_month;
  new.note            := old.note;
  new.value_form      := old.value_form;
  new.milestone_id    := old.milestone_id;
  new.submitted_by    := old.submitted_by;
  new.origin          := old.origin;
  return new;
end
$$;

-- Ops submit live updates as themselves, as 'pending', on agreed line items, for this month or earlier
drop policy if exists updates_insert on public.progress_updates;
create policy updates_insert on public.progress_updates for insert to authenticated
  with check (
    origin = 'live_entry'
    and submitted_by = auth.uid()
    and status = 'pending'
    and period_month <= (date_trunc('month', now() at time zone 'Asia/Kolkata'))::date
    and public.can_report_on(milestone_id)
    and (public.is_admin()
         or public.project_role(public.milestone_project(milestone_id)) = 'operations')
  );
drop policy if exists updates_select on public.progress_updates;
create policy updates_select on public.progress_updates for select to authenticated
  using (
    public.is_internal_on(public.milestone_project(milestone_id))
    or (status = 'approved'
        and public.milestone_is_tracked(milestone_id)
        and public.can_view_project(public.milestone_project(milestone_id)))
  );

-- Notification wording for status-only updates
create or replace function public.on_update_events() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_title   text;
  v_project uuid;
  v_unit    text;
  v_label   text;
begin
  if new.origin <> 'live_entry' then
    return new;
  end if;
  select m.title, m.project_id, mt.unit into v_title, v_project, v_unit
  from public.milestones m join public.metrics mt on mt.id = m.metric_id
  where m.id = new.milestone_id;
  v_label := coalesce('+' || trim_scale(new.metric_value)::text || ' ' || v_unit,
                      new.reported_text,
                      initcap(replace(new.reported_status, '_', ' ')),
                      'a note');

  if tg_op = 'INSERT' and new.status = 'pending' then
    perform public.notify(
      public.project_staff_ids(v_project, array['partnerships']), v_project, 'update_submitted',
      'New update to review: ' || v_label, v_title, '/approvals', 'update:' || new.id || ':submitted');
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status
        and new.status in ('approved', 'rejected') and new.submitted_by is not null then
    perform public.notify(
      array[new.submitted_by], v_project, 'update_reviewed',
      case when new.status = 'approved' then 'Approved: ' || v_label || ' · ' || v_title
           else 'Returned for changes: ' || v_title end,
      case when new.status = 'approved' then 'Your update is now part of the project record.'
           else coalesce('Reviewer''s note: ' || new.review_note, 'No reason given.') end,
      '/projects/' || v_project, 'update:' || new.id || ':' || new.status);
  end if;
  return new;
end
$$;

-- ---------------------------------------------------------------------
-- 4. Editions: period kind + imported "sent outside the app" rows
-- ---------------------------------------------------------------------
alter table public.donor_reports add column if not exists period_kind  text not null default 'other';
alter table public.donor_reports add column if not exists period_start date;
alter table public.donor_reports add column if not exists origin       text not null default 'app';
alter table public.donor_reports drop constraint if exists donor_reports_period_kind_check;
alter table public.donor_reports add constraint donor_reports_period_kind_check
  check (period_kind in ('monthly', 'quarterly', 'annual', 'other'));
alter table public.donor_reports drop constraint if exists donor_reports_origin_check;
alter table public.donor_reports add constraint donor_reports_origin_check
  check (origin in ('app', 'spreadsheet_import'));

drop policy if exists reports_insert on public.donor_reports;
create policy reports_insert on public.donor_reports for insert to authenticated
  with check (
    issued_by = auth.uid()
    and origin = 'app'
    and public.is_staff_on(project_id)
    and exists (select 1 from public.project_donors pd
                 where pd.project_id = donor_reports.project_id and pd.donor_id = donor_reports.donor_id)
  );

-- ---------------------------------------------------------------------
-- 5. Change requests: line-item changes (from Ops) and budget revisions (donor decides)
-- ---------------------------------------------------------------------
create table if not exists public.change_requests (
  id               uuid primary key default gen_random_uuid(),
  project_id       uuid not null references public.projects (id) on delete cascade,
  milestone_id     uuid references public.milestones (id) on delete cascade,
  kind             text not null check (kind in ('line_item', 'budget')),
  old_start_date   date,
  new_start_date   date,
  old_due_date     date,
  new_due_date     date,
  old_target_value numeric(14, 2),
  new_target_value numeric(14, 2) check (new_target_value is null or new_target_value > 0),
  old_budget_inr   numeric(14, 2),
  new_budget_inr   numeric(14, 2) check (new_budget_inr is null or new_budget_inr > 0),
  reason           text not null check (char_length(trim(reason)) between 5 and 1000),
  status           text not null default 'pending'
                   check (status in ('pending', 'approved', 'declined', 'withdrawn')),
  raised_by        uuid not null default auth.uid() references auth.users (id),
  raised_at        timestamptz not null default now(),
  decided_by       uuid references auth.users (id),
  decided_at       timestamptz,
  decision_note    text check (decision_note is null or char_length(decision_note) <= 1000),
  decided_via      text check (decided_via is null or decided_via in ('internal', 'donor_email')),
  donor_decided_on date,
  donor_reference  text check (donor_reference is null or char_length(donor_reference) <= 200),
  check ((kind = 'budget' and milestone_id is null and new_budget_inr is not null)
      or (kind = 'line_item' and milestone_id is not null and new_budget_inr is null))
);
create index if not exists change_requests_project_idx on public.change_requests (project_id, raised_at desc);
create unique index if not exists change_requests_one_pending_item
  on public.change_requests (milestone_id) where status = 'pending' and kind = 'line_item';
create unique index if not exists change_requests_one_pending_budget
  on public.change_requests (project_id) where status = 'pending' and kind = 'budget';

alter table public.change_requests enable row level security;
drop policy if exists change_requests_select on public.change_requests;
create policy change_requests_select on public.change_requests for select to authenticated
  using (public.is_internal_on(project_id));
-- No insert/update/delete policies: changes go through the functions below.
revoke insert, update, delete on public.change_requests from authenticated, anon;
grant select on public.change_requests to authenticated;
grant all on public.change_requests to service_role;
revoke all on public.change_requests from anon;

drop trigger if exists audit_change_requests on public.change_requests;
create trigger audit_change_requests after insert or update or delete on public.change_requests
  for each row execute function public.audit_row();

-- ---------------------------------------------------------------------
-- 6. Communication log (append-only): emails in/out, calls, notes + system events
-- ---------------------------------------------------------------------
create table if not exists public.project_log (
  id                uuid primary key default gen_random_uuid(),
  project_id        uuid not null references public.projects (id) on delete cascade,
  source            text not null default 'manual' check (source in ('manual', 'system')),
  kind              text not null check (kind in (
                      'note', 'email_in', 'email_out', 'call', 'meeting', 'donor_ack',
                      'update_reviewed', 'edition_issued', 'edition_sent', 'change_requested',
                      'change_decided', 'rag_changed', 'status_changed', 'budget_changed',
                      'review_requested', 'line_items_agreed')),
  summary           text not null check (char_length(trim(summary)) between 3 and 300),
  body              text check (body is null or char_length(body) <= 2000),
  occurred_on       date not null default current_date,
  report_id         uuid references public.donor_reports (id) on delete set null,
  change_request_id uuid references public.change_requests (id) on delete set null,
  update_id         uuid references public.progress_updates (id) on delete set null,
  attachment_path   text,
  attachment_mime   text check (attachment_mime is null or attachment_mime in
                      ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  created_by        uuid default auth.uid() references auth.users (id) on delete set null,
  created_at        timestamptz not null default now(),
  check (source = 'system' or kind in ('note', 'email_in', 'email_out', 'call', 'meeting', 'donor_ack')),
  check ((attachment_path is null) = (attachment_mime is null))
);
create index if not exists project_log_project_idx on public.project_log (project_id, occurred_on desc, created_at desc);

alter table public.project_log enable row level security;
drop policy if exists project_log_select on public.project_log;
create policy project_log_select on public.project_log for select to authenticated
  using (public.is_internal_on(project_id));
drop policy if exists project_log_insert on public.project_log;
create policy project_log_insert on public.project_log for insert to authenticated
  with check (
    source = 'manual'
    and created_by = auth.uid()
    and occurred_on <= current_date + 1
    and public.is_internal_on(project_id)
    and (report_id is null or exists (select 1 from public.donor_reports r
                                       where r.id = report_id and r.project_id = project_log.project_id))
    and change_request_id is null
    and update_id is null
    and (attachment_path is null or attachment_path like project_id::text || '/log/%')
  );
-- Append-only: no update/delete policies
revoke update, delete on public.project_log from authenticated, anon;
grant select, insert on public.project_log to authenticated;
grant all on public.project_log to service_role;
revoke all on public.project_log from anon;

-- One private entry point for system log rows (like notify(): never callable by clients)
create or replace function public.log_event(
  p_project uuid, p_kind text, p_summary text, p_body text default null,
  p_report uuid default null, p_change uuid default null, p_update uuid default null
) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.project_log (project_id, source, kind, summary, body, report_id, change_request_id, update_id, created_by)
  values (p_project, 'system', p_kind, left(p_summary, 300), left(p_body, 2000), p_report, p_change, p_update, auth.uid());
end
$$;
revoke execute on function public.log_event(uuid, text, text, text, uuid, uuid, uuid) from public, anon, authenticated;

-- System events -> log
create or replace function public.log_update_review() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_title   text;
  v_project uuid;
begin
  if new.origin <> 'live_entry' or new.status is not distinct from old.status
     or new.status not in ('approved', 'rejected') then
    return new;
  end if;
  select title, project_id into v_title, v_project from public.milestones where id = new.milestone_id;
  perform public.log_event(v_project, 'update_reviewed',
    case when new.status = 'approved' then 'Update approved: ' else 'Update returned: ' end || v_title,
    coalesce(new.review_note, new.note), null, null, new.id);
  return new;
end
$$;
drop trigger if exists log_update_review on public.progress_updates;
create trigger log_update_review after update of status on public.progress_updates
  for each row execute function public.log_update_review();

create or replace function public.log_edition_issued() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.origin = 'app' then
    perform public.log_event(new.project_id, 'edition_issued',
      'Report issued: ' || new.period_label || ' · Edition ' || lpad(new.revision::text, 2, '0'),
      null, new.id);
  end if;
  return new;
end
$$;
drop trigger if exists log_edition_issued on public.donor_reports;
create trigger log_edition_issued after insert on public.donor_reports
  for each row execute function public.log_edition_issued();

create or replace function public.log_edition_sent() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r public.donor_reports%rowtype;
begin
  select * into r from public.donor_reports where id = new.report_id;
  perform public.log_event(r.project_id, 'edition_sent',
    'Report sent to donor: ' || r.period_label, new.message, r.id);
  return new;
end
$$;
drop trigger if exists log_edition_sent on public.edition_sends;
create trigger log_edition_sent after insert on public.edition_sends
  for each row execute function public.log_edition_sent();

create or replace function public.log_project_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.rag is distinct from old.rag or new.rag_reason is distinct from old.rag_reason then
    perform public.log_event(new.id, 'rag_changed',
      'Status set to ' || case new.rag when 'red' then 'Delayed' when 'amber' then 'At risk'
                                       when 'green' then 'On track' else 'No status' end,
      new.rag_reason);
  end if;
  if new.status is distinct from old.status then
    perform public.log_event(new.id, 'status_changed',
      'Project ' || replace(new.status, '_', ' '), 'Was ' || replace(old.status, '_', ' ') || '.');
  end if;
  if new.budget_inr is distinct from old.budget_inr then
    perform public.log_event(new.id, 'budget_changed',
      'Budget ' || coalesce(public.format_inr(old.budget_inr), 'not set') || ' → '
        || coalesce(public.format_inr(new.budget_inr), 'not set'));
  end if;
  return new;
end
$$;
drop trigger if exists log_project_change on public.projects;
create trigger log_project_change after update on public.projects
  for each row execute function public.log_project_change();

-- Attachments for log entries live in the private 'evidence' bucket under '<project>/log/'.
-- The existing evidence_objects_* policies already limit that folder to the project's team.

-- ---------------------------------------------------------------------
-- 7. Notifications for the new steps
-- ---------------------------------------------------------------------
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'donation_received', 'thank_you', 'commitment_reminder', 'donation_request',
  'collection_alert', 'stakeholder_alert', 'update_submitted', 'update_reviewed',
  'access_granted', 'project_status', 'donor_signup', 'account_update', 'edition_sent',
  'line_item_review', 'change_request'));

-- ---------------------------------------------------------------------
-- 8. Workflow functions (each checks authority itself)
-- ---------------------------------------------------------------------

-- Partnerships: ask the project's Ops to check the draft line items
create or replace function public.request_feasibility_review(p_project uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare
  n       integer;
  v_title text;
begin
  if not public.is_staff_on(p_project) then
    raise exception 'Only the Partnerships team on this project can ask for a feasibility check' using errcode = '42501';
  end if;
  select count(*) into n from public.milestones where project_id = p_project and review_state = 'draft';
  if n = 0 then
    raise exception 'There are no draft line items to check' using errcode = '22023';
  end if;
  select title into v_title from public.projects where id = p_project;
  perform public.notify(
    public.project_staff_ids(p_project, array['operations']), p_project, 'line_item_review',
    'Check ' || n || ' line item' || case when n = 1 then '' else 's' end || ': ' || v_title,
    'Confirm each one is feasible, or suggest new dates or targets.',
    '/projects/' || p_project || '?tab=items', null);
  perform public.log_event(p_project, 'review_requested',
    'Sent ' || n || ' line item' || case when n = 1 then '' else 's' end || ' to Ops for a feasibility check');
  return n;
end
$$;

-- Ops: confirm draft line items are feasible -> agreed
create or replace function public.accept_line_items(p_ids uuid[]) returns integer
language plpgsql security definer set search_path = public as $$
declare
  m       record;
  n       integer := 0;
  v_proj  uuid;
begin
  for m in select id, project_id, review_state from public.milestones where id = any (p_ids) loop
    if not (public.is_admin() or coalesce(public.project_role(m.project_id) = 'operations', false)) then
      raise exception 'Only the Ops team on this project can confirm line items' using errcode = '42501';
    end if;
    if m.review_state <> 'draft' then
      continue;
    end if;
    update public.milestones
       set review_state = 'agreed', agreed_at = now(), agreed_by = auth.uid()
     where id = m.id;
    n := n + 1;
    v_proj := m.project_id;
  end loop;
  if n > 0 then
    perform public.notify(
      public.project_staff_ids(v_proj, array['partnerships']), v_proj, 'line_item_review',
      n || ' line item' || case when n = 1 then '' else 's' end || ' confirmed by Ops',
      'They are now tracked and visible to the donor.', '/projects/' || v_proj || '?tab=items', null);
    perform public.log_event(v_proj, 'line_items_agreed',
      'Ops confirmed ' || n || ' line item' || case when n = 1 then '' else 's' end || ' as feasible');
  end if;
  return n;
end
$$;

-- Ops: propose different dates / target for a line item
create or replace function public.propose_line_item_change(
  p_milestone uuid, p_start date, p_due date, p_target numeric, p_reason text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  m        public.milestones%rowtype;
  v_ref    boolean;
  v_id     uuid;
  v_start  date;
  v_due    date;
  v_target numeric;
begin
  select * into m from public.milestones where id = p_milestone;
  if not found then raise exception 'Line item not found' using errcode = 'P0002'; end if;
  if not (public.is_admin() or coalesce(public.project_role(m.project_id) = 'operations', false)) then
    raise exception 'Only the Ops team on this project can suggest changes' using errcode = '42501';
  end if;
  select is_reference into v_ref from public.projects where id = m.project_id;
  if v_ref then raise exception 'Published reference projects are read-only' using errcode = '42501'; end if;
  if char_length(trim(coalesce(p_reason, ''))) < 5 then
    raise exception 'Say why the change is needed' using errcode = '22023';
  end if;
  -- blank = keep as is; deliverables have no target to change
  v_start  := coalesce(p_start, m.start_date);
  v_due    := coalesce(p_due, m.due_date);
  v_target := case when m.kind = 'deliverable' then m.target_value else coalesce(p_target, m.target_value) end;
  if v_target is not null and v_target <= 0 then
    raise exception 'The target must be above 0' using errcode = '22023';
  end if;
  if v_start is not distinct from m.start_date and v_due is not distinct from m.due_date
     and v_target is not distinct from m.target_value then
    raise exception 'Change at least one of the dates or the target' using errcode = '22023';
  end if;
  if v_start is not null and v_due is not null and v_due < v_start then
    raise exception 'The due date must be after the start date' using errcode = '22023';
  end if;
  if exists (select 1 from public.change_requests where milestone_id = p_milestone and status = 'pending') then
    raise exception 'A change for this line item is already waiting for a decision' using errcode = '23505';
  end if;

  insert into public.change_requests (project_id, milestone_id, kind,
    old_start_date, new_start_date, old_due_date, new_due_date, old_target_value, new_target_value, reason)
  values (m.project_id, m.id, 'line_item',
    m.start_date, v_start, m.due_date, v_due, m.target_value,
    case when m.kind = 'deliverable' then null else v_target end, trim(p_reason))
  returning id into v_id;

  update public.milestones set review_state = 'change_proposed' where id = m.id;

  perform public.notify(
    public.project_staff_ids(m.project_id, array['partnerships']), m.project_id, 'change_request',
    'Ops suggest a change: ' || m.title, trim(p_reason), '/projects/' || m.project_id || '?tab=items', null);
  perform public.log_event(m.project_id, 'change_requested', 'Ops suggested a change to “' || m.title || '”',
    trim(p_reason), null, v_id);
  return v_id;
end
$$;

-- Partnerships: ask the donor (by email) to approve a new budget
create or replace function public.request_budget_revision(p_project uuid, p_new numeric, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  p           public.projects%rowtype;
  v_committed numeric;
  v_id        uuid;
begin
  if not public.is_staff_on(p_project) then
    raise exception 'Only the Partnerships team on this project can request a budget change' using errcode = '42501';
  end if;
  select * into p from public.projects where id = p_project;
  if p.is_reference or p.status in ('completed', 'cancelled') then
    raise exception 'This project is closed' using errcode = '22023';
  end if;
  if p_new is null or p_new <= 0 or p_new > 1000000000000 then
    raise exception 'Enter the new budget in rupees' using errcode = '22023';
  end if;
  if p_new is not distinct from p.budget_inr then
    raise exception 'The new budget is the same as the current one' using errcode = '22023';
  end if;
  select coalesce(sum(committed_inr), 0) into v_committed from public.project_donors where project_id = p_project;
  if p_new < v_committed then
    raise exception 'The new budget can''t be below what donors have already committed (%)', public.format_inr(v_committed)
      using errcode = '22023';
  end if;
  if char_length(trim(coalesce(p_reason, ''))) < 5 then
    raise exception 'Say why the budget needs to change' using errcode = '22023';
  end if;

  insert into public.change_requests (project_id, kind, old_budget_inr, new_budget_inr, reason)
  values (p_project, 'budget', p.budget_inr, p_new, trim(p_reason))
  returning id into v_id;

  perform public.notify(
    public.project_staff_ids(p_project, array['partnerships']) || public.admin_ids(), p_project, 'change_request',
    'Budget change requested: ' || p.title,
    coalesce(public.format_inr(p.budget_inr), 'Not set') || ' → ' || public.format_inr(p_new) || ' · waiting for the donor',
    '/projects/' || p_project || '?tab=money', null);
  perform public.log_event(p_project, 'change_requested',
    'Budget change requested: ' || coalesce(public.format_inr(p.budget_inr), 'not set') || ' → ' || public.format_inr(p_new),
    trim(p_reason), null, v_id);
  return v_id;
end
$$;

-- Partnerships: record the decision. Budget changes need the donor's emailed decision.
create or replace function public.decide_change_request(
  p_id uuid, p_decision text, p_note text default null,
  p_donor_date date default null, p_donor_ref text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  cr     public.change_requests%rowtype;
  m      public.milestones%rowtype;
  v_via  text;
  v_what text;
begin
  select * into cr from public.change_requests where id = p_id;
  if not found then raise exception 'Request not found' using errcode = 'P0002'; end if;
  if not public.is_staff_on(cr.project_id) then
    raise exception 'Only the Partnerships team on this project can decide' using errcode = '42501';
  end if;
  if cr.status <> 'pending' then
    raise exception 'This request has already been decided' using errcode = '22023';
  end if;
  if p_decision not in ('approved', 'declined') then
    raise exception 'Choose approve or decline' using errcode = '22023';
  end if;
  if p_note is not null and char_length(p_note) > 1000 then
    raise exception 'Keep the note under 1,000 characters' using errcode = '22001';
  end if;
  if p_donor_ref is not null and char_length(p_donor_ref) > 200 then
    raise exception 'Keep the email reference under 200 characters' using errcode = '22001';
  end if;

  if cr.kind = 'budget' then
    if char_length(trim(coalesce(p_donor_ref, ''))) < 3 or p_donor_date is null then
      raise exception 'Record the donor''s email (date and subject) for a budget decision' using errcode = '22023';
    end if;
    if p_donor_date > current_date then
      raise exception 'The donor''s reply date can''t be in the future' using errcode = '22023';
    end if;
    v_via := 'donor_email';
  else
    v_via := case when char_length(trim(coalesce(p_donor_ref, ''))) >= 3 then 'donor_email' else 'internal' end;
    if p_decision = 'declined' and char_length(trim(coalesce(p_note, ''))) < 5 then
      raise exception 'Tell Ops why the change was declined' using errcode = '22023';
    end if;
  end if;

  update public.change_requests
     set status = p_decision, decided_by = auth.uid(), decided_at = now(),
         decision_note = nullif(trim(p_note), ''), decided_via = v_via,
         donor_decided_on = p_donor_date, donor_reference = nullif(trim(p_donor_ref), '')
   where id = p_id;

  if cr.kind = 'budget' then
    v_what := 'Budget ' || coalesce(public.format_inr(cr.old_budget_inr), 'not set') || ' → ' || public.format_inr(cr.new_budget_inr);
    if p_decision = 'approved' then
      update public.projects set budget_inr = cr.new_budget_inr where id = cr.project_id;
    end if;
  else
    select * into m from public.milestones where id = cr.milestone_id;
    v_what := '“' || m.title || '”';
    if p_decision = 'approved' then
      update public.milestones
         set start_date   = coalesce(cr.new_start_date, start_date),
             due_date     = coalesce(cr.new_due_date, due_date),
             target_value = coalesce(cr.new_target_value, target_value),
             review_state = 'agreed',
             agreed_at    = coalesce(agreed_at, now()),
             agreed_by    = coalesce(agreed_by, auth.uid())
       where id = m.id;
    else
      update public.milestones
         set review_state = case when agreed_at is null then 'draft' else 'agreed' end
       where id = m.id;
    end if;
  end if;

  perform public.notify(array[cr.raised_by], cr.project_id, 'change_request',
    initcap(p_decision) || ': ' || v_what,
    coalesce(nullif(trim(p_note), ''), case when v_via = 'donor_email' then 'Decision recorded from the donor''s email.' end),
    '/projects/' || cr.project_id, 'change:' || p_id || ':' || p_decision);
  perform public.log_event(cr.project_id, 'change_decided',
    initcap(p_decision) || ': ' || v_what
      || case when v_via = 'donor_email' then ' (donor email' || coalesce(', ' || to_char(p_donor_date, 'DD Mon YYYY'), '') || ')' else '' end,
    concat_ws(' · ', nullif(trim(p_donor_ref), ''), nullif(trim(p_note), '')), null, p_id);
end
$$;

-- Whoever raised a request (or project staff) can withdraw it while it's pending
create or replace function public.withdraw_change_request(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  cr public.change_requests%rowtype;
begin
  select * into cr from public.change_requests where id = p_id;
  if not found then raise exception 'Request not found' using errcode = 'P0002'; end if;
  if not (public.is_staff_on(cr.project_id)
          or (cr.raised_by = auth.uid() and public.is_internal_on(cr.project_id))) then
    raise exception 'You can''t withdraw this request' using errcode = '42501';
  end if;
  if cr.status <> 'pending' then
    raise exception 'This request has already been decided' using errcode = '22023';
  end if;
  update public.change_requests set status = 'withdrawn', decided_by = auth.uid(), decided_at = now() where id = p_id;
  if cr.milestone_id is not null then
    update public.milestones
       set review_state = case when agreed_at is null then 'draft' else 'agreed' end
     where id = cr.milestone_id;
  end if;
end
$$;

-- ---------------------------------------------------------------------
-- 9. Project history for audits (staff on the project). Reads the audit trail; leaves out
--    donor contact records and frozen edition payloads.
-- ---------------------------------------------------------------------
create or replace function public.project_history(p_project uuid, p_limit integer default 300)
returns table (changed_at timestamptz, actor text, entity text, entity_label text, action text, changes jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff_on(p_project) then
    raise exception 'Only the Partnerships team on this project can see its history' using errcode = '42501';
  end if;
  return query
  with rows as (
    select a.* from public.audit_log a
    where (a.table_name = 'projects' and a.row_id = p_project)
       or (a.table_name in ('milestones', 'project_donors', 'donations', 'expenses', 'change_requests', 'donor_reports')
           and coalesce(a.new_data, a.old_data) ->> 'project_id' = p_project::text)
       or (a.table_name = 'progress_updates'
           and (coalesce(a.new_data, a.old_data) ->> 'milestone_id') in
               (select id::text from public.milestones where project_id = p_project))
       or (a.table_name = 'edition_sends'
           and (coalesce(a.new_data, a.old_data) ->> 'report_id') in
               (select id::text from public.donor_reports where project_id = p_project))
    order by a.changed_at desc, a.id desc
    limit least(greatest(coalesce(p_limit, 300), 1), 1000)
  ),
  noise(k) as (
    values ('frozen_payload'), ('created_at'), ('id'), ('project_id'), ('rag_set_at'), ('rag_set_by'),
           ('agreed_by'), ('reviewed_at'), ('reviewed_by'), ('submitted_by'), ('recorded_by'),
           ('issued_by'), ('raised_by'), ('decided_by'), ('created_by'), ('sent_by')
  )
  select r.changed_at,
         coalesce(pr.full_name, case when r.changed_by is null then 'System import' else 'Someone' end),
         r.table_name,
         left(coalesce(r.new_data ->> 'title', r.old_data ->> 'title',
                       r.new_data ->> 'period_label', r.old_data ->> 'period_label',
                       r.new_data ->> 'reason', r.old_data ->> 'reason',
                       r.new_data ->> 'category', r.new_data ->> 'reference',
                       r.new_data ->> 'reported_text', r.new_data ->> 'note', ''), 120),
         r.action,
         case r.action
           when 'UPDATE' then (
             select coalesce(jsonb_object_agg(k, jsonb_build_object('from', r.old_data -> k, 'to', r.new_data -> k)), '{}')
             from jsonb_object_keys(r.new_data) k
             where k not in (select n.k from noise n) and (r.old_data -> k) is distinct from (r.new_data -> k))
           when 'INSERT' then (
             select coalesce(jsonb_object_agg(e.key, e.value), '{}')
             from jsonb_each(r.new_data) e
             where e.key not in (select n.k from noise n) and e.value <> 'null'::jsonb)
           else (
             select coalesce(jsonb_object_agg(e.key, e.value), '{}')
             from jsonb_each(r.old_data) e
             where e.key not in (select n.k from noise n) and e.value <> 'null'::jsonb)
         end
  from rows r
  left join public.profiles pr on pr.id = r.changed_by
  order by r.changed_at desc, r.id desc;
end
$$;

-- ---------------------------------------------------------------------
-- 10. Projects seeking funding: what a donor may see about projects it doesn't fund.
--     Never donor names, donor counts or individual commitments.
-- ---------------------------------------------------------------------
create or replace function public.projects_seeking_funding()
returns table (project_id uuid, title text, vertical text, program text, location text, district text,
               state text, beneficiaries integer, start_date date, end_date date, budget_inr numeric,
               gap_inr numeric, funded_pct numeric, you_fund boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not (public.my_donor_id() is not null or public.is_internal_user()) then
    raise exception 'Sign in with an approved account to see funding opportunities' using errcode = '42501';
  end if;
  return query
  select p.id, p.title, p.vertical, p.program, p.location, p.district, p.state, p.beneficiaries,
         p.start_date, p.end_date, p.budget_inr,
         p.budget_inr - coalesce(c.committed, 0),
         round(100 * coalesce(c.committed, 0) / p.budget_inr, 0),
         coalesce(c.mine, false)
  from public.projects p
  left join lateral (
    select sum(pd.committed_inr) as committed,
           bool_or(pd.donor_id = public.my_donor_id()) as mine
    from public.project_donors pd where pd.project_id = p.id
  ) c on true
  where p.seeking_funding and not p.is_reference
    and p.status in ('planning', 'active')
    and p.budget_inr > 0
    and p.budget_inr - coalesce(c.committed, 0) > 0
  order by p.budget_inr - coalesce(c.committed, 0) desc;
end
$$;

-- ---------------------------------------------------------------------
-- 11. Status view: kind, agreement, monthly status + latest note
--     (drop + create because columns are added in the middle; grants re-applied below)
-- ---------------------------------------------------------------------
drop view if exists public.milestone_status;
create view public.milestone_status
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
latest_status as (
  select distinct on (milestone_id) milestone_id, reported_status
  from public.progress_updates
  where status = 'approved' and reported_status is not null
  order by milestone_id, period_month desc, created_at desc
),
latest_note as (
  select distinct on (milestone_id) milestone_id, note, period_month
  from public.progress_updates
  where status = 'approved' and char_length(trim(coalesce(note, ''))) > 0
  order by milestone_id, period_month desc, created_at desc
),
base as (
  select m.id                                 as milestone_id,
         m.project_id,
         p.donor_id,
         coalesce(public.donor_name(p.donor_id), 'Lead donor') as donor_name,
         p.title                              as project_title,
         p.program,
         p.vertical,
         p.rag,
         p.status                             as project_status,
         p.is_reference,
         m.title,
         m.kind,
         m.review_state,
         m.agreed_at,
         m.agreed_at is not null              as is_tracked,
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
         a.last_update_at,
         ls.reported_status                   as latest_status,
         ln.note                              as latest_note,
         ln.period_month                      as latest_note_month
  from public.milestones m
  join public.projects p  on p.id = m.project_id
  join public.metrics  mt on mt.id = m.metric_id
  left join actuals a        on a.milestone_id = m.id
  left join latest_status ls on ls.milestone_id = m.id
  left join latest_note ln   on ln.milestone_id = m.id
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
         when c.is_reference then 'reference'
         when not c.is_tracked then 'draft'
         -- numbers: progress against the target, as before
         when c.kind = 'number' and c.progress is not null then
           case
             when c.progress >= 1                                           then 'complete'
             when c.due_date is not null and current_date > c.due_date      then 'delayed'
             when c.expected is not null and c.progress < c.expected - 0.30 then 'delayed'
             when c.due_date is not null and (c.due_date - current_date) <= 7
                  and c.progress < 0.9                                      then 'at_risk'
             when c.expected is not null and c.progress < c.expected - 0.10 then 'at_risk'
             else 'on_track'
           end
         -- deliverables (and numbers without figures yet): the latest reported status, then the due date
         when c.latest_status = 'completed' or (c.kind = 'deliverable' and coalesce(c.approved_actual, 0) >= 1)
                                                                            then 'complete'
         when c.due_date is not null and current_date > c.due_date         then 'delayed'
         when c.latest_status = 'delayed'                                   then 'delayed'
         when c.latest_status = 'at_risk'                                   then 'at_risk'
         when c.latest_status = 'on_track'                                  then 'on_track'
         else 'no_data'
       end as status
from calc c;

-- Line item x month: the latest approved note and status for each month (the tracker's grid)
drop view if exists public.line_item_months;
create view public.line_item_months
with (security_invoker = true) as
select distinct on (u.milestone_id, u.period_month)
       u.milestone_id,
       m.project_id,
       u.period_month,
       u.reported_status,
       u.note,
       u.reported_text,
       sum(u.metric_value) filter (where u.value_form = 'exact')
         over (partition by u.milestone_id, u.period_month) as month_value,
       u.created_at
from public.progress_updates u
join public.milestones m on m.id = u.milestone_id
where u.status = 'approved'
order by u.milestone_id, u.period_month, u.created_at desc;

-- ---------------------------------------------------------------------
-- 12. Grants
-- ---------------------------------------------------------------------
grant select on public.milestone_status, public.line_item_months to authenticated, service_role;
revoke all on public.milestone_status, public.line_item_months from anon;

revoke execute on function public.guard_project_change() from public, anon, authenticated;
revoke execute on function public.guard_line_item_state() from public, anon, authenticated;
revoke execute on function public.log_update_review() from public, anon, authenticated;
revoke execute on function public.log_edition_issued() from public, anon, authenticated;
revoke execute on function public.log_edition_sent() from public, anon, authenticated;
revoke execute on function public.log_project_change() from public, anon, authenticated;

revoke execute on function public.milestone_is_tracked(uuid) from public, anon;
revoke execute on function public.can_report_on(uuid) from public, anon;
revoke execute on function public.request_feasibility_review(uuid) from public, anon;
revoke execute on function public.accept_line_items(uuid[]) from public, anon;
revoke execute on function public.propose_line_item_change(uuid, date, date, numeric, text) from public, anon;
revoke execute on function public.request_budget_revision(uuid, numeric, text) from public, anon;
revoke execute on function public.decide_change_request(uuid, text, text, date, text) from public, anon;
revoke execute on function public.withdraw_change_request(uuid) from public, anon;
revoke execute on function public.project_history(uuid, integer) from public, anon;
revoke execute on function public.projects_seeking_funding() from public, anon;

grant execute on function
  public.milestone_is_tracked(uuid), public.can_report_on(uuid),
  public.request_feasibility_review(uuid), public.accept_line_items(uuid[]),
  public.propose_line_item_change(uuid, date, date, numeric, text),
  public.request_budget_revision(uuid, numeric, text),
  public.decide_change_request(uuid, text, text, date, text),
  public.withdraw_change_request(uuid),
  public.project_history(uuid, integer), public.projects_seeking_funding()
  to authenticated, service_role;
