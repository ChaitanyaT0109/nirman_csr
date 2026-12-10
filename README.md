# Nirmaan CSR Tracker

One place where Nirmaan's Partnerships team and Operations Managers track every donor project:
from field updates and approval to live line-item status and a frozen, donor-ready edition. It also tracks the money
(commitments from several donors per project, donations received, spending, budget utilisation), sends in-app
notifications (thank-yous, collection alerts, commitment reminders), and lets new donors sign up for verification.
Existing Excel trackers move in with a single CSV upload.

**Stack:** Next.js 16 (App Router) · Supabase (Postgres, Auth, row-level security, private Storage) ·
shadcn/ui + Tailwind v4 · deploy on Vercel.

## Run it (about 10 minutes)

1. **Create a Supabase project** (a fresh one, just for the hackathon) at supabase.com.
2. **Create the database:** Dashboard > SQL Editor > New query, paste each file in `supabase/migrations/`
   **in order** (`001` … `011`) and click Run. Each one says "Success. No rows returned".
3. **Environment:** copy `.env.example` to `.env.local` and fill in:
   - `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (Project Settings > API)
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
5. **Start:** `npm run dev`, then open http://localhost:3000
6. **Check the access rules (optional):** `npm run test:rls` signs in as each role and runs ~30 checks
   (donors see only their own organisation, Ops only assigned projects, nobody approves their own work…).

**Deploy:** import the repo in Vercel and add the two `NEXT_PUBLIC_…` variables, plus `SUPABASE_SERVICE_ROLE_KEY`
and `SITE_URL` as normal (server-only) variables. In Supabase > Authentication > URL Configuration, add the Vercel URL.
Recommended: turn off "Allow new users to sign up" in Supabase Auth; donor sign-up goes through the app's server.

## Run with Docker

For hosting on any server or cloud (Nirmaan's own machine, Cloud Run, Render, AWS…), or to try it with one command.
Needs Docker Desktop and a filled-in `.env.local` (step 3 above).

```powershell
docker compose --env-file .env.local up --build
```

Then open http://localhost:3002. The image is a self-contained Next.js server (`output: "standalone"`, about 80 MB of
app on Node 22 Alpine) that runs as a non-root user and has a health check.

- **Secrets stay out of the image.** Only the two public `NEXT_PUBLIC_…` values are build arguments (Next.js puts them
  in the browser code anyway). `SUPABASE_SERVICE_ROLE_KEY`, `DEMO_PASSWORD` and the `AI_…` key are read from
  `.env.local` when the container starts. `.dockerignore` keeps `.env*` and `data/private/` out of the build.
- Without compose:
  ```powershell
  docker build -t nirmaan-csr --build-arg NEXT_PUBLIC_SUPABASE_URL=<url> --build-arg NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable key> .
  docker run --env-file .env.local -p 3002:3000 nirmaan-csr
  ```
- On a real address, set `SITE_URL` and add it under Supabase > Authentication > URL Configuration.

## Demo accounts (password = your `DEMO_PASSWORD`)

| Email | Sees / does |
|---|---|
| `pship1@demo.nirmaan.test` | Priya, Partnerships on all live projects: approvals, decisions, editions, donor emails |
| `pship2@demo.nirmaan.test` | Rahul, Partnerships on Environment and Rural projects, Ops on one other (per-project roles) |
| `ops1@demo.nirmaan.test` | Kiran, Ops on Education projects: My work, Log update, check line items |
| `ops2@demo.nirmaan.test` | Meena, Ops on Livelihoods and Community projects (incl. PwD Skilling, Digital Classrooms) |
| `ops3@demo.nirmaan.test` | Arjun, Ops on Health, Environment, Rural and Disaster projects (incl. Village Adoption) |
| `donor@demo.nirmaan.test` | Northwind Bank CSR: read-only, agreed line items, approved figures and editions only |
| `admin@demo.nirmaan.test` | Everything + **Import data**, **People** (add/deactivate accounts), **Project access** |

New donors can also create their own account at `/auth/sign-up`; Partnerships verifies them under **Donor sign-ups**.

## 5-minute demo script (the real process: line items, Ops check, monthly status, report, donor email)

The seed leaves one example of each workflow step waiting, so the story works without setup.

1. **pship1 (Priya), Dashboard:** click **Delayed** and the list filters; click **Education** and the chips show both filters.
   Search "Ranga Reddy". With an AI key, **Ask** "delayed education projects in Hyderabad" sets the same filters.
   The right panel, **Waiting for you**, lists what needs Priya today.
2. **ops2 (Meena), PwD Skilling Programme, Line items tab:** three drafts were sent for a feasibility check.
   Click **Check line items**, confirm two; on the third, **Suggest change** (new date + reason).
3. **pship1, Village Adoption, Line items tab, Suggested changes:** Ops asked to move a date because of the monsoon.
   Click **Decide**, then Accept (or Decline with a note). Only agreed line items are tracked and shown to the donor.
4. **ops2, Log update** on a phone: pick the line item, tap **At risk**, one-line note, optional photo, then Submit.
   With an AI key, **Quick update** fills this in from one sentence. **pship1, Approvals**: Approve.
5. **pship1, Digital Classrooms, Money tab:** a budget change from ₹55,00,000 to ₹62,10,000 is waiting for the donor.
   **Email donor** opens a drafted email in your own mailbox, then **Record donor decision** (Approved, date, email subject).
   The budget updates; the Log and History tabs show every step.
6. **pship1, Reports, Status tab:** April to March ticks per project, like Nirmaan's Reports Status sheet. **New edition**, preview
   (AI: **Draft with AI** writes the donor message from approved figures; unknown numbers are flagged), Issue, then
   **Email donor**. When the donor replies, **Log reply** saves it to the project's Log.
7. **donor (Northwind):** read-only: status, agreed line items, money, editions, and **Funding** (projects open to co-funders,
   no other donor's details).
8. **Audit:** any project, **History** tab: who changed what, from what to what, and when. **Download audit trail** (Excel: History + Log).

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
- **Import:** CSV (in Excel, Save as CSV). Columns are matched by name. Each row is validated in the browser and again on the server.
  Re-importing never double-counts.

## Money, notifications and roles (added)

- **Several donors per project:** each with its own commitment and end date; the first is the lead donor.
- **Finance:** donations received and spending by category, giving budget utilisation (spent ÷ budget), with
  "over budget" and "spending ahead of money received" flags. Portfolio view on the **Finance** page.
- **Notifications (in-app bell):** thank-you to the donor and a collection alert to the team when money is recorded,
  donation requests, reminders for commitments ending within 30 days, update submitted/reviewed, new donor sign-ups.
  Only database functions can create notifications.
- **Validation:** email and mobile numbers are checked in the form and again in the database (Indian mobiles stored as +91…).
- **Role views:** Admin sees everything; Partnerships their projects with all donors and money; Ops their assigned
  projects; donors only their own contributions and editions, never another donor's details.
- **Editions per donor:** on a co-funded project each donor gets its own frozen edition; a re-issue records which one it replaces.

## AI helpers (optional, free provider)

Three buttons appear once `AI_BASE_URL`, `AI_API_KEY` and `AI_MODEL` are set in `.env.local` (and in Vercel >
Settings > Environment Variables). Any OpenAI-compatible API works; Groq's free tier is the suggested one
(key from console.groq.com > API Keys, model id from its Models page). Without a key the buttons stay hidden.

- **Draft with AI** (new edition): writes the message to the donor from approved figures on agreed line items only.
  Any number in the draft that isn't in those figures is flagged for a person to check before issuing.
- **Quick update** (Ops, Log update): one line such as "UPS installed in 2 of 3 labs" fills in the line item, status
  and note. Nothing is submitted until Ops press Submit, and it still goes to Partnerships for approval.
- **Ask** (dashboard, projects): a plain-English question becomes the normal filters (status, vertical, search words).
  It never queries the database itself.

Guard rails: only project facts are sent (no names, emails or phone numbers; text with ID or phone numbers is
refused), replies must match a strict format, input is capped at 500 characters, and each person gets
`AI_DAILY_LIMIT` requests a day (default 60).

## Later

Playwright journeys + CI · edition diff ·
utilisation-certificate tracking · WhatsApp intake · direct .xlsx upload.
