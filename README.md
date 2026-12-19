# JobTrackr

[![CI](https://github.com/abhishekbansal815/jobtrackr/actions/workflows/ci.yml/badge.svg)](https://github.com/abhishekbansal815/jobtrackr/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A full-stack job-application tracker: every application, status change and follow-up in one place, with charts
and an AI job-description matcher.

**[Open the live app](https://jobtrackr-web.onrender.com)** and press **Try the demo** (no sign-up). The demo has
25 sample applications and rebuilds itself every day, so change anything you like.
Prefer typing? `demo@jobtrackr.app` / `jobtrackr-demo`.

**Built with** React · Node.js · TypeScript · Express · PostgreSQL (Neon) · Groq · GitHub Actions

> Hosted on free tiers: the API sleeps after 15 minutes without traffic, so the first request can take up to a
> minute while it wakes up.

![Dashboard: stats, follow-ups due this week and overdue](docs/screenshots/dashboard.png)

<details>
<summary><b>More screenshots</b>: charts, applications, status timeline, job-description match, login</summary>

![Applications per week and a funnel of how far they got](docs/screenshots/charts.png)
![Applications list with status filters, search and paging](docs/screenshots/applications.png)
![Status timeline of one application](docs/screenshots/timeline.png)
![Job-description match: required and nice-to-have skills against your list](docs/screenshots/job-match.png)
![Login with the Try the demo button](docs/screenshots/login.png)

</details>

## Stack

| Layer | Tech | Hosted on |
|---|---|---|
| Frontend | React 19, TypeScript, Vite, React Router | Render (static site) |
| API | Node.js 22, Express 5, TypeScript, Zod, JWT, bcrypt | Render (free web service) |
| Database | PostgreSQL with versioned SQL migrations | Neon (free, Singapore) |
| AI | Groq (`openai/gpt-oss-120b`), reads job descriptions only | Groq free tier |
| Quality | Vitest everywhere: API tests on in-memory Postgres (pg-mem), API integration tests on real PostgreSQL 16 and 18, web component tests in jsdom; GitHub Actions CI | GitHub |

```
Browser (static site) ──HTTPS/JSON──▶ Express API (Render) ──SQL/TLS──▶ PostgreSQL (Neon)
        Authorization: Bearer <JWT>            │
                                               └──HTTPS──▶ Groq (job-description match only)
```

## Features

- Sign up and log in; passwords hashed with bcrypt, sessions as signed JWTs (7 days). Every request also checks
  that the account in the token still exists with the same email, so a token can't outlive its account.
- Add, edit, delete applications; change status inline; filter by status with live counts.
- Search company and role (case-insensitive, literal text), with paged results and a total count.
- A status timeline per application: every change is recorded, with how long it sat at each stage.
- Follow-up reminders: a next action and date per application, with overdue rows flagged and a panel of what is due this week.
- CSV export and import. An export re-imports cleanly; a bad row is reported with its line number and skipped rather than failing the whole file.
- Charts: applications sent per week, and a funnel of how far they got (each % is the share of the stage above). The funnel reads the status history, so it counts stages an application *reached* rather than where it sits now, and reaching a stage implies the ones before it. Hand-drawn SVG, no charting dependency, with a table view of the same numbers.
- Job-description match: paste a posting and see which of its skills appear in your own list. An LLM (Groq, free tier) only *reads the posting* and lists the skills it names; whether you have each one is decided by plain code against the text you wrote (whole-word matching plus a few aliases like `postgres` / `PostgreSQL`), so the model can never flatter you. If the API key is missing or Groq is down, only that card shows a friendly message; nothing else is affected.
- Summary: total, awaiting reply, interviews, offers and response rate
  (screening + interview + offer + rejected, divided by applications actually sent).
- Every query is scoped to the logged-in user; a test proves one user can't read or edit another's data.
- Writes that touch two tables (an application and its first timeline entry, or an edit and its status change)
  run in one transaction with the row locked, so a failure or two simultaneous edits can't leave the timeline
  wrong. Proven by tests against real PostgreSQL that pg-mem can't run (it ignores `ROLLBACK`).
- A one-click demo that rebuilds itself when its data is a day old (checked at login and on page load). Free hosting has no reliable scheduler,
  so the reset happens lazily on the next visit, inside a transaction that also stops two visitors seeding twice.
- A link-preview card (Open Graph tags plus a 1200x630 image) so a link to the app renders properly when it is
  posted on LinkedIn, Slack or WhatsApp. Those scrapers don't run JavaScript, so the tags are substituted into
  `index.html` at build time rather than set from React.
- Validation with field-level error messages, one JSON error format, rate-limited auth routes,
  security headers (helmet), CORS allow-list, `/health` endpoint that also checks the database.

## API

All `/api/applications` and `/api/match` routes, and `/api/auth/me`, need `Authorization: Bearer <token>`.

| Method | Path | Body / query | Returns |
|---|---|---|---|
| POST | `/api/auth/register` | `{ name, email, password }` | `201 { token, user }` |
| POST | `/api/auth/login` | `{ email, password }` | `{ token, user }` |
| POST | `/api/auth/demo` | | `{ token, user }` for the demo account, rebuilt first if stale |
| GET | `/api/auth/me` | | `{ user }` |
| GET | `/api/applications` | `?status=` `?q=` `?page=` `?limit=` (all optional) | `{ items, total, page, limit, pages }` |
| GET | `/api/applications/stats` | | `{ total, byStatus, responseRate }` |
| GET | `/api/applications/:id/history` | | `{ items: StatusChange[] }` |
| GET | `/api/applications/follow-ups` | `?today=YYYY-MM-DD` | `{ today, overdue, dueSoon }` |
| GET | `/api/applications/analytics` | `?weeks=12` `?today=YYYY-MM-DD` | `{ perWeek, funnel }` |
| GET | `/api/applications/export.csv` | | CSV file download |
| POST | `/api/applications/import` | `{ csv }` | `{ imported, skipped, errors }` |
| GET | `/api/applications/:id` | | `Application` |
| POST | `/api/applications` | `{ company, role, status?, source?, job_url?, location?, salary?, notes?, applied_on? }` | `201 Application` |
| PATCH | `/api/applications/:id` | any of the fields above | `Application` |
| DELETE | `/api/applications/:id` | | `204` |
| GET | `/health` | | `{ ok, db }` |

Statuses: `wishlist`, `applied`, `screening`, `interview`, `offer`, `rejected`, `ghosted`.

Job-description match:

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/api/match/profile` | | `{ skills }` |
| PUT | `/api/match/profile` | `{ skills }` | `{ skills }` |
| POST | `/api/match` | `{ description }` (40 to 8000 chars) | `{ required, niceToHave: { have, missing }, score }`. `503` if no key is set, `502` if Groq fails |

## Run it locally

Needs Node 20+ and a PostgreSQL database.

```bash
# API
cd backend
cp .env.example .env          # set DATABASE_URL to your local Postgres
npm install
npm run dev                   # http://localhost:4000, runs migrations on start
npm test                      # no database needed: tests use an in-memory Postgres
TEST_DATABASE_URL=postgres://localhost/jobtrackr_test npm run test:pg
                              # integration tests on real Postgres (WIPES that database)

# Web (second terminal)
cd frontend
npm install
npm run dev                   # http://localhost:5173, proxies /api to the local API
npm test                      # component tests in jsdom
```

## Deploy (free)

1. **Render:** New → Blueprint → pick this repo. `render.yaml` creates the API and generates `JWT_SECRET`.
   Set `DATABASE_URL` to any PostgreSQL connection string (this deployment uses a free Neon project, whose
   free tier does not expire; use its direct, non-pooled address), and `CORS_ORIGIN` to the frontend URL. Migrations run on start, and the demo
   account builds itself on first use.
2. **Frontend:** New → Static Site → same repo. Root directory `frontend`, build `npm install && npm run build`,
   publish directory `dist`, environment variable `VITE_API_URL` = the API URL. Set `VITE_PUBLIC_URL` to the
   frontend's own URL as well if you deploy it somewhere other than the address in `vite.config.ts`, so the
   link-preview card points at the right origin. Add a rewrite rule
   `/*` → `/index.html` (action: Rewrite) so client-side routes survive a page refresh.
3. Set the API's `CORS_ORIGIN` to the frontend URL.
4. Optional: set `GROQ_API_KEY` (free at console.groq.com) on the API to turn on the job-description match. Without it everything else works and that card says it isn't set up. The model defaults to `openai/gpt-oss-120b`; Groq retires models from time to time, so `GROQ_MODEL` overrides it without a code change.

The frontend is a plain static bundle, so it deploys unchanged to Vercel or Netlify if you prefer: same root
directory, same build command, and `vercel.json` already carries the SPA rewrite.

## Known limits

- **Free hosting:** the API sleeps when idle (first request up to a minute) and runs in one region, Singapore.
- **The demo is shared:** every visitor uses the same account, so you may see someone else's edits until the
  daily rebuild. Real accounts are private to their owner.
- **The matcher is literal:** it recognises skills by name plus a few aliases (`postgres`, `k8s`), not by meaning,
  so a skill you describe differently from the posting can show as missing.
- **No email:** follow-up reminders show in the app; nothing is sent by email.

## Next

- Email or calendar reminders for follow-ups
- Smarter skill matching (synonyms, related tools) while keeping the decision in code, not the model
- A browser extension to save a job posting straight from LinkedIn or Naukri

## Done so far

- [x] Search by company or role, and pagination
- [x] Status history: a timeline of every status change per application
- [x] Follow-up reminders: next action date and a "due this week" panel
- [x] CSV export and import
- [x] Job-description match: paste a JD and see which of its skills you already list
- [x] Charts: applications per week and a status funnel
- [x] Integration tests against a real Postgres in CI
- [x] Wrap multi-statement writes (application + timeline entry) in a transaction
- [x] One-click "Try the demo" button on the login screen
- [x] Daily reset of the demo account back to its seed data

## License

[MIT](LICENSE) © Abhishek Bansal
