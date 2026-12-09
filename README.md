# Nirmaan CSR Tracker

One place where Nirmaan's Partnerships team and Operations Managers track every donor project:
field updates → approval → live milestone status → a frozen, donor-ready edition. It also tracks the money
(commitments from several donors per project, donations received, spending, budget utilisation), sends in-app
notifications (thank-yous, collection alerts, commitment reminders), and lets new donors sign up for verification.
Existing Excel trackers move in with a single CSV upload.

**Stack:** Next.js 16 (App Router) · Supabase (Postgres, Auth, row-level security, private Storage) ·
shadcn/ui + Tailwind v4 · deploy on Vercel.

## Run it (about 10 minutes)

1. **Create a Supabase project** (a fresh one, just for the hackathon) at supabase.com.
2. **Create the database:** Dashboard → SQL Editor → New query → paste each file in `supabase/migrations/`
   **in order** (`001` … `005`) → Run. Each one says "Success. No rows returned".
3. **Environment:** copy `.env.example` to `.env.local` and fill in:
   - `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (Project Settings → API)
   - `SUPABASE_SERVICE_ROLE_KEY`: server-only. Used by the seed/test scripts and by two server-side features
     (admin **People** page, donor **sign-up**). Never prefix it with `NEXT_PUBLIC_`.
   - `DEMO_PASSWORD`: any 12+ character password for the demo accounts
   - `SITE_URL` (optional locally): the public address, used in sign-in links the admin sends
4. **Install and seed:**
   ```powershell
   npm install
   npm run seed
   ```
   (`npm run seed -- --reset` wipes and reseeds. Use it only on this hackathon project.
   `npm run seed:finance` adds only the demo commitments, donations and spending.)
5. **Start:** `npm run dev` → http://localhost:3000
6. **Check the access rules (optional):** `npm run test:rls` signs in as each role and runs ~30 checks
   (donors see only their own organisation, Ops only assigned projects, nobody approves their own work…).

**Deploy:** import the repo in Vercel and add the two `NEXT_PUBLIC_…` variables, plus `SUPABASE_SERVICE_ROLE_KEY`
and `SITE_URL` as normal (server-only) variables. In Supabase → Authentication → URL Configuration, add the Vercel URL.
Recommended: turn off "Allow new users to sign up" in Supabase Auth; donor sign-up goes through the app's server.

## Demo accounts (password = your `DEMO_PASSWORD`)

| Email | Sees / does |
|---|---|
| `pship1@demo.nirmaan.test` | Partnerships on all live projects: approvals, donor editions |
| `ops1@demo.nirmaan.test` | Ops Manager on 2 projects: My work, Log update |
| `pship2@demo.nirmaan.test` | Partnerships on two projects **and** Ops on another (per-project roles) |
| `donor@demo.nirmaan.test` | Northwind Bank CSR: read-only, approved figures and editions only |
| `admin@demo.nirmaan.test` | Everything + **Import data**, **People** (add/deactivate accounts), **Project access** |

New donors can also create their own account at `/auth/sign-up`; Partnerships verifies them under **Donor sign-ups**.

## 3-minute demo script

1. **ops1 (on a phone):** My work → "Batch 2 — 120 youth trained" is **At risk** → Log progress → 40, add a note and a photo → Submit.
2. **pship1 (laptop):** the sidebar shows an Approvals badge → the card shows "If approved: 115 of 120 (62.5% → 95.8%)" → Approve.
   Within 30 s the dashboard refreshes on every open device.
3. **pship1:** the project page → Issue donor edition → preview → Issue → Print / save as PDF. Every figure has a numbered source.
4. **donor:** sees only Northwind's projects and the issued edition. No pending figures, no photos.
5. **admin:** Import data → "Try: sample Excel tracker" → the preview flags the row with "45%" and drops the phone-number
   column → Import → the new projects appear on the dashboard. This is the move from Excel.
6. **Published reference:** the dashboard bottom shows real public Nirmaan figures (incl. the Lloyds × Nirmaan
   Tolichowki centre). Click any figure to open its source page ("Follow this figure").

## How it's built (for judges' questions)

- **Security in the database:** row-level security on every table; roles are per project
  (`operations` / `partnerships` / `donor_reader`) plus an admin flag that users can't set themselves.
  Ops can only submit `pending` updates as themselves; only Partnerships on that project can approve.
  A trigger stamps the reviewer and stops reviewers from rewriting submitted figures. An audit log records every change.
- **Honest numbers:** progress = sum of approved updates ÷ target. Qualified claims like "60+ women" stay as text
  and never get a %. Published reference data is kept apart from live totals.
- **Editions are frozen:** stored as a JSON snapshot with no update/delete policy. A correction is a new edition.
- **Privacy (DPDP Act):** counts, not people. No Aadhaar, even masked. The importer refuses personal-data columns and
  ID-like numbers. Photos are re-encoded in the browser (strips GPS/EXIF) and stored privately with 10-minute links.
- **Import:** CSV (Excel → Save as CSV). Columns are matched by name. Each row is validated in the browser and again on the server.
  Re-importing never double-counts.

## Money, notifications and roles (added)

- **Several donors per project:** each with its own commitment and end date; the first is the lead donor.
- **Finance:** donations received and spending by category → budget utilisation (spent ÷ budget), with
  "over budget" and "spending ahead of money received" flags. Portfolio view on the **Finance** page.
- **Notifications (in-app bell):** thank-you to the donor and a collection alert to the team when money is recorded,
  donation requests, reminders for commitments ending within 30 days, update submitted/reviewed, new donor sign-ups.
  Only database functions can create notifications.
- **Validation:** email and mobile numbers are checked in the form and again in the database (Indian mobiles stored as +91…).
- **Role views:** Admin sees everything; Partnerships their projects with all donors and money; Ops their assigned
  projects; donors only their own contributions and editions, never another donor's details.
- **Editions per donor:** on a co-funded project each donor gets its own frozen edition; a re-issue records which one it replaces.

## Later

AI-drafted edition summary (from approved aggregates only) · Playwright journeys + CI · edition diff ·
utilisation-certificate tracking · WhatsApp intake · direct .xlsx upload.
