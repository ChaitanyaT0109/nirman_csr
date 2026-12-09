-- =====================================================================
-- 007: Project spending totals for donors.
--      Most spending is pooled (not tagged to one donor), so a donor who could only
--      see "spent from your funds" saw ₹0 on an active project. This returns the
--      project's spending per category: totals only, no descriptions, dates or who
--      recorded them. Only people who can already see the project get anything back.
-- Run once in Supabase -> SQL Editor after 006. Safe to re-run.
-- =====================================================================

create or replace function public.project_spending(p_projects uuid[])
returns table (project_id uuid, category text, amount_inr numeric)
language sql stable security definer set search_path = public as $$
  select e.project_id, e.category, sum(e.amount_inr)
  from public.expenses e
  where e.project_id = any (p_projects)
    and public.can_view_project(e.project_id)
  group by e.project_id, e.category
$$;

revoke execute on function public.project_spending(uuid[]) from public, anon;
grant execute on function public.project_spending(uuid[]) to authenticated, service_role;
