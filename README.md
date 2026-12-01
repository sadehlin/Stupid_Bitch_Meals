# Stupid Spouses

Private household hub, staged in the existing Stupid Bitch Meals source. **What Should We Eat?** retains Tonight, Healthy Swaps, recipes, favorites/ratings, Use First, and meal-plan groceries with the existing meal service and storage. **Shopping List** adds manual items alongside the existing meal groceries. **Shared Calendar** is for household events entered by hand; month/day navigation, notes, optional Eastern times, editing, deletion, and an optional .ics file download are supported. **Honey-Do List** is for larger household projects, with an owner, optional target date, editable next step, and a completed history. Existing task records and local storage are unchanged; older entries show up as projects without requiring a migration. A downloaded file is not a live calendar subscription.

## Run and test

```shell
npm ci
npm run build
npm run test:sql
# With Python Playwright installed and CHROMIUM set if necessary:
python tests/healthy-swaps.py
python tests/household-ui.py
python tests/make-spouses-preview.py /tmp/stupid-spouses-preview.html
```

The default build keeps new household entries in this browser only and labels that mode. The self-contained preview uses sample meals only, a separate device storage key, and no network/database/calendar access. Existing meal-plan data is never imported into new household sync or moved by this release.

## Private sharing: operator setup, not enabled by default

1. Obtain approval for activation and verify the current Vercel project's existing audience. Keep existing deployment protection unchanged. Use a deliberately selected **separate** Supabase project for the new private household records. Do not reuse the legacy app's unauthenticated routes for this data.
2. Apply `supabase/migrations/202611300001_private_household.sql` only to the agreed isolated backend, starting with test users and synthetic records. Explicit grants and RLS restrict records to authenticated members. Anonymous access and client-side membership writes are unavailable. One account belongs to at most one household in this version.
3. Disable open sign-ups in the isolated project's Auth settings. With the people’s permission, provision each confirmed spouse's own email/password account via the approved admin path. An operator creates a single row in `public.ss_households` and inserts two `public.ss_household_members` rows referencing the verified IDs from `auth.users`. Do not share one password, put credentials in the source, import calendar data, or sign people up without approval.
4. In the verified Vercel target, set `HOUSEHOLD_SYNC_URL` to the isolated HTTPS Supabase origin and `HOUSEHOLD_SYNC_PUBLISHABLE_KEY` to its **publishable** key, then build. The key is intentionally client-side; it cannot write memberships. Secret and service-role keys must never be passed into this build. Only paired users see the shared items. Data refreshes when the user returns to the app, every 15 seconds while visible, or via the Refresh button. Local items are not uploaded or merged when switching to shared mode.
5. Verify sign-in/read/write from two separately authenticated clients in the same household, denial for an anonymous client and an unpaired/unrelated account, stale edits, sign-out, and the existing recipe/grocery views. Removing membership immediately stops database access. The production backend configuration, accounts and migrations are still unprovisioned in this staged release.

Tests cover SQL policies in local PostgreSQL (PGlite) and a real browser using Supabase JS with a synthetic transport. They do not verify production Vercel auth, hosted Supabase configuration, or native iPhone behavior. No deployment or third-party calendar integration is required for local QA.
