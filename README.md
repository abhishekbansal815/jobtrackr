# JobTrackr

Track every job application in one place: company, role, status, source, links and notes, with a dashboard
that shows how many applications are waiting, how many reached interviews, and your response rate.

**Live app:** LIVE_WEB_URL · **API:** LIVE_API_URL/health

> The API runs on Render's free tier, which sleeps after 15 minutes without traffic. The first request after
> that can take up to a minute while it wakes up.

![CI](https://github.com/abhishekbansal815/jobtrackr/actions/workflows/ci.yml/badge.svg)

## Stack

| Layer | Tech | Hosted on |
|---|---|---|
| Frontend | React 19, TypeScript, Vite, React Router | Vercel |
| API | Node.js 22, Express 5, TypeScript, Zod, JWT, bcrypt | Render (free web service) |
| Database | PostgreSQL with versioned SQL migrations | Render Postgres (free) |
| Quality | Vitest + Supertest against in-memory Postgres (pg-mem), GitHub Actions CI | GitHub |

```
Browser (Vercel) ──HTTPS/JSON──▶ Express API (Render) ──SQL──▶ PostgreSQL (Render)
        Authorization: Bearer <JWT>
```

## Features

- Sign up and log in; passwords hashed with bcrypt, sessions as signed JWTs (7 days).
- Add, edit, delete applications; change status inline; filter by status with live counts.
- Summary: total, awaiting reply, interviews, offers and response rate
  (screening + interview + offer + rejected, divided by applications actually sent).
- Every query is scoped to the logged-in user; a test proves one user can't read or edit another's data.
- Validation with field-level error messages, one JSON error format, rate-limited auth routes,
  security headers (helmet), CORS allow-list, `/health` endpoint that also checks the database.

## API

All `/api/applications` routes need `Authorization: Bearer <token>`.

| Method | Path | Body / query | Returns |
|---|---|---|---|
| POST | `/api/auth/register` | `{ name, email, password }` | `201 { token, user }` |
| POST | `/api/auth/login` | `{ email, password }` | `{ token, user }` |
| GET | `/api/auth/me` | | `{ user }` |
| GET | `/api/applications` | `?status=applied` (optional) | `{ items: Application[] }` |
| GET | `/api/applications/stats` | | `{ total, byStatus, responseRate }` |
| GET | `/api/applications/:id` | | `Application` |
| POST | `/api/applications` | `{ company, role, status?, source?, job_url?, location?, salary?, notes?, applied_on? }` | `201 Application` |
| PATCH | `/api/applications/:id` | any of the fields above | `Application` |
| DELETE | `/api/applications/:id` | | `204` |
| GET | `/health` | | `{ ok, db }` |

Statuses: `wishlist`, `applied`, `screening`, `interview`, `offer`, `rejected`, `ghosted`.

## Run it locally

Needs Node 20+ and a PostgreSQL database.

```bash
# API
cd backend
cp .env.example .env          # set DATABASE_URL to your local Postgres
npm install
npm run dev                   # http://localhost:4000, runs migrations on start
npm test                      # no database needed: tests use an in-memory Postgres

# Web (second terminal)
cd frontend
npm install
npm run dev                   # http://localhost:5173, proxies /api to the local API
```

## Deploy (free)

1. **Render:** New → Blueprint → pick this repo. `render.yaml` creates the API and the Postgres database and
   generates `JWT_SECRET`. Set `CORS_ORIGIN` to the frontend URL.
2. **Vercel:** import the repo, set the root directory to `frontend`, add `VITE_API_URL` = the Render API URL.

## Roadmap

- [ ] Search by company or role, and pagination
- [ ] Status history: a timeline of every status change per application
- [ ] Follow-up reminders: next action date and a "due this week" panel
- [ ] CSV export and import
- [ ] Job-description match: paste a JD and get the skills it asks for, using a free LLM API
- [ ] Charts: applications per week and a status funnel
- [ ] Integration tests against a real Postgres in CI

## License

MIT
