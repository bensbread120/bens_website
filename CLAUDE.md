# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository layout

The only live application is `portfolio-admin/` — a single Next.js 16 (App Router, React 19, TypeScript, Tailwind v4) app for benhatfield.com, deployed on Vercel with a Neon Postgres database. All commands below run from `portfolio-admin/`.

The root `README.md` is **out of date**: it describes an older Express/MariaDB `backend/` + `frontend/` split (Chakra UI, Axios, Multer) that no longer exists in this repo. Don't follow its setup steps.

The site has a public half, a resume (`/`, content in `src/content/resume.ts`) and blog, and four private areas: ultra-running training under `/training` (dashboard, rule-based planner, races, activities, settings), meal planning under `/meals` (weekly dinners, recipes, shopping list), chores under `/chores` (weekly calendar of household jobs, shared with your partner) and budgeting under `/budget` (weekly pay split across savings buckets).

## Commands

```bash
cd portfolio-admin
npm install            # postinstall runs `prisma generate`
npm run dev            # http://localhost:3000
npm run build
npm run lint           # eslint (flat config, eslint-config-next)
npm test               # vitest, unit tests for src/lib/training, src/lib/meals, src/lib/chores and src/lib/budget
npx vitest run src/lib/training/planner.test.ts -t "tapers"   # single file / test

npx prisma migrate dev --name <name>   # create/apply a migration after editing prisma/schema.prisma
npx prisma migrate deploy              # apply migrations (not run automatically on Vercel)
npx prisma generate                    # regenerate client after schema changes
```

## Environment variables (`portfolio-admin/.env`, gitignored)

- `DATABASE_URL` — Postgres connection string (used by both `prisma.config.ts` and the runtime `PrismaPg` adapter)
- `NEXTAUTH_SECRET` (plus the usual `NEXTAUTH_URL`)
- `BLOB_READ_WRITE_TOKEN` — read implicitly by `@vercel/blob`'s `put()`
- `STRAVA_CLIENT_ID`, `STRAVA_CLIENT_SECRET`, `STRAVA_REFRESH_TOKEN` — the refresh token only seeds the first refresh; rotated tokens are stored in the `StravaAuth` table
- `STRAVA_WEBHOOK_VERIFY_TOKEN` (and optionally `STRAVA_WEBHOOK_SUBSCRIPTION_ID`) — for `/api/strava-webhook`
- `NEXT_PUBLIC_MAPBOX_TOKEN` — client-side, used by `ActivityMap`
- `CRON_SECRET` — required by `/api/strava-sync` and `/api/budget-sync`; Vercel Cron sends it as `Authorization: Bearer <secret>`. Without it the routes always return 401.
- `UP_API_TOKEN` — optional; Up Bank personal access token (read-only). Without it every budget balance is entered by hand and there's no spending report.
- `ANTHROPIC_API_KEY` — optional; enables AI coach notes. Everything else must keep working without it.

Scripts (run with `npx tsx --env-file=.env <script>`):
- `script/create-Admin.ts` — needs `ADMIN_EMAIL` and `ADMIN_PASSWORD` env vars
- `script/create-Member.ts` — needs `MEMBER_EMAIL` and `MEMBER_PASSWORD`; creates a household member (meals and chores only), or resets an existing member's password
- `script/strava-webhook.ts list | create <callback-url> | delete <id>` — manage the Strava webhook subscription

## Architecture

**Data layer.** Prisma 7 with the driver-adapter setup: `prisma/schema.prisma` has no `url` in the datasource; the URL comes from `prisma.config.ts` (for CLI/migrations) and `src/lib/db.ts` constructs `PrismaClient` with `@prisma/adapter-pg`. Always import the singleton `db` from `@/lib/db`. `StravaAuth` and `AthleteProfile` are singletons with `id = 1`. `Activity.stravaId` is `BigInt`, so don't pass raw rows to client components.

**Reads and mutations.** There are no REST endpoints for content. Server components query `db` directly or call server actions in `src/actions/*.ts`. Admin actions are wrapped in `runAction()` (`src/lib/action.ts`: auth check, error to message, revalidation; the action is passed the session, whose `user.id` is the `User` row id) and return `ActionResult`. In the UI, forms use `ActionForm` (`useActionState` + toast) and one-off calls with arguments use `ActionButton`. Pure modules under `src/lib/*/` use relative imports, since vitest doesn't resolve the `@/` alias.

**Auth.** NextAuth v4, Credentials provider only, JWT sessions, bcrypt-hashed passwords against the `User` table. `User.role` is `"admin"` (everything) or `"member"` (household: meals and chores); see `src/lib/roles.ts`. The `jwt` callback re-reads the role from the DB on every check, so a role change applies immediately. No middleware: in every private page (not just the layout, since layouts can be skipped on client navigation) call `requireAdminPage()`, or `requireMemberPage()` for shared sections, and check the role in every mutating server action (`src/lib/session.ts`). `runAction()` requires admin unless passed `"member"`, which only `src/actions/meals.ts` and `src/actions/chores.ts` do. Training, budget, blog and `/admin` are admin-only.

**Training pipeline** (`src/lib/training/`). Pure modules with unit tests: `dates.ts` (athlete-local `YYYY-MM-DD` strings), `load.ts` (Banister TRIMP load, CTL/ATL/TSB), `weekly.ts` (weekly aggregates; "volume" means time on feet: runs + hikes), and `planner.ts` (periodisation backwards from the next A race, taper and recovery rules, down weeks, fatigue guards, day layout). `service.ts` is the DB glue: `loadTrainingContext()` loads activities bucketed by local date, `generatePlan()` persists a `PlanWeek` + `PlannedWorkout`s. Keep the planner pure and deterministic; put DB access in `service.ts`.
- Weeks run Monday to Sunday in the athlete's timezone (`AthleteProfile.timezone`, else inferred from the latest activity). Bucket activities with `startDateLocal`, never `startDate`.
- Plans are created once per week and not changed automatically. They're regenerated when races or settings change, or when you click Regenerate. Planning ahead only uses completed weeks of history, and assumes an unfinished week goes to plan.

**Strava sync.** Three paths, all upserting via `src/lib/stravaSync.ts`: the webhook (`/api/strava-webhook`, does its work in `after()` because Strava wants a reply within 2s; ignores events from other athletes), the daily cron (`/api/strava-sync`, latest 30 activities, then `ensurePlans()`, which also creates next week's plan on Sundays), and the history import on the settings page (summaries only, no streams). Streams are fetched once per activity and only used for maps.

**Meal planning** (`src/lib/meals/`). One recipe = one night (dinner for two, plus lunch the next day). Recipe ingredients and household items are both `GroceryItem`s, unique by `nameKey` (lowercased, whitespace-collapsed), which is how the same ingredient in different recipes combines on the list. Pure modules with tests: `units.ts` (Australian measures: tbsp = 20 ml, cup = 250 ml; amounts sum within a dimension), `shopping.ts` (`buildShoppingList`, aisle order in `CATEGORIES`) and `pick.ts` (weighted random picks favouring recipes not cooked for a while, plus `arrangePicks`, which avoids the same dinner on consecutive nights). `service.ts` is the DB glue.
- Meal weeks run **Sunday to Saturday** (shopping day is Sunday): use `mealWeekStart()` / `weekDates()` / `MEAL_DAY_NAMES` from `week.ts`, not the Monday-based training helpers.
- A week is a draft until confirmed. While it's a draft the list is a computed preview. Confirming snapshots `ShoppingListItem`s, keeping hand-added extras and carrying ticks and `alreadyHave` marks over on re-confirm. Confirmed weeks can't be edited until "Edit plan".
- A confirmed list has two stages (`MealWeek.shoppingAt`): checking the cupboards (null; "Have it" sets `alreadyHave`, which records nothing) then shopping ("Start shopping"; ticks record purchases, and unhad pantry items join their aisle). A re-confirm keeps the stage.
- Ticking an item sets `GroceryItem.lastPurchasedAt` and stores the previous value on the list item, so unticking can undo it.
- `ShoppingList` applies adds, removes and toggles optimistically (`useOptimistic`) and saves each one in the background, so several items can be added without waiting on the page to refresh.
- Recipes are archived (`active = false`), never deleted, so past weeks keep their dinners.

**Chores** (`src/lib/chores/`). Shared with household members. Chore weeks are the meal weeks (Sunday to Saturday, `mealWeekStart()` / `weekDates()`), and the week pages share `WeekNav`. A chore is allocated to one `User` (`assigneeId`) or to both of you (null); names come from `User.name`, else the start of the email, and are set on the All chores page. Pure module with tests: `schedule.ts`. Like budget bills, due dates are computed from the schedule and never stored; only `ChoreCompletion`s are (done or skipped, with who and when).
- A chore is a one-off (`repeatUnit = "once"`, `startDate` is the due date, or null for "whenever", listed under Anytime) or repeats every `repeatEvery` days, weeks or months. `repeatFrom = "schedule"` keeps fixed dates from `startDate` (bins); `"done"` counts each one from the last completion (descale the kettle).
- On a fixed schedule only the latest past date is overdue; once the next one comes round, an undone one is "missed". Dates before the chore was created are never missed. Completions record the due date they close, so doing Tuesday's chore on Thursday ticks off Tuesday. Chores counted from when they're done record the day they were done, and later dates show as "expected".
- Chores are archived, not deleted, once they have history; delete only works for chores never done.

**Budget** (`src/lib/budget/`). One bucket per Up saver/2Up account (or an account at another bank, entered by hand). Money is integer cents everywhere. Weekly amounts and targets are for the whole account; `sharePercent` is your part of a shared one, and your transfer is rounded up to whole dollars. Pure module with tests: `plan.ts` (kinds: `spending` = fixed weekly, `bills` = irregular bills saved for at yearly cost / 52 with a catch-up when behind, `goal` = target by a date or at a set rate, `buffer` = Mojo, topped up while below target; plus `findDips` for buffer withdrawals). `money.ts` parses and formats. `service.ts` is the DB glue and the Up sync. Bill due dates roll forward by their interval during planning, so they're never updated in the DB.
- Balances are `BudgetBalance` rows. The Up sync (daily cron `/api/budget-sync`, or "Sync now") keeps one `"up"` row per bucket per day, updated in place; manual entries can carry a note and the bucket that should have covered a withdrawal.
- **Spending** (`/budget/spending`, `spending.ts`). `UpTransaction` stores a trimmed copy of Up transactions (date, description, amount, category, account, flags; no messages, notes, card or customer details). Syncs replace everything created since a cutoff (delete + `createMany`), which also picks up settled holds, re-categorisations and deletions: the daily cron re-reads the last 14 days, and the settings and spending pages can import up to 24 months. Spending = `isSpending()` / `SPENDING_WHERE` (keep them in step): categorisable, not a transfer between your own accounts, and either money out or categorised. Up marks pay as categorisable but uncategorised, so it must not count as a refund. `UpCategory.bucketId` links a category to a bucket, and `checkEstimates()` compares the last 12 months of linked spending with the bucket's yearly estimate.
- The Up token stays server-side (`src/lib/up.ts`).
- Buckets are archived, not deleted. Archiving unlinks the Up account.

**AI coach** (`src/lib/coach.ts`). Optional commentary on a week's plan using `claude-opus-5-5` through `@anthropic-ai/sdk`. It only sends weekly aggregates, never raw streams, and never changes the plan.

**Charts.** Hand-rolled SVG client components in `src/components/charts/`. Server components pass a `unit` string, not a format function, because functions can't cross the server/client boundary.

**Path alias.** `@/*` resolves to both `./*` and `./src/*`, so `@/lib/db` and `@/src/lib/db` both work; prefer `@/lib/...`, `@/actions/...`, `@/components/...`.

**Images.** Uploaded to Vercel Blob with public access; URLs are stored on the record. `next.config.ts` whitelists `*.blob.vercel-storage.com` for `next/image` and raises the server action body limit to 10mb for uploads.
