-- 011: plain wording in messages the database writes.
-- Budget changes read "from X to Y" instead of using an arrow, and an edition's covering message
-- follows a middle dot instead of a long dash. Same function bodies as 009 (and 006 for
-- send_edition) otherwise. ASCII only: every other character is a U&'' escape, as in 009.
-- Run in the Supabase SQL editor after 010. Safe to run more than once.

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
      'Budget changed from ' || coalesce(public.format_inr(old.budget_inr), 'not set') || ' to '
        || coalesce(public.format_inr(new.budget_inr), 'not set'));
  end if;
  return new;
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
    'From ' || coalesce(public.format_inr(p.budget_inr), 'not set') || ' to ' || public.format_inr(p_new) || U&' \00B7 waiting for the donor',
    '/projects/' || p_project || '?tab=money', null);
  perform public.log_event(p_project, 'change_requested',
    'Budget change requested: from ' || coalesce(public.format_inr(p.budget_inr), 'not set') || ' to ' || public.format_inr(p_new),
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
    v_what := 'Budget change from ' || coalesce(public.format_inr(cr.old_budget_inr), 'not set') || ' to ' || public.format_inr(cr.new_budget_inr);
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
      r.period_label || U&' \00B7 Edition ' || lpad(r.revision::text, 2, '0')
        || coalesce(U&' \00B7 ' || nullif(trim(p_message), ''), ''),
      '/reports/' || p_report,
      'edition:' || v_send);
  end if;
  return n;
end
$$;
