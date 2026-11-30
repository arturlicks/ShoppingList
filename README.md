# Shared Lists

A free replacement for Microsoft To Do's shared lists. You create lists, invite people with a link, and everyone edits the same list. When someone checks off an item, it's checked on every member's phone within about a second.

It's a **Progressive Web App (PWA)**: one app for iPhone and Android, installed from the browser. No app stores, and it costs nothing.

| Piece | What it does | Cost |
|---|---|---|
| React + Vite + TypeScript | The app | free |
| [Supabase](https://supabase.com) free tier | Accounts, database, live sync, access rules | free |
| GitHub Pages | Hosting at `https://<you>.github.io/ShoppingList/` | free |
| GitHub Actions | Tests, deploy, keep-awake ping | free |

## Features

- Lists with live item sync between members:
  - add
  - check / uncheck
  - rename (tap the item)
  - delete (tap the item, then the bin)
- "Completed" section, which shows who checked each item and has *Clear* to remove them all.
- Invite by link or 8-character code (*Share & settings* → *Share invite link*). Links last 30 days.
- Members list: anyone can leave a list. The owner can remove people, rename the list or delete it.
- Installable on the home screen, starts instantly (the app shell is cached), and updates itself.
- Light and dark mode.
- Every list is private to its members. This is enforced in the database with Row-Level Security, not only in the app.

## One-time setup

### 1. Create the Supabase project (free)

1. Sign up at [supabase.com](https://supabase.com) and create a new project. Any region works; pick the one closest to you.
2. Open **SQL Editor** → **New query**. Paste the whole of [`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql) and click **Run**.
3. Open **Authentication** → **URL Configuration**:
   - **Site URL**: `https://<your-github-user>.github.io/ShoppingList/`
   - **Redirect URLs**: add `https://<your-github-user>.github.io/ShoppingList/**` and `http://localhost:5173/ShoppingList/**`
4. *(Optional)* Open **Authentication** → **Sign In / Providers** → **Email** and turn off **Confirm email**.
   - Supabase's built-in email sender only allows a few emails per hour, so turning this off makes sign-up instant for family members.
   - People still can't see anything until someone invites them.
5. Open **Project Settings** → **API Keys** and copy the **Project URL** and the **anon / publishable** key.
   - These two are safe to make public.
   - **Never** use the `service_role` / secret key in this app.

### 2. Run it locally

```bash
cp .env.example .env
```

Put your Project URL and anon key into `.env`, then:

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5173/ShoppingList/.

### 3. Publish it on GitHub Pages

Add the two values as repository secrets. The deploy and keep-awake workflows use them:

```bash
gh secret set VITE_SUPABASE_URL
```

```bash
gh secret set VITE_SUPABASE_ANON_KEY
```

Then re-run the deploy:

```bash
gh workflow run deploy.yml
```

The app is then live at `https://<your-github-user>.github.io/ShoppingList/`. Every push to `main` redeploys it.

## Installing on phones

- **iPhone / iPad**:
  1. Open the link in **Safari**.
  2. Tap **Share** (the square with an arrow).
  3. Tap **Add to Home Screen**.
  4. Open the app from the new icon.
- **Android**: open the link in **Chrome** and tap **Install app** (shown as a banner, or in the ⋮ menu).

To invite someone, open a list → the people icon (top right) → **Share invite link**, and send it on WhatsApp/SMS. They open the link, create an account, and tap **Join list**.

## Free-tier notes

- **Supabase pauses a free project after 7 days with no activity.** The `Keep Supabase awake` workflow pings it every 3 days.
  - If the project ever does pause, open the Supabase dashboard and click **Restore**. Your data is kept.
- **GitHub turns off scheduled workflows in public repos after 60 days without commits.** GitHub emails you first. To keep the ping running, click **Enable workflow** in the repo's *Actions* tab, or push any commit.
- The free limits are far above what a family needs: 500 MB of database, 50,000 monthly users and 200 simultaneous live connections.

## Development

```bash
npm run dev         # dev server with hot reload
```

```bash
npm test            # unit tests + database/RLS tests (in-process Postgres via PGlite)
```

```bash
npm run lint        # oxlint
```

```bash
npm run typecheck   # tsc
```

```bash
npm run build       # production build into dist/
```

```bash
npm run icons       # regenerate PNG icons from public/icons/icon.svg
```

### Testing live sync without a second phone

`scripts/sim-user.ts` acts as a second user from the terminal.

1. Create a second account:

   ```bash
   node scripts/sim-user.ts bob@example.com secret123 signup Bob
   ```

2. In the app, open a list → **Share invite link**, and note the code.
3. Join the list as Bob:

   ```bash
   node scripts/sim-user.ts bob@example.com secret123 join ABCD2345
   ```

4. Find the list's id:

   ```bash
   node scripts/sim-user.ts bob@example.com secret123 lists
   ```

5. Add an item as Bob, and watch it appear in the browser:

   ```bash
   node scripts/sim-user.ts bob@example.com secret123 add <listId> Milk
   ```

6. Check it off as Bob, and watch the browser update:

   ```bash
   node scripts/sim-user.ts bob@example.com secret123 check <listId> Milk
   ```

7. Print changes you make in the browser as they happen:

   ```bash
   node scripts/sim-user.ts bob@example.com secret123 watch <listId>
   ```

### How live sync works

- Each open list subscribes to Supabase Realtime (`postgres_changes` on `items`, filtered by list). Changes are merged in [`src/lib/mergeItemEvent.ts`](src/lib/mergeItemEvent.ts).
- Your own edits show at once (optimistic). They roll back if the server rejects them.
- iOS suspends home-screen apps in the background and drops the live connection. So the app refetches when it comes back to the foreground or the network returns ([`src/hooks/useAppFocus.ts`](src/hooks/useAppFocus.ts)).
- Realtime respects Row-Level Security: each person only receives changes for lists they're a member of.

### Project layout

```
supabase/migrations/   database schema, access rules (RLS), invite functions
supabase/tests/        RLS tests run against real Postgres (PGlite)
src/hooks/             data + live sync (useLists, useList, useListItems, useAuth)
src/pages/             screens (Lists, ListDetail, ListSettings, Join, AuthPage)
src/components/        UI pieces
.github/workflows/     ci, deploy (GitHub Pages), keepalive
scripts/sim-user.ts    terminal "second user" for testing
```

### Ideas for later

- Offline edits queued and synced when back online.
- Drag to reorder (the `position` column is already there).
- Notifications when someone adds to a shared list (Web Push works for installed PWAs on iOS 16.4+).
- Importing existing Microsoft To Do lists.
