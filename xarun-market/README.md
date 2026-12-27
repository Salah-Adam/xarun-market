# Xarun Market

Independent storefront and order administration powered by **Supabase** (PostgreSQL + Row Level Security, Supabase Auth, and Supabase Storage) and hosted as a static site on Netlify.

## Supabase Project

- **Project ref:** `ilzqdajguzxjbfdzohkm` (`eu-central-1`)
- **Project URL:** `https://ilzqdajguzxjbfdzohkm.supabase.co`
- **Tables:**
  - `public.products` — 15 seeded products (public read for active items, admin write).
  - `public.admin_users` — admin allowlist mapped to `auth.users(id)` (read-only own row).
  - `public.orders` — customer orders protected by RLS (`auth.uid() = user_id` or admin read; admin `status` update only; created via server-validated `public.place_order()` RPC; public non-PII status lookup via `public.track_order()` RPC).
- **Storage bucket:** `product-images` (public read, admin-only upload/update/delete, PNG/JPEG/WebP up to 5 MB).

## Run locally

```powershell
cd "c:\Users\hp\Desktop\xarun market\xarun-market\xarun-market"
npm install
npm run build
npm run dev
```
Open `http://127.0.0.1:3000`. The storefront connects directly to Supabase using the **publishable key** (`sb_publishable_...`), which is safe for browser clients and enforced by Row Level Security.

## Set up your first Admin user

1. Sign up at `http://127.0.0.1:3000/account` (or in Supabase Dashboard → Authentication → Users).
2. Confirm your email.
3. Add your user to `public.admin_users` in the Supabase SQL Editor:
   ```sql
   insert into public.admin_users (user_id, email)
   select id, email from auth.users where email = 'YOUR_ADMIN_EMAIL';
   ```
4. Sign in at `/account` — you will be redirected straight to `/admin`.

## Upload product images to Supabase Storage

Until images are uploaded, the storefront falls back cleanly to the bundled `site/products/*` images. You can upload images either:
- Directly in `/admin` under **Products & images**, OR
- All 15 at once from your terminal using your **secret key** (never commit `.env`!):
  ```powershell
  copy .env.example .env
  # Edit .env and set SUPABASE_SECRET_KEY=sb_secret_...
  npm run upload:images
  ```

## Supabase Auth URL configuration (important for live email links)

In Supabase Dashboard → **Authentication → URL Configuration**:
- Set **Site URL** to `https://xarun-market.netlify.app`
- Add **Redirect URLs**:
  - `https://xarun-market.netlify.app/account`
  - `http://127.0.0.1:3000/account`
  - `http://localhost:3000/account`

## Deploy to Netlify

`netlify.toml` publishes the static `site/` directory directly on Netlify's CDN (with `/account` and `/admin` rewrites). Optionally set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in Netlify environment variables. Push to GitHub to deploy.
