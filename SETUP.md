# Pleese Platform: setup guide (Supabase + GitHub + Vercel + your subdomain)

This takes about 30–45 minutes the first time. In the examples below, replace:

- `app.yourdomain.com` with the subdomain you want (for example `app.pleese.com`)
- `you@example.com` with the email address you'll log in with
- `YOUR-PROJECT-REF` with your Supabase project's ID (the random letters in its URL)

What runs where:

| Part | Where it lives |
|---|---|
| Website (React app) | **Vercel**, on your subdomain |
| Database, logins, file storage | **Supabase** |
| AI spec reading + pack-copy writer (2 edge functions) | **Supabase** (calls OpenAI) |
| Source code | **GitHub** |

---

## Step 1: Set up the database in Supabase

1. In your Supabase project, open **SQL Editor → New query**.
2. Open `supabase/setup_all_in_one.sql` from this folder, copy **all** of it, paste it in, and click **Run**. Run it only once, on an empty project.
   You should see "Success. No rows returned". This creates every table, the security rules, the `spec-documents` storage bucket and the "Pleese" business record.

> Using the Supabase CLI instead? Run `npx supabase link --project-ref YOUR-PROJECT-REF` then `npx supabase db push`. Use **one** method, not both.

3. Go to **Project Settings → API** and copy two values for later:
   - **Project URL** (`https://YOUR-PROJECT-REF.supabase.co`)
   - **anon / publishable key** (the public one; **never** use the `service_role` / secret key in the website)

## Step 2: Set up login settings

**Authentication → URL Configuration**:
- **Site URL**: `https://app.yourdomain.com`
- **Redirect URLs**: add both
  - `https://app.yourdomain.com/auth/callback`
  - `https://*.vercel.app/auth/callback` (so Vercel preview links also work)

**Authentication → Sign In / Providers → Email**: leave "Confirm email" **on**.

## Step 3: Deploy the two AI edge functions

You need [Node.js](https://nodejs.org) installed. You'll also need an OpenAI API key (platform.openai.com → API keys). In a terminal, in this folder, run:

```bash
npx supabase login
npx supabase link --project-ref YOUR-PROJECT-REF
npx supabase secrets set OPENAI_API_KEY=sk-...your-key...
npx supabase functions deploy extract-spec-data --use-api
npx supabase functions deploy generate-pack-copy --use-api
```

`--use-api` means you don't need Docker. Both functions require a logged-in workspace member (`verify_jwt = true` in `supabase/config.toml`).

## Step 4: Put the code on GitHub

Create an **empty private** repository on GitHub (no README), then in this folder run:

```bash
git init
git add .
git commit -m "Pleese platform"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/pleese-platform.git
git push -u origin main
```

`.env` is in `.gitignore`, so no keys go to GitHub. Keep it that way.

## Step 5: Deploy on Vercel

1. vercel.com → **Add New → Project** → import `pleese-platform` from GitHub.
2. Framework preset: **Vite** (detected automatically). Build command `npm run build`, output folder `dist`.
3. **Environment Variables**: add the two values from Step 1:
   - `VITE_SUPABASE_URL` = your Project URL
   - `VITE_SUPABASE_ANON_KEY` = your anon / publishable key
4. Click **Deploy**. You'll get a `something.vercel.app` link. Open it to check that the login page loads.

`vercel.json` already handles the `/auth/callback` page and adds basic security headers.
If you change an environment variable later, redeploy (Deployments → ⋯ → Redeploy), because Vite builds the values into the site.

## Step 6: Connect your subdomain

1. In Vercel: your project → **Settings → Domains → Add** → type `app.yourdomain.com`.
2. Vercel shows a DNS record to create, normally a **CNAME** for `app`. Copy the exact value Vercel shows you.
3. At the company where your domain's DNS is managed (GoDaddy, 123-reg, Cloudflare, etc.), add that CNAME record:
   - Type: `CNAME` · Name/Host: `app` · Value: *(what Vercel showed)*
   - If you use Cloudflare, set the record to **DNS only** (grey cloud) at first.
4. Wait for Vercel to show **Valid Configuration** (usually minutes, sometimes up to a few hours). HTTPS is set up automatically.

## Step 7: Create your owner account

1. Open `https://app.yourdomain.com`, click **Create account**, and use your email. Confirm it from the email Supabase sends.
2. You'll see "Workspace ownership not yet set". That's expected. In Supabase **SQL Editor**, run:

```sql
select assign_workspace_owner('you@example.com', '00000000-0000-0000-0000-000000000001');
```

3. Refresh the website. You're now the owner and can use everything.

### Adding staff later

Each person first signs up on the website. Then you run this in the SQL Editor:

```sql
-- role: 'member' = can edit everything; 'viewer' = read-only
insert into workspace_members (business_id, user_id, role)
select '00000000-0000-0000-0000-000000000001', id, 'member'
from auth.users where lower(email) = lower('staff@example.com')
on conflict (business_id, user_id) do update set role = excluded.role;
```

To remove someone:

```sql
delete from workspace_members
where role <> 'owner'
  and user_id = (select id from auth.users where lower(email) = lower('staff@example.com'));
```

(The app also has `add_workspace_member` / `remove_workspace_member` functions that an owner can call from inside the app, if you add a members screen later.)

## Step 8: Check it works

- [ ] Log in, then add a supplier, an ingredient and a recipe
- [ ] Add a subrecipe to a recipe. Its allergens and nutrition should show on the product's **Product Development** page
- [ ] Upload a spec PDF and run extraction (tests the edge function + OpenAI key)
- [ ] Log out, use **Forgot password**, and follow the email link. It should come back to `app.yourdomain.com/auth/callback`
- [ ] In a private browser window, open the site without logging in. You should see only the login page

From now on, every `git push` to `main` redeploys the site automatically.

---

## Your existing data

This is a **new, empty** database (only the business record, default settings and categories). To bring products across, use the app's **Data Migration** / **Recipe Import** pages with your spreadsheets. To copy data out of the old Bolt-hosted database instead, export each table as CSV from the old project and import it here in table order (suppliers → ingredients → packaging → recipes → recipe lines).

## What changed from the Bolt version

- **Security:** users can no longer add themselves to the workspace or make themselves owner. The product allergen, nutrition, declaration and packaging tables are no longer public. History and audit records can't be edited. "Viewer" accounts are read-only. Approved exports must pass the server's five-approval check. (`supabase/migrations/20261210090000_security_hardening.sql`)
- **Subrecipes:** ingredients inside subrecipes now count towards the product's allergens, nutrition, ingredient declaration and cost, scaled by how much is used. Loops (A uses B uses A) are blocked. (`src/lib/subrecipes.ts`)
- **Fixed queries:** Product Development, Dashboard and Pack Assistant were filtering spec tables by a column that doesn't exist, so spec data could fail to load.
- **Costs** on the product picker and Product Development page now include packaging, matching the Products page.
- **Login:** works for users in more than one workspace, and the password-reset link follows whatever domain the site is on.
- QA test data was moved out of the migrations into `scripts/qa-seed/`. It's for testing only; don't run it on your live project.
