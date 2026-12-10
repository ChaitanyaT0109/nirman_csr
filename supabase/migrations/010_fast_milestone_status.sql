-- =====================================================================
-- 010: faster milestone_status
-- The 008 view aggregated EVERY progress update (with row-level security checks on each row)
-- before a page could filter to one project, so a single project page took several seconds.
-- Same columns, same results: the per-line-item figures now come from LATERAL lookups that use
-- the (milestone_id, period_month) index, so a filter on project_id only touches that project.
-- "create or replace" keeps the existing grants. ASCII only (safe to paste in the SQL editor).
-- =====================================================================

create index if not exists progress_updates_milestone_created_idx
  on public.progress_updates (milestone_id, created_at desc);

create or replace view public.milestone_status
with (security_invoker = true) as
with base as (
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
  left join lateral (
    select sum(u.metric_value) filter (where u.status = 'approved' and u.value_form = 'exact') as approved_actual,
           string_agg(u.reported_text, '; ')
             filter (where u.status = 'approved' and u.value_form = 'qualified')               as approved_text,
           count(*) filter (where u.status = 'pending')                                        as pending_updates,
           max(u.created_at)                                                                   as last_update_at
    from public.progress_updates u
    where u.milestone_id = m.id
  ) a on true
  left join lateral (
    select u.reported_status
    from public.progress_updates u
    where u.milestone_id = m.id and u.status = 'approved' and u.reported_status is not null
    order by u.period_month desc, u.created_at desc
    limit 1
  ) ls on true
  left join lateral (
    select u.note, u.period_month
    from public.progress_updates u
    where u.milestone_id = m.id and u.status = 'approved' and char_length(trim(coalesce(u.note, ''))) > 0
    order by u.period_month desc, u.created_at desc
    limit 1
  ) ln on true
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

grant select on public.milestone_status to authenticated, service_role;
revoke all on public.milestone_status from anon;
