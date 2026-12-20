# Contributing to JobTrackr

Thanks for taking a look. Issues and pull requests are welcome.

## Run it

You need Node 20+ and a PostgreSQL database (a free [Neon](https://neon.com) project works).

```bash
cd backend && cp .env.example .env   # set DATABASE_URL
npm install && npm run dev           # API on http://localhost:4000, runs migrations on start

cd frontend && npm install && npm run dev   # web on http://localhost:5173
```

Log in with **Try the demo** to get 25 sample applications to work with.

## Test it

```bash
cd backend
npm run typecheck
npm test                 # fast, no database needed (in-memory Postgres)
TEST_DATABASE_URL=postgres://localhost/jobtrackr_test npm run test:pg
                         # real-Postgres integration tests; this WIPES that database
cd ../frontend
npm run typecheck
npm test                 # component tests in jsdom
npm run build
```

CI runs all of the above on every push, the API integration tests on PostgreSQL 16 and 18.

## Making a change

- **Schema changes** go in a new numbered file in `backend/migrations/` (e.g. `006_something.sql`).
  Never edit a migration that has already shipped: deployed databases have run it.
- **Writes that touch more than one table** go through `inTransaction()` in `backend/src/db.ts`.
- **Every query is scoped to the logged-in user** (`WHERE user_id = $n`). Add a test that another user
  can't see or change the new data.
- If behaviour depends on real Postgres (locking, rollback, dates), add a test under `backend/tests/pg/`:
  the in-memory database used by the other tests ignores `ROLLBACK` and row locks.
- Web tests live next to the component, as `Thing.test.tsx`, and run in jsdom. jsdom does no layout, so
  assert on roles, attributes and focus rather than on anything positional.
- Keep commits small, with a message that says what changed and why.

## Reporting a problem

Open an issue with the bug report template: what you did, what you expected, and what happened instead.
Please don't put real personal data, passwords or API keys in an issue.
