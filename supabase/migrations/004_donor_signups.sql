-- =====================================================================
-- 004: Donor self sign-up with staff verification.
--
-- A new donor creates their own account from /auth/sign-up. Their request lands here as
-- 'pending': the account can't see any donor data until an admin or Partnerships staff
-- member approves it (as a new donor organisation, or linked to an existing one).
-- Run once in Supabase -> SQL Editor after 003. Safe to re-run.
-- =====================================================================

create table if not exists public.donor_signups (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null unique references auth.users (id) on delete cascade,
  organisation_name text not null check (length(organisation_name) between 2 and 160),
  funding_type      text not null check (funding_type in ('domestic', 'foreign_fcra')),
  contact_person    text not null check (length(contact_person) between 2 and 120),
  email             text not null check (public.is_valid_email(email)),
  phone             text not null check (public.is_valid_phone(phone)),
  address           text check (address is null or length(address) <= 400),
  message           text check (message is null or length(message) <= 1000),
  status            text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  donor_id          uuid references public.donors (id) on delete set null,
  review_note       text check (review_note is null or length(review_note) <= 500),
  reviewed_by       uuid references auth.users (id) on delete set null,
  reviewed_at       timestamptz,
  created_at        timestamptz not null default now()
);
create index if not exists donor_signups_status_idx on public.donor_signups (status, created_at desc);

-- New notification kinds
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'donation_received', 'thank_you', 'commitment_reminder', 'donation_request',
  'collection_alert', 'stakeholder_alert', 'update_submitted', 'update_reviewed',
  'access_granted', 'project_status', 'donor_signup', 'account_update'));

create or replace function public.reviewer_ids() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(distinct id), '{}') from (
    select id from public.profiles where is_admin
    union
    select user_id from public.project_members where role = 'partnerships'
  ) r
$$;

create or replace function public.can_review_signups() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or public.is_partnerships_anywhere()
$$;

-- Tell admins and Partnerships staff about each new sign-up
create or replace function public.on_donor_signup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.notify(
    public.reviewer_ids(), null, 'donor_signup',
    'New donor sign-up: ' || new.organisation_name,
    new.contact_person || ' (' || new.email || ', ' || public.format_phone(new.phone) || ') wants to support Nirmaan'
      || case when new.funding_type = 'foreign_fcra' then ' with foreign (FCRA) funds' else '' end
      || coalesce('. “' || left(new.message, 300) || '”', '.') || ' Verify the organisation before approving.',
    '/donors/signups', 'signup:' || new.id, false);
  return new;
end
$$;

drop trigger if exists notify_donor_signup on public.donor_signups;
create trigger notify_donor_signup after insert on public.donor_signups
  for each row execute function public.on_donor_signup();

-- Approve (as a new donor, or linked to an existing donor) or reject a sign-up
create or replace function public.review_donor_signup(
  p_signup uuid, p_decision text, p_existing_donor uuid default null, p_note text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  s       public.donor_signups;
  v_donor uuid;
  v_name  text;
begin
  if not public.can_review_signups() then
    raise exception 'Only admins and Partnerships staff can review donor sign-ups' using errcode = '42501';
  end if;
  select * into s from public.donor_signups where id = p_signup for update;
  if not found then
    raise exception 'That sign-up no longer exists' using errcode = '22023';
  end if;
  if s.status <> 'pending' then
    raise exception 'That sign-up was already reviewed' using errcode = '22023';
  end if;
  if p_decision not in ('approve', 'reject') then
    raise exception 'Unknown decision' using errcode = '22023';
  end if;
  if p_decision = 'reject' and length(trim(coalesce(p_note, ''))) < 5 then
    raise exception 'Say why the sign-up is being declined (at least a few words)' using errcode = '22023';
  end if;

  if p_decision = 'approve' then
    if p_existing_donor is not null then
      select id, name into v_donor, v_name from public.donors where id = p_existing_donor;
      if v_donor is null then
        raise exception 'That donor organisation no longer exists' using errcode = '22023';
      end if;
    else
      if exists (select 1 from public.donors where lower(name) = lower(s.organisation_name)) then
        raise exception 'A donor called “%” already exists. Link the sign-up to it instead, if it is the same organisation.', s.organisation_name
          using errcode = '23505';
      end if;
      insert into public.donors (name, funding_type, contact_person, contact_email, phone, address, created_by)
      values (s.organisation_name, s.funding_type, s.contact_person, s.email, s.phone, s.address, auth.uid())
      returning id, name into v_donor, v_name;
    end if;

    -- Linking the account to the donor gives it read-only access to every project that donor funds
    update public.profiles set donor_id = v_donor where id = s.user_id;
    update public.donor_signups
       set status = 'approved', donor_id = v_donor, review_note = nullif(trim(p_note), ''),
           reviewed_by = auth.uid(), reviewed_at = now()
     where id = p_signup;
    perform public.notify(
      array[s.user_id], null, 'account_update',
      'Welcome to Nirmaan, your donor account is verified',
      'Your account is now linked to ' || v_name || '. You''ll see each project you fund, its approved progress and your contributions. '
        || public.org_contact_line(),
      '/contributions', 'signup:' || s.id || ':approved', false);
    return v_donor;
  end if;

  update public.donor_signups
     set status = 'rejected', review_note = trim(p_note), reviewed_by = auth.uid(), reviewed_at = now()
   where id = p_signup;
  perform public.notify(
    array[s.user_id], null, 'account_update',
    'We couldn''t verify your donor sign-up',
    trim(p_note) || ' ' || public.org_contact_line(),
    '/welcome', 'signup:' || s.id || ':rejected', false);
  return null;
end
$$;

-- Only verified donors (already in the donor directory) can be linked to projects; that is
-- guaranteed because sign-ups never create donor rows until approved.

alter table public.donor_signups enable row level security;
drop policy if exists signups_select on public.donor_signups;
create policy signups_select on public.donor_signups for select to authenticated
  using (user_id = auth.uid() or public.can_review_signups());
-- No insert/update/delete policies: sign-ups are created by the server's sign-up action
-- (service role) and reviewed only through review_donor_signup().

grant select on public.donor_signups to authenticated;
revoke insert, update, delete on public.donor_signups from authenticated;
revoke all on public.donor_signups from anon;
grant all on public.donor_signups to service_role;

revoke execute on function public.reviewer_ids() from public, anon, authenticated;
revoke execute on function public.review_donor_signup(uuid, text, uuid, text) from public, anon;
grant execute on function public.review_donor_signup(uuid, text, uuid, text) to authenticated;
grant execute on function public.can_review_signups() to authenticated;

drop trigger if exists audit_donor_signups on public.donor_signups;
create trigger audit_donor_signups after insert or update or delete on public.donor_signups
  for each row execute function public.audit_row();
