[![CI](https://github.com/pedropires64/money-saver/actions/workflows/ci.yml/badge.svg)](https://github.com/pedropires64/money-saver/actions/workflows/ci.yml)

# Money Saver

A personal finance web app (installable PWA, mobile-first) for tracking spending, available balance and net worth across several accounts and currencies (EUR and CHF).

- **Available balance**: the money you can actually spend across bank, cash and savings accounts, with its history over time and the bank's pending card payments already deducted.
- **Expenses and income**: categories, monthly budgets, recurring payments, a calendar view and a month-end forecast.
- **Net worth**: accounts, assets, debts and investment positions (ETFs, crypto, Swiss pillar 3a), with daily exchange rates and optional market prices.
- **Bank sync (Open Banking)**: read-only connection to your own bank accounts through [Enable Banking](https://enablebanking.com/), synced automatically three times a day.
- **Review inbox**: each new bank transaction is matched against what is already in the app (transfers between your own accounts, card top-ups, currency exchanges, recurring payments, entries you already logged) and is shown as a suggestion to accept, edit or ignore. Decisions can be undone or corrected later.

The UI is in Portuguese (pt-PT).

## Screenshots

All screenshots use the built-in demo mode, with fictional data only.

| Available balance | Net worth | Review inbox |
|---|---|---|
| ![Available balance](docs/screenshots/disponivel.png) | ![Net worth](docs/screenshots/patrimonio.png) | ![Review inbox](docs/screenshots/revisao.png) |

## Stack

- **Next.js 16** (App Router, route handlers, `proxy.ts`) and **React 19**, in TypeScript
- **Supabase**: Postgres with Row Level Security, and passwordless email-code auth
- **Enable Banking** API for Open Banking (PSD2), called only from the server
- **Vercel** for hosting, plus **Vercel Cron** for the scheduled bank sync (`vercel.json`)
- Chart.js, lucide-react, Geist fonts
- **Vitest** for unit tests, ESLint, and GitHub Actions CI

## Running locally (demo mode)

No accounts, keys or environment variables are needed:

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. Without Supabase settings, the app always runs in **demo mode**: a fixed, deterministic data set (`src/lib/demo-data.ts`) kept in memory. Nothing is sent to a database, and the bank section shows that it is not configured.

Requires Node.js 20.9 or later.

## Environment variables

To use real data, copy `.env.local.example` to `.env.local` and fill it in. Every variable is optional, and each feature turns itself off cleanly when its variables are missing. `.env.local.example` explains each variable in detail.

| Variable | Side | Used for |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | browser | Supabase project URL. Without it, the app is always in demo mode |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | browser | Supabase publishable key. It can only do what RLS allows |
| `SUPABASE_SECRET_KEY` | server | Writes shared exchange rates and market prices, and the bank data |
| `NEXT_PUBLIC_DEMO` | browser | `1` demo on (toggle in Settings), `0` always off (production). If unset, demo is on only in `npm run dev` |
| `EODHD_API_KEY` | server | Market prices from EODHD. Without it, positions stay manual |
| `MARKET_DATA_CACHE_MINUTES` | server | Price cache per symbol (default 360) |
| `ENABLE_BANKING_APP_ID` | server | Enable Banking application ID |
| `ENABLE_BANKING_PRIVATE_KEY` | server | The application's RSA private key (PEM), used to sign API requests |
| `BANK_ENCRYPTION_KEY` | server | 32-byte base64 key that encrypts bank session IDs |
| `BANK_REDIRECT_URL` | server | HTTPS callback registered with Enable Banking (`/api/bank/callback`) |
| `BANK_SYNC_USER_IDS` | server | Supabase user IDs allowed to use bank sync (beta), comma-separated |
| `CRON_SECRET` | server | Shared secret that protects the scheduled sync endpoint |

Setting up the bank connection step by step: [`docs/open-banking-setup.md`](docs/open-banking-setup.md) (in Portuguese).

## Database migrations

The schema lives in `supabase/migrations/`, one file per change, in date order. Apply them in order on a new project, either with the Supabase CLI (`supabase db push`) or by running each file in the Supabase SQL editor.

## Tests

```bash
npm test        # vitest run
npm run lint    # eslint
```

The unit tests cover the pure business rules in `src/lib/`. These are the review-inbox matching, corrections to past decisions, bank description rules, balance and net worth history, and money formatting. CI runs lint and the tests on every push (`.github/workflows/ci.yml`).

## Architecture

```
src/
  app/            pages and API route handlers (app/api/*)
    api/bank/     Open Banking: connect, callback, sync, cron, status
  components/     React UI (pages, screens, sheets, ui primitives)
  lib/            business rules (pure, tested) and data access (db.ts)
    bank/         server-only Enable Banking client, sync and encryption
    supabase/     browser, server and admin Supabase clients
supabase/migrations/   SQL schema, RLS policies and RPC functions
```

- **Business rules are pure functions.** Balances (`balance.ts`), the review inbox (`review.ts`), corrections (`corrections.ts`) and bank rules (`bankRules.ts`) take plain data and return results. They never read or write anything, which keeps them easy to test.
- **Bank facts and user decisions are kept apart.** A sync only ever writes raw bank data (`bank_transactions`). What the user accepted, edited or ignored is stored separately, so a re-sync never overwrites a decision.
- **Route handlers are thin.** Every bank route goes through one guard (`lib/bank/guard.ts`) that checks the session, beta access and server configuration, and then delegates to `lib/bank/*`.

## Security

- **Row Level Security on every table.** User tables only expose the signed-in user's own rows. Bank secrets and raw bank responses cannot be reached from the browser at all.
- **Encrypted bank secrets.** Session IDs are encrypted with AES-256-GCM. The connection ID is used as additional authenticated data, so a secret only decrypts on the row it belongs to (`lib/bank/crypto.ts`). Only a hash of the OAuth `state` is stored.
- **Protected cron endpoint.** It checks `CRON_SECRET` with a constant-time comparison (`timingSafeEqual`, `app/api/bank/cron/route.ts`).
- **Server-only secrets.** These modules use `import 'server-only'`, and no secret uses the `NEXT_PUBLIC_` prefix.
- **Logs carry error codes only.** No amounts, descriptions, IBANs or names are logged. The status endpoint shows only the last 4 digits of an IBAN.
- **Bank sync respects the PSD2 limits.** It stays within the daily limit on unattended fetches and holds a lock per account, so a repeated cron run is harmless.

## Known technical debt

- `src/components/ExpenseTracker.tsx` (~1,300 lines) holds navigation, global state and saving for the whole app. It should be split into smaller hooks and a state container.
- `src/lib/db.ts` (~940 lines) mixes demo mode, row mapping and the queries for every table. It should be split by domain (transactions, accounts, bank, assets).
