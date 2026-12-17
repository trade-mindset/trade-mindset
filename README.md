# TRADE MINDSET (multi-user, Supabase + Vercel)

Private trading-psychology platform. Each trader has a separate account. All data lives in Supabase PostgreSQL and is protected by Row Level Security (RLS). Admins manage accounts and lessons but cannot read anyone's journal, diary, trades or meditation records.

## 1. Create the Supabase project
1. Go to supabase.com, create a project, save the database password.
2. Open **SQL Editor**, paste all of `supabase/schema.sql`, run it. It creates the tables, indexes, RLS policies, admin functions and starter lessons.

## 2. Configure Authentication (Supabase dashboard)
- **Authentication > Providers > Email:** enable "Confirm email" (this enforces email verification).
- **Authentication > Policies:** set minimum password length to 8 or more, enable leaked-password protection if available.
- **Authentication > URL Configuration:**
  - Site URL: your production URL (for example `https://app.yourdomain.com`).
  - Redirect URLs: add `http://localhost:5173`, your `https://*.vercel.app` URL and your custom domain. Verification and password-reset links only work for listed URLs.
- **SMTP:** Supabase's built-in email is rate-limited and for testing only. Add a custom SMTP provider (Resend, Postmark, SES) before launch.

## 3. Create your admin account
1. Run the app, register with your email, verify it.
2. In SQL Editor run: `update public.profiles set role = 'admin' where email = 'you@example.com';`
3. Log out and in again. An **Admin** item appears. There is no way to become admin from the app.

## 4. Run locally
```
npm install
cp .env.example .env     # fill in URL and anon key from Project Settings > API
npm run dev
```

## 5. Deploy on Vercel
1. Push this folder to a GitHub repository.
2. Vercel > Add New Project > import the repo. Framework preset: **Vite**. Build: `npm run build`, output: `dist`.
3. Add Environment Variables (Production and Preview): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
4. Deploy. `vercel.json` adds security headers (CSP, HSTS, no framing).
5. Custom domain: Vercel > Settings > Domains > add domain and set the DNS records Vercel shows. Then add the domain to Supabase **Site URL / Redirect URLs** (step 2). If your Supabase URL is not `*.supabase.co` (custom Supabase domain), update `connect-src` in `vercel.json`.

## Security model
- The `anon` key in the browser is public by design. **Never** put the `service_role` key in this project or in Vercel `VITE_` variables.
- Private tables (`journal_entries`, `trades`, `diary_entries`, `meditation_sessions`, `program_progress`) have one policy: `user_id = auth.uid()` and the account is active. The browser never sends `user_id`; the database fills it from the session.
- Admins have no policy on private tables. `admin_stats()` returns counts only. `admin_set_active()` also bans/unbans the auth user.
- Users cannot edit their own role or status: `profiles` has no client write access; changes go through checked functions.
- Deactivated users keep no data access immediately (RLS) and cannot sign in again (auth ban).
- Account deletion (`delete_my_account`) removes the auth user and cascades to all their rows. Backup export is in Settings.
- Sessions use Supabase JWTs with automatic refresh. Only the session token is stored in the browser, never user records.

## Verify RLS before launch (two test users A and B)
1. As A, save a journal entry. Log in as B: the entry must not appear anywhere.
2. In the browser console as B, run `await sb.from('journal_entries').select('*')`-style queries or call the REST API with B's token: result must contain only B's rows.
3. As B try `insert` with A's `user_id`: must fail. As a trader call `rpc('admin_stats')`: must return "forbidden".
4. As admin, confirm the Admin page shows counts and names only.
5. Deactivate a test user: their app shows "Account deactivated" and queries return no rows.

## Backups and scale
- Enable Supabase daily backups (Pro plan) or PITR for production. In-app JSON export is the user's own copy.
- Indexes on `(user_id, date)` keep queries fast per user. For growth: add pagination, move screenshots to a private Supabase Storage bucket with a policy on `auth.uid()` folder names, add Edge Functions for heavy reports.

## Not yet ported from the single-file preview
Trade screenshots, P&L calendar, mistake-analysis charts, playbook/checklist, meditation timer, 3D dashboard and Urdu guides. The data model supports them; each is a new table or view plus a screen in `src/main.js`.
