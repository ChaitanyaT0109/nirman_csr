-- 009: Re-create six functions from 008 whose text literals were garbled when 008 was pasted
-- into the SQL editor (arrows, curly quotes and middle dots came through as mojibake).
-- Same definitions as 008, with every non-ASCII character written as a U&'' escape so this
-- file is plain ASCII and cannot be garbled by a copy/paste. CREATE OR REPLACE keeps grants.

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
      case when new.status = 'approved' then 'Approved: ' || v_label || U&' \00B7 ' || v_title
           else 'Returned for changes: ' || v_title end,
      case when new.status = 'approved' then 'Your update is now part of the project record.'
           else coalesce('Reviewer''s note: ' || new.review_note, 'No reason given.') end,
      '/projects/' || v_project, 'update:' || new.id || ':' || new.status);
  end if;
  return new;
end
$$;

create or replace function public.log_edition_issued() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.origin = 'app' then
    perform public.log_event(new.project_id, 'edition_issued',
      'Report issued: ' || new.period_label || U&' \00B7 Edition ' || lpad(new.revision::text, 2, '0'),
      null, new.id);
  end if;
  return new;
end
$$;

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
      'Budget ' || coalesce(public.format_inr(old.budget_inr), 'not set') || U&' \2192 '
        || coalesce(public.format_inr(new.budget_inr), 'not set'));
  end if;
  return new;
end
$$;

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
  perform public.log_event(m.project_id, 'change_requested', U&'Ops suggested a change to \201C' || m.title || U&'\201D',
    trim(p_reason), null, v_id);
  return v_id;
end
$$;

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
    coalesce(public.format_inr(p.budget_inr), 'Not set') || U&' \2192 ' || public.format_inr(p_new) || U&' \00B7 waiting for the donor',
    '/projects/' || p_project || '?tab=money', null);
  perform public.log_event(p_project, 'change_requested',
    'Budget change requested: ' || coalesce(public.format_inr(p.budget_inr), 'not set') || U&' \2192 ' || public.format_inr(p_new),
    trim(p_reason), null, v_id);
  return v_id;
end
$$;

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
    v_what := 'Budget ' || coalesce(public.format_inr(cr.old_budget_inr), 'not set') || U&' \2192 ' || public.format_inr(cr.new_budget_inr);
    if p_decision = 'approved' then
      update public.projects set budget_inr = cr.new_budget_inr where id = cr.project_id;
    end if;
  else
    select * into m from public.milestones where id = cr.milestone_id;
    v_what := U&'\201C' || m.title || U&'\201D';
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
    concat_ws(U&' \00B7 ', nullif(trim(p_donor_ref), ''), nullif(trim(p_note), '')), null, p_id);
end
$$;
