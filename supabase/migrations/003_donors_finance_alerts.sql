-- =====================================================================
-- 003: Donor directory, multiple donors per project, project lifecycle,
--      financials (donations received + expenses), notifications/alerts,
--      and Nirmaan's own contact details.
--
-- Run once in Supabase -> SQL Editor after 001 and 002. Safe to re-run.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Validation helpers (the app validates too; the database has the last word)
-- ---------------------------------------------------------------------
create or replace function public.is_valid_email(t text) returns boolean
language sql immutable as $$
  select t ~* '^[A-Z0-9._%+-]+@[A-Z0-9-]+(\.[A-Z0-9-]+)*\.[A-Z]{2,}$'
$$;

-- Phones are stored normalised to E.164 (+<country code><number>), e.g. +919063149028.
-- Indian numbers must have 10 digits after +91 (mobiles start 6-9, landlines carry an STD code).
create or replace function public.is_valid_phone(t text) returns boolean
language sql immutable as $$
  select t ~ '^\+[1-9][0-9]{7,14}$'
     and (t !~ '^\+91' or t ~ '^\+91[2-9][0-9]{9}$')
$$;

create or replace function public.all_valid_phones(p text[]) returns boolean
language sql immutable as $$
  select coalesce(bool_and(public.is_valid_phone(x)), true) from unnest(p) as x
$$;

-- +919063149028 -> +91 90631 49028 ; +19807109667 -> +1 (980) 710-9667
create or replace function public.format_phone(t text) returns text
language sql immutable as $$
  select case
    when t ~ '^\+91[0-9]{10}$' then regexp_replace(t, '^\+91([0-9]{5})([0-9]{5})$', '+91 \1 \2')
    when t ~ '^\+1[0-9]{10}$'  then regexp_replace(t, '^\+1([0-9]{3})([0-9]{3})([0-9]{4})$', '+1 (\1) \2-\3')
    else t
  end
$$;

create or replace function public.format_inr(n numeric) returns text
language sql immutable as $$
  select '₹' || trim(to_char(round(n), 'FM99,99,99,99,99,990'))
$$;

-- ---------------------------------------------------------------------
-- Nirmaan's offices (shown on the Contact page, donor editions and thank-you messages)
-- ---------------------------------------------------------------------
create table if not exists public.organisation_offices (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  country     text not null,
  address     text not null,
  email       text check (email is null or public.is_valid_email(email)),
  phones      text[] not null default '{}' check (public.all_valid_phones(phones)),
  is_primary  boolean not null default false,
  sort_order  int not null default 0,
  updated_at  timestamptz not null default now()
);

insert into public.organisation_offices (name, country, address, email, phones, is_primary, sort_order) values
  ('Nirmaan HQ & GICC', 'India',
   'H.No. 3-257, Plot No. 257, 4th Floor, Trendz Spire, Beside D-Mart, Kavuri Hills, Madhapur, Rangareddy – 500033, Telangana',
   'contact@nirmaan.org', array['+919063149028', '+914048552071'], true, 1),
  ('Nirmaan USA', 'USA',
   '2814 Degarmo Dr, Bloomington, IL 61704',
   'nirmaanusa@nirmaan.org', array['+19807109667', '+13092878382'], false, 2)
on conflict (name) do update
  set country = excluded.country, address = excluded.address, email = excluded.email,
      phones = excluded.phones, is_primary = excluded.is_primary, sort_order = excluded.sort_order,
      updated_at = now();

create or replace function public.org_contact_line() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select 'Nirmaan Organization · ' || email || coalesce(' · ' || public.format_phone(phones[1]), '')
       from public.organisation_offices order by is_primary desc, sort_order limit 1),
    'Nirmaan Organization')
$$;

-- ---------------------------------------------------------------------
-- Donors: contact details (validated)
-- ---------------------------------------------------------------------
alter table public.donors add column if not exists contact_person text;
alter table public.donors add column if not exists phone text;
alter table public.donors add column if not exists address text;
alter table public.donors add column if not exists created_by uuid default auth.uid() references auth.users (id) on delete set null;

alter table public.donors drop constraint if exists donors_email_valid;
alter table public.donors add constraint donors_email_valid
  check (contact_email is null or public.is_valid_email(contact_email));
alter table public.donors drop constraint if exists donors_phone_valid;
alter table public.donors add constraint donors_phone_valid
  check (phone is null or public.is_valid_phone(phone));
alter table public.donors drop constraint if exists donors_text_lengths;
alter table public.donors add constraint donors_text_lengths
  check (length(name) between 2 and 160
         and (contact_person is null or length(contact_person) <= 120)
         and (address is null or length(address) <= 400));

-- ---------------------------------------------------------------------
-- Projects: lifecycle status (budget, start and end dates already exist)
-- ---------------------------------------------------------------------
alter table public.projects add column if not exists status text not null default 'active';
alter table public.projects drop constraint if exists projects_status_check;
alter table public.projects add constraint projects_status_check
  check (status in ('planning', 'active', 'on_hold', 'completed', 'cancelled'));
alter table public.projects add column if not exists created_by uuid default auth.uid() references auth.users (id) on delete set null;
-- Published reference projects are finished programmes
update public.projects set status = 'completed' where is_reference and status = 'active';

alter table public.projects drop constraint if exists projects_dates_order;
alter table public.projects add constraint projects_dates_order
  check (start_date is null or end_date is null or end_date >= start_date);

-- ---------------------------------------------------------------------
-- Multiple donors per project. projects.donor_id stays as the lead donor
-- and is always mirrored here (is_lead = true) by a trigger.
-- ---------------------------------------------------------------------
create table if not exists public.project_donors (
  project_id         uuid not null references public.projects (id) on delete cascade,
  donor_id           uuid not null references public.donors (id),
  committed_inr      numeric(14, 2) check (committed_inr is null or committed_inr >= 0),
  commitment_ends_on date,   -- when the pledge expires; reminders fire as it approaches
  is_lead            boolean not null default false,
  created_at         timestamptz not null default now(),
  primary key (project_id, donor_id)
);
create index if not exists project_donors_donor_idx on public.project_donors (donor_id);

-- is_lead is always derived from projects.donor_id, and a link can't be re-pointed
create or replace function public.derive_lead_flag() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and (new.project_id <> old.project_id or new.donor_id <> old.donor_id) then
    raise exception 'Remove the donor and add the new one instead' using errcode = '22023';
  end if;
  new.is_lead := exists (select 1 from public.projects where id = new.project_id and donor_id = new.donor_id);
  return new;
end
$$;

drop trigger if exists project_donors_derive_lead on public.project_donors;
create trigger project_donors_derive_lead
  before insert or update on public.project_donors
  for each row execute function public.derive_lead_flag();

create or replace function public.sync_lead_donor() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.donor_id is not distinct from old.donor_id then
    return new;
  end if;
  update public.project_donors set is_lead = false where project_id = new.id and donor_id <> new.donor_id;
  insert into public.project_donors (project_id, donor_id, is_lead)
  values (new.id, new.donor_id, true)
  on conflict (project_id, donor_id) do update set is_lead = true;
  return new;
end
$$;

drop trigger if exists projects_sync_lead_donor on public.projects;
create trigger projects_sync_lead_donor
  after insert or update of donor_id on public.projects
  for each row execute function public.sync_lead_donor();

-- Backfill existing projects (single donor funds the whole budget)
insert into public.project_donors (project_id, donor_id, is_lead, committed_inr)
select id, donor_id, true, case when is_reference then null else budget_inr end
from public.projects
on conflict (project_id, donor_id) do update set is_lead = true;

-- Donor accounts automatically get read-only access to every project their organisation funds.
create or replace function public.sync_donor_readers() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into public.project_members (project_id, user_id, role)
    select new.project_id, pr.id, 'donor_reader' from public.profiles pr where pr.donor_id = new.donor_id
    on conflict (project_id, user_id) do nothing;
    return new;
  end if;
  delete from public.project_members pm
   using public.profiles pr
   where pm.project_id = old.project_id and pm.user_id = pr.id
     and pr.donor_id = old.donor_id and pm.role = 'donor_reader';
  return old;
end
$$;

drop trigger if exists project_donors_sync_readers on public.project_donors;
create trigger project_donors_sync_readers
  after insert or delete on public.project_donors
  for each row execute function public.sync_donor_readers();

create or replace function public.sync_profile_donor_access() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.donor_id is distinct from old.donor_id then
    delete from public.project_members where user_id = new.id and role = 'donor_reader';
    if new.donor_id is not null then
      insert into public.project_members (project_id, user_id, role)
      select pd.project_id, new.id, 'donor_reader' from public.project_donors pd where pd.donor_id = new.donor_id
      on conflict (project_id, user_id) do nothing;
    end if;
  end if;
  return new;
end
$$;

drop trigger if exists profiles_sync_donor_access on public.profiles;
create trigger profiles_sync_donor_access
  after update of donor_id on public.profiles
  for each row execute function public.sync_profile_donor_access();

insert into public.project_members (project_id, user_id, role)
select pd.project_id, pr.id, 'donor_reader'
from public.project_donors pd join public.profiles pr on pr.donor_id = pd.donor_id
on conflict (project_id, user_id) do nothing;

-- ---------------------------------------------------------------------
-- Money received from donors (collections)
-- ---------------------------------------------------------------------
create table if not exists public.donations (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  donor_id    uuid not null references public.donors (id),
  amount_inr  numeric(14, 2) not null check (amount_inr > 0),
  received_on date not null default current_date,
  reference   text check (reference is null or length(reference) <= 80),  -- UTR / cheque number
  note        text check (note is null or length(note) <= 500),
  recorded_by uuid not null default auth.uid() references auth.users (id),
  created_at  timestamptz not null default now(),
  foreign key (project_id, donor_id) references public.project_donors (project_id, donor_id)
);
create index if not exists donations_project_idx on public.donations (project_id);
create index if not exists donations_donor_idx on public.donations (donor_id);

-- ---------------------------------------------------------------------
-- Spending (budget utilisation and spending split). Optionally attributed
-- to the donor whose funds paid for it: FCRA funds must never be pooled.
-- ---------------------------------------------------------------------
create table if not exists public.expenses (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  category    text not null check (category in
                ('program_delivery', 'training', 'materials', 'travel', 'staff', 'administration', 'other')),
  amount_inr  numeric(14, 2) not null check (amount_inr > 0),
  spent_on    date not null,
  description text check (description is null or length(description) <= 500),
  donor_id    uuid references public.donors (id),
  recorded_by uuid not null default auth.uid() references auth.users (id),
  created_at  timestamptz not null default now(),
  foreign key (project_id, donor_id) references public.project_donors (project_id, donor_id)
);
create index if not exists expenses_project_idx on public.expenses (project_id);

-- ---------------------------------------------------------------------
-- In-app notifications. Created only by the triggers/functions below.
-- ---------------------------------------------------------------------
create table if not exists public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  project_id uuid references public.projects (id) on delete cascade,
  kind       text not null check (kind in (
               'donation_received', 'thank_you', 'commitment_reminder', 'donation_request',
               'collection_alert', 'stakeholder_alert', 'update_submitted', 'update_reviewed',
               'access_granted', 'project_status')),
  title      text not null,
  body       text,
  link       text check (link is null or link ~ '^/'),   -- in-app paths only
  dedupe_key text,
  read_at    timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);

-- ---------------------------------------------------------------------
-- Recipient helpers + the single notify() entry point (not callable by clients)
-- ---------------------------------------------------------------------
create or replace function public.my_donor_id() returns uuid
language sql stable security definer set search_path = public as $$
  select donor_id from public.profiles where id = auth.uid()
$$;

create or replace function public.project_staff_ids(p_project uuid, p_roles text[]) returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(user_id), '{}') from public.project_members
  where project_id = p_project and role = any (p_roles)
$$;

create or replace function public.admin_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(id), '{}') from public.profiles where is_admin
$$;

create or replace function public.donor_account_ids(p_donor uuid) returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(id), '{}') from public.profiles where donor_id = p_donor
$$;

create or replace function public.notify(
  p_users uuid[], p_project uuid, p_kind text, p_title text, p_body text, p_link text,
  p_dedupe text default null, p_skip_actor boolean default true
) returns integer
language plpgsql security definer set search_path = public as $$
declare
  n integer;
begin
  insert into public.notifications (user_id, project_id, kind, title, body, link, dedupe_key, created_by)
  select distinct u, p_project, p_kind, left(p_title, 200), left(p_body, 2000), p_link, p_dedupe, auth.uid()
  from unnest(p_users) as u
  where u is not null and (not p_skip_actor or auth.uid() is null or u <> auth.uid())
  on conflict (user_id, dedupe_key) do nothing;
  get diagnostics n = row_count;
  return n;
end
$$;

-- ---------------------------------------------------------------------
-- Event triggers -> notifications
-- ---------------------------------------------------------------------

-- Donation recorded: thank-you to the donor, collection alert to the project team and admins
create or replace function public.on_donation_recorded() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_project text;
  v_donor   text;
  v_amount  text := public.format_inr(new.amount_inr);
begin
  select title into v_project from public.projects where id = new.project_id;
  select name  into v_donor   from public.donors   where id = new.donor_id;

  perform public.notify(
    public.donor_account_ids(new.donor_id), new.project_id, 'thank_you',
    'Thank you for your contribution of ' || v_amount,
    'We received ' || v_amount || ' for “' || v_project || '” on ' || to_char(new.received_on, 'DD Mon YYYY')
      || coalesce(' (ref. ' || new.reference || ')', '')
      || '. Thank you for standing with the communities this project serves. ' || public.org_contact_line(),
    '/contributions', 'donation:' || new.id);

  perform public.notify(
    public.project_staff_ids(new.project_id, array['partnerships', 'operations']) || public.admin_ids(),
    new.project_id, 'donation_received',
    'Collection received: ' || v_amount || ' from ' || v_donor,
    v_project || ' · received ' || to_char(new.received_on, 'DD Mon YYYY') || coalesce(' · ref. ' || new.reference, ''),
    '/projects/' || new.project_id, 'donation:' || new.id);
  return new;
end
$$;

drop trigger if exists notify_donations on public.donations;
create trigger notify_donations after insert on public.donations
  for each row execute function public.on_donation_recorded();

-- Field updates: Partnerships hear about new submissions; the submitter hears the decision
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
  v_label := coalesce(trim_scale(new.metric_value)::text || ' ' || v_unit, new.reported_text, 'an update');

  if tg_op = 'INSERT' and new.status = 'pending' then
    perform public.notify(
      public.project_staff_ids(v_project, array['partnerships']), v_project, 'update_submitted',
      'New update to review: +' || v_label, v_title, '/approvals', 'update:' || new.id || ':submitted');
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status
        and new.status in ('approved', 'rejected') and new.submitted_by is not null then
    perform public.notify(
      array[new.submitted_by], v_project, 'update_reviewed',
      case when new.status = 'approved' then 'Approved: +' || v_label || ' · ' || v_title
           else 'Returned for changes: ' || v_title end,
      case when new.status = 'approved' then 'Your update now counts toward the milestone.'
           else coalesce('Reviewer''s note: ' || new.review_note, 'No reason given.') end,
      '/my-work', 'update:' || new.id || ':' || new.status);
  end if;
  return new;
end
$$;

drop trigger if exists notify_progress_updates on public.progress_updates;
create trigger notify_progress_updates
  after insert or update of status on public.progress_updates
  for each row execute function public.on_update_events();

-- Assignment: tell staff when they're added to a project
create or replace function public.on_member_added() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_title text;
begin
  if new.role not in ('operations', 'partnerships') then
    return new;
  end if;
  select title into v_title from public.projects where id = new.project_id;
  perform public.notify(
    array[new.user_id], new.project_id, 'access_granted',
    'You now have ' || initcap(new.role) || ' access to ' || v_title,
    case when new.role = 'operations' then 'You can log progress updates for this project.'
         else 'You can review updates and issue donor editions for this project.' end,
    '/projects/' || new.project_id, null);
  return new;
end
$$;

drop trigger if exists notify_project_members on public.project_members;
create trigger notify_project_members after insert or update of role on public.project_members
  for each row execute function public.on_member_added();

-- Project status changes: tell the team
create or replace function public.on_project_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    perform public.notify(
      public.project_staff_ids(new.id, array['partnerships', 'operations']) || public.admin_ids(),
      new.id, 'project_status',
      new.title || ' is now ' || replace(new.status, '_', ' '),
      'Status changed from ' || replace(old.status, '_', ' ') || '.',
      '/projects/' || new.id, null);
  end if;
  return new;
end
$$;

drop trigger if exists notify_project_status on public.projects;
create trigger notify_project_status after update of status on public.projects
  for each row execute function public.on_project_status();

-- ---------------------------------------------------------------------
-- Actions people take (callable from the app; each checks authority itself)
-- ---------------------------------------------------------------------

-- "Alert all stakeholders" of a project: team, donors, or everyone
create or replace function public.send_stakeholder_alert(p_project uuid, p_audience text, p_title text, p_body text)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_users uuid[] := '{}';
begin
  if not public.is_staff_on(p_project) then
    raise exception 'Only the Partnerships team on this project (or an admin) can alert its stakeholders' using errcode = '42501';
  end if;
  if p_audience not in ('everyone', 'team', 'donors') then
    raise exception 'Unknown audience' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_title, ''))) not between 3 and 120 or length(coalesce(p_body, '')) > 1000 then
    raise exception 'Title must be 3-120 characters and the message under 1,000' using errcode = '22023';
  end if;
  if p_audience in ('everyone', 'team') then
    v_users := v_users || public.project_staff_ids(p_project, array['partnerships', 'operations']) || public.admin_ids();
  end if;
  if p_audience in ('everyone', 'donors') then
    v_users := v_users || (select coalesce(array_agg(pr.id), '{}') from public.profiles pr
                            join public.project_donors pd on pd.donor_id = pr.donor_id
                           where pd.project_id = p_project);
  end if;
  return public.notify(v_users, p_project, 'stakeholder_alert', trim(p_title), nullif(trim(p_body), ''),
                       '/projects/' || p_project, null);
end
$$;

-- "Alert to donate": ask one of the project's donors for a contribution
create or replace function public.request_donation(p_project uuid, p_donor uuid, p_amount numeric, p_message text)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_project text;
begin
  if not public.is_staff_on(p_project) then
    raise exception 'Only the Partnerships team on this project (or an admin) can request donations' using errcode = '42501';
  end if;
  if not exists (select 1 from public.project_donors where project_id = p_project and donor_id = p_donor) then
    raise exception 'That donor is not linked to this project' using errcode = '22023';
  end if;
  if p_amount is not null and p_amount <= 0 then
    raise exception 'Amount must be positive' using errcode = '22023';
  end if;
  select title into v_project from public.projects where id = p_project;
  return public.notify(
    public.donor_account_ids(p_donor), p_project, 'donation_request',
    'Request to contribute to ' || v_project || coalesce(': ' || public.format_inr(p_amount), ''),
    coalesce(nullif(trim(left(p_message, 800)), '') || ' ', '') || public.org_contact_line(),
    '/contributions', null);
end
$$;

-- Reminders for commitments that expire within p_days with money still to come.
-- One reminder per commitment per day (dedupe key), so pressing the button twice is safe.
create or replace function public.run_commitment_reminders(p_days integer default 30)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  r          record;
  total      integer := 0;
  v_left     numeric;
  v_when     text;
begin
  if not (public.is_admin()
          or exists (select 1 from public.project_members where user_id = auth.uid() and role = 'partnerships')) then
    raise exception 'Only Partnerships staff or an admin can send reminders' using errcode = '42501';
  end if;
  for r in
    select pd.project_id, pd.donor_id, pd.committed_inr, pd.commitment_ends_on, p.title, d.name,
           coalesce((select sum(dn.amount_inr) from public.donations dn
                      where dn.project_id = pd.project_id and dn.donor_id = pd.donor_id), 0) as received
    from public.project_donors pd
    join public.projects p on p.id = pd.project_id
    join public.donors d   on d.id = pd.donor_id
    where pd.commitment_ends_on is not null and pd.committed_inr is not null
      and pd.commitment_ends_on <= current_date + p_days
      and p.status in ('planning', 'active', 'on_hold')
      and public.is_staff_on(pd.project_id)
  loop
    v_left := r.committed_inr - r.received;
    continue when v_left <= 0;
    v_when := to_char(r.commitment_ends_on, 'DD Mon YYYY');
    total := total + public.notify(
      public.donor_account_ids(r.donor_id), r.project_id, 'commitment_reminder',
      case when r.commitment_ends_on < current_date
           then 'Your commitment to ' || r.title || ' expired on ' || v_when
           else 'Reminder: your commitment to ' || r.title || ' ends on ' || v_when end,
      public.format_inr(v_left) || ' of your ' || public.format_inr(r.committed_inr) || ' commitment is still to be received. '
        || public.org_contact_line(),
      '/contributions', 'reminder:' || r.project_id || ':' || r.donor_id || ':' || current_date, false);
    total := total + public.notify(
      public.project_staff_ids(r.project_id, array['partnerships']) || public.admin_ids(), r.project_id, 'collection_alert',
      'Collect ' || public.format_inr(v_left) || ' from ' || r.name || ' by ' || v_when,
      r.title || ': ' || public.format_inr(r.received) || ' of ' || public.format_inr(r.committed_inr) || ' received so far.',
      '/projects/' || r.project_id, 'reminder:' || r.project_id || ':' || r.donor_id || ':' || current_date, false);
  end loop;
  return total;
end
$$;

create or replace function public.mark_notifications_read(p_ids uuid[] default null) returns integer
language sql security definer set search_path = public as $$
  with u as (
    update public.notifications set read_at = now()
     where user_id = auth.uid() and read_at is null and (p_ids is null or id = any (p_ids))
    returning 1)
  select count(*)::int from u
$$;

-- Who may see a donor organisation's record
create or replace function public.can_view_donor(p_donor uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or p_donor = (select donor_id from public.profiles where id = auth.uid())
      or exists (select 1 from public.donors d where d.id = p_donor and d.created_by = auth.uid())
      or exists (select 1 from public.project_donors pd where pd.donor_id = p_donor and public.is_internal_on(pd.project_id))
      or exists (select 1 from public.projects p where p.donor_id = p_donor and public.can_view_project(p.id))
$$;

create or replace function public.is_partnerships_anywhere() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.project_members where user_id = auth.uid() and role = 'partnerships')
$$;

-- ---------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------
alter table public.organisation_offices enable row level security;
alter table public.project_donors       enable row level security;
alter table public.donations            enable row level security;
alter table public.expenses             enable row level security;
alter table public.notifications        enable row level security;

-- Donors: admins see all; Ops and Partnerships see donors of their own projects; donor accounts see themselves
drop policy if exists donors_select on public.donors;
create policy donors_select on public.donors for select to authenticated
  using (public.can_view_donor(id));
drop policy if exists donors_staff_insert on public.donors;
create policy donors_staff_insert on public.donors for insert to authenticated
  with check (public.is_admin() or public.is_partnerships_anywhere());
drop policy if exists donors_staff_update on public.donors;
create policy donors_staff_update on public.donors for update to authenticated
  using (public.is_admin() or created_by = auth.uid()
         or exists (select 1 from public.project_donors pd where pd.donor_id = donors.id and public.is_staff_on(pd.project_id)))
  with check (true);

-- Project team: Ops and Partnerships on a project see its whole team
drop policy if exists members_select on public.project_members;
create policy members_select on public.project_members for select to authenticated
  using (user_id = auth.uid() or public.is_internal_on(project_id));

drop policy if exists offices_select on public.organisation_offices;
create policy offices_select on public.organisation_offices for select to authenticated using (true);
drop policy if exists offices_admin_write on public.organisation_offices;
create policy offices_admin_write on public.organisation_offices for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Project donors: the team sees every donor on the project; a donor account sees only its own commitment
drop policy if exists project_donors_select on public.project_donors;
create policy project_donors_select on public.project_donors for select to authenticated
  using (public.is_internal_on(project_id) or donor_id = public.my_donor_id());
drop policy if exists project_donors_write on public.project_donors;
drop policy if exists project_donors_insert on public.project_donors;
create policy project_donors_insert on public.project_donors for insert to authenticated
  with check (public.is_staff_on(project_id));
drop policy if exists project_donors_update on public.project_donors;
create policy project_donors_update on public.project_donors for update to authenticated
  using (public.is_staff_on(project_id)) with check (public.is_staff_on(project_id));
-- The lead donor is changed on the project itself, never removed here
drop policy if exists project_donors_delete on public.project_donors;
create policy project_donors_delete on public.project_donors for delete to authenticated
  using (public.is_staff_on(project_id) and not is_lead);

-- Co-funders' donor accounts can read editions issued for their organisation
drop policy if exists reports_select on public.donor_reports;
create policy reports_select on public.donor_reports for select to authenticated
  using (
    public.is_internal_on(project_id)
    or (public.project_role(project_id) = 'donor_reader' and donor_id = public.my_donor_id())
  );

-- Donations: the team sees all; donors see their own; Partnerships record; only admins delete
drop policy if exists donations_select on public.donations;
create policy donations_select on public.donations for select to authenticated
  using (public.is_internal_on(project_id) or donor_id = public.my_donor_id());
drop policy if exists donations_insert on public.donations;
create policy donations_insert on public.donations for insert to authenticated
  with check (recorded_by = auth.uid() and public.is_staff_on(project_id));
drop policy if exists donations_admin_delete on public.donations;
create policy donations_admin_delete on public.donations for delete to authenticated
  using (public.is_admin());

-- Expenses: the team records and sees all; donors see what their own funds paid for; only admins delete
drop policy if exists expenses_select on public.expenses;
create policy expenses_select on public.expenses for select to authenticated
  using (public.is_internal_on(project_id) or (donor_id is not null and donor_id = public.my_donor_id()));
drop policy if exists expenses_insert on public.expenses;
create policy expenses_insert on public.expenses for insert to authenticated
  with check (recorded_by = auth.uid() and public.is_internal_on(project_id));
drop policy if exists expenses_admin_delete on public.expenses;
create policy expenses_admin_delete on public.expenses for delete to authenticated
  using (public.is_admin());

-- Notifications: you only ever see your own (they're created by the functions above)
drop policy if exists notifications_select on public.notifications;
create policy notifications_select on public.notifications for select to authenticated
  using (user_id = auth.uid());

-- Audit trail for money and donor records
drop trigger if exists audit_donations on public.donations;
create trigger audit_donations after insert or update or delete on public.donations
  for each row execute function public.audit_row();
drop trigger if exists audit_expenses on public.expenses;
create trigger audit_expenses after insert or update or delete on public.expenses
  for each row execute function public.audit_row();
drop trigger if exists audit_project_donors on public.project_donors;
create trigger audit_project_donors after insert or update or delete on public.project_donors
  for each row execute function public.audit_row();
drop trigger if exists audit_donors on public.donors;
create trigger audit_donors after insert or update or delete on public.donors
  for each row execute function public.audit_row();

-- ---------------------------------------------------------------------
-- API grants
-- ---------------------------------------------------------------------
grant select, insert, update, delete
  on public.organisation_offices, public.project_donors, public.donations, public.expenses, public.notifications
  to authenticated;
grant all
  on public.organisation_offices, public.project_donors, public.donations, public.expenses, public.notifications
  to service_role;
revoke all
  on public.organisation_offices, public.project_donors, public.donations, public.expenses, public.notifications
  from anon;

-- Internal helpers: never callable from the browser
revoke execute on function public.notify(uuid[], uuid, text, text, text, text, text, boolean) from public, anon, authenticated;
revoke execute on function public.project_staff_ids(uuid, text[]) from public, anon, authenticated;
revoke execute on function public.admin_ids() from public, anon, authenticated;
revoke execute on function public.donor_account_ids(uuid) from public, anon, authenticated;
revoke execute on function public.org_contact_line() from public, anon, authenticated;

-- Actions the app calls
revoke execute on function public.send_stakeholder_alert(uuid, text, text, text) from public, anon;
revoke execute on function public.request_donation(uuid, uuid, numeric, text) from public, anon;
revoke execute on function public.run_commitment_reminders(integer) from public, anon;
revoke execute on function public.mark_notifications_read(uuid[]) from public, anon;
grant execute on function public.send_stakeholder_alert(uuid, text, text, text) to authenticated;
grant execute on function public.request_donation(uuid, uuid, numeric, text) to authenticated;
grant execute on function public.run_commitment_reminders(integer) to authenticated;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;
grant execute on function public.my_donor_id(), public.can_view_donor(uuid), public.is_partnerships_anywhere(),
  public.is_valid_email(text), public.is_valid_phone(text), public.all_valid_phones(text[]),
  public.format_phone(text), public.format_inr(numeric)
  to authenticated, service_role;
