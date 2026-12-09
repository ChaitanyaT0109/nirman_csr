-- =====================================================================
-- 005: Donor privacy on co-funded projects.
--
-- A donor account must never see another donor organisation's record (contact person,
-- email, phone, address), even when both fund the same project. The dashboard view only
-- needs the lead donor's NAME, so it gets that through a narrow function instead of
-- joining the donors table (which would also hide co-funded projects from co-funders).
-- Run once in Supabase -> SQL Editor after 004. Safe to re-run.
-- =====================================================================

-- Who may read a donor organisation's full record
create or replace function public.can_view_donor(p_donor uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or p_donor = (select donor_id from public.profiles where id = auth.uid())
      or exists (select 1 from public.donors d where d.id = p_donor and d.created_by = auth.uid())
      or exists (select 1 from public.project_donors pd
                  where pd.donor_id = p_donor and public.is_internal_on(pd.project_id))
$$;

-- A donor's NAME only, for anyone who can see a project that donor funds
create or replace function public.donor_name(p_donor uuid) returns text
language sql stable security definer set search_path = public as $$
  select d.name from public.donors d
  where d.id = p_donor
    and (public.can_view_donor(p_donor)
         or exists (select 1 from public.projects p where p.donor_id = p_donor and public.can_view_project(p.id))
         or exists (select 1 from public.project_donors pd where pd.donor_id = p_donor and public.can_view_project(pd.project_id)))
$$;
revoke execute on function public.donor_name(uuid) from public, anon;
grant execute on function public.donor_name(uuid) to authenticated, service_role;

-- Same view as 001, but the donor name comes from donor_name() instead of a join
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
         coalesce(public.donor_name(p.donor_id), 'Lead donor') as donor_name,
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

-- An edition can only be issued to a donor that actually funds the project (lead or co-funder),
-- so no donor ever receives an edition about a project it has nothing to do with.
drop policy if exists reports_insert on public.donor_reports;
create policy reports_insert on public.donor_reports for insert to authenticated
  with check (
    issued_by = auth.uid()
    and public.is_staff_on(project_id)
    and exists (select 1 from public.project_donors pd
                 where pd.project_id = donor_reports.project_id and pd.donor_id = donor_reports.donor_id)
  );
