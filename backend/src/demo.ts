import { hashPassword } from "./auth.js";
import { inTransaction, type Db } from "./db.js";

/**
 * The public demo account. Its login is printed in the README on purpose: the
 * data is fictional and gets rebuilt, so there is nothing to protect.
 */
export const DEMO_EMAIL = "demo@jobtrackr.app";
export const DEMO_PASSWORD = "jobtrackr-demo";
const DEMO_NAME = "Demo";
const DEMO_SKILLS =
  "TypeScript, JavaScript, React, Node.js, Express, PostgreSQL, SQL, REST APIs, JWT authentication, Zod, Vite, Vitest, HTML, CSS, Git, GitHub Actions";

/** Dates in the demo read as Indian dates, matching its companies. */
const DEMO_TZ = "Asia/Kolkata";

type Status = "wishlist" | "applied" | "screening" | "interview" | "offer" | "rejected" | "ghosted";

interface Seed {
  company: string; role: string; source: string; location: string;
  /** Days before "today" the application went out. */
  ago: number;
  /** Every status it passed through, in order; the last one is where it is now. */
  path: Status[];
  next?: [action: string, inDays: number];
  notes?: string;
}

// Every date is relative to the day the seed runs, so the demo never goes stale:
// the weekly chart always shows recent weeks and follow-ups are always current.
const SEED: Seed[] = [
  { company: "Myntra", role: "Backend Engineer", source: "LinkedIn", location: "Bengaluru", ago: 1, path: ["applied"] },
  { company: "Uplers", role: "Full Stack Developer", source: "Uplers", location: "Remote", ago: 2, path: ["applied"] },
  { company: "Dream11", role: "Software Engineer", source: "Instahyre", location: "Mumbai", ago: 3, path: ["applied"] },
  { company: "Rippling", role: "Backend Engineer", source: "Company website", location: "Bengaluru", ago: 4, path: ["wishlist"] },
  { company: "Tekion", role: "Senior Backend Engineer", source: "LinkedIn", location: "Chennai", ago: 4, path: ["wishlist"], next: ["Apply when the role reopens", 22] },
  { company: "Flipkart", role: "SDE II - Backend", source: "Naukri", location: "Bengaluru", ago: 5, path: ["applied"], next: ["Nudge the recruiter on LinkedIn", 2] },
  { company: "Atlassian", role: "Senior Software Engineer", source: "LinkedIn", location: "Bengaluru", ago: 6, path: ["wishlist", "applied", "screening"], next: ["Reply to the recruiter email", -2], notes: "Saved while the role was closed; applied the day it reopened." },
  { company: "Innovaccer", role: "Backend Engineer", source: "Naukri", location: "Noida", ago: 7, path: ["applied"] },
  { company: "Swiggy", role: "Backend Engineer", source: "LinkedIn", location: "Bengaluru", ago: 9, path: ["applied", "screening", "interview"], next: ["Send a thank-you note after round 2", -1] },
  { company: "CRED", role: "Backend Engineer", source: "Referral", location: "Bengaluru", ago: 10, path: ["applied", "screening"], next: ["Follow up on the take-home", 0] },
  { company: "Zeta", role: "Backend Engineer", source: "Referral", location: "Bengaluru", ago: 11, path: ["applied", "screening"] },
  { company: "Groww", role: "Full Stack Engineer", source: "Instahyre", location: "Bengaluru", ago: 13, path: ["applied", "screening", "interview"], next: ["Prepare for the system design round", 1], notes: "Recruiter screen done; take-home cleared." },
  { company: "Postman", role: "Backend Engineer", source: "Company website", location: "Remote", ago: 14, path: ["applied", "screening", "rejected"] },
  { company: "Meesho", role: "Backend Engineer", source: "LinkedIn", location: "Remote", ago: 16, path: ["applied", "ghosted"] },
  { company: "BrowserStack", role: "SDE - Backend", source: "LinkedIn", location: "Mumbai", ago: 18, path: ["applied", "screening"] },
  { company: "Freshworks", role: "Software Engineer II", source: "Referral", location: "Chennai", ago: 19, path: ["applied", "screening", "rejected"], notes: "Rejected after the take-home round." },
  { company: "Darwinbox", role: "SDE - Backend", source: "Naukri", location: "Hyderabad", ago: 20, path: ["applied", "ghosted"] },
  { company: "Razorpay", role: "Backend Engineer", source: "LinkedIn", location: "Bengaluru (Remote)", ago: 21, path: ["applied", "screening", "interview", "offer"], next: ["Respond to the offer", 1], notes: "Recruiter: Priya. Offer letter is in email." },
  { company: "Licious", role: "Backend Engineer", source: "LinkedIn", location: "Bengaluru", ago: 22, path: ["applied", "ghosted"] },
  { company: "PhonePe", role: "Software Engineer II", source: "Naukri", location: "Pune", ago: 24, path: ["applied", "screening", "interview", "rejected"], next: ["Ask for interview feedback", -5] },
  { company: "Zomato", role: "SDE II - Backend", source: "Naukri", location: "Gurugram", ago: 26, path: ["applied", "screening", "ghosted"] },
  { company: "Zerodha", role: "Full Stack Developer", source: "Naukri", location: "Bengaluru", ago: 27, path: ["applied", "screening", "interview", "offer"], next: ["Negotiate the joining date", 3] },
  { company: "Chargebee", role: "Full Stack Developer", source: "Naukri", location: "Chennai", ago: 29, path: ["applied", "ghosted"] },
  { company: "Juspay", role: "Backend Engineer", source: "Referral", location: "Bengaluru", ago: 33, path: ["applied", "screening", "interview", "offer"], notes: "Offer received, deciding by Friday." },
  { company: "Hasura", role: "Platform Engineer", source: "Company website", location: "Remote", ago: 38, path: ["applied", "screening", "interview", "rejected"], notes: "Strong team; the bar for distributed systems was high." },
];

const DAY = 86_400_000;

/** "YYYY-MM-DD" for `date` as seen in the demo's timezone. */
function localDay(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: DEMO_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}
function shiftDay(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
}

/** When each status change happened: spread out after the application, never in the future. */
function timeline(seed: Seed, appliedOn: string, now: Date): Date[] {
  // 10:30 in India is 05:00 UTC; a little variety per company keeps it from looking generated.
  const sentAt = Date.parse(`${appliedOn}T05:00:00Z`) + (seed.company.length % 5) * 3_600_000;
  const startsInWishlist = seed.path[0] === "wishlist" && seed.path.length > 1;
  const times: number[] = [];
  if (startsInWishlist) times.push(sentAt - 3 * DAY);
  times.push(sentAt);
  const later = seed.path.length - times.length;
  if (later > 0) {
    // Real pipelines move every few days; squeeze the gaps if the application is recent.
    const room = Math.max(now.getTime() - 2 * 3_600_000 - sentAt, 0);
    const gap = Math.min(5 * DAY, room / later);
    for (let k = 1; k <= later; k++) times.push(sentAt + Math.round(k * gap));
  }
  return times.map((t) => new Date(t));
}

/** Replaces the demo user's data with the seed, dated relative to `now`. Use inside a transaction. */
async function writeSeed(tx: Db, userId: number, now: Date): Promise<void> {
  const today = localDay(now);
  await tx.query("DELETE FROM applications WHERE user_id = $1", [userId]); // history goes with it (ON DELETE CASCADE)
  await tx.query("UPDATE users SET skills = $1 WHERE id = $2", [DEMO_SKILLS, userId]);
  for (const s of SEED) {
    const appliedOn = shiftDay(today, -s.ago);
    const times = timeline(s, appliedOn, now);
    const { rows } = await tx.query<{ id: number }>(
      `INSERT INTO applications
         (user_id, company, role, status, source, location, notes, applied_on, next_action, next_action_on, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
      [userId, s.company, s.role, s.path[s.path.length - 1], s.source, s.location, s.notes ?? null,
        s.path[0] === "wishlist" && s.path.length === 1 ? null : appliedOn,
        s.next?.[0] ?? null, s.next ? shiftDay(today, s.next[1]) : null,
        times[0], times[times.length - 1]],
    );
    for (const [i, status] of s.path.entries()) {
      await tx.query(
        "INSERT INTO status_history (application_id, from_status, to_status, changed_at) VALUES ($1, $2, $3, $4)",
        [rows[0].id, i === 0 ? null : s.path[i - 1], status, times[i]],
      );
    }
  }
}

export interface DemoUser { id: number; email: string; name: string }

/**
 * Returns the demo user, rebuilding its data first when the last rebuild is
 * older than `maxAgeHours` or a visitor has deleted everything. Free hosting
 * has no reliable scheduler, so the reset happens lazily, on the next visit.
 *
 * The marker row is locked first, so two visitors arriving together queue up
 * and the second one finds the data already fresh instead of seeding twice.
 */
export async function ensureFreshDemo(db: Db, now = new Date(), maxAgeHours = 24): Promise<{ user: DemoUser; reseeded: boolean }> {
  return inTransaction(db, async (tx) => {
    const mark = await tx.query<{ value: string }>("SELECT value FROM app_state WHERE key = 'demo_seeded_at' FOR UPDATE");

    let user = (await tx.query<DemoUser>("SELECT id, email, name FROM users WHERE email = $1", [DEMO_EMAIL])).rows[0];
    if (!user) {
      user = (await tx.query<DemoUser>(
        "INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id, email, name",
        [DEMO_EMAIL, DEMO_NAME, await hashPassword(DEMO_PASSWORD)],
      )).rows[0];
    }
    const { rows: [{ count }] } = await tx.query<{ count: string }>(
      "SELECT COUNT(*) AS count FROM applications WHERE user_id = $1", [user.id]);

    const cutoff = new Date(now.getTime() - maxAgeHours * 3_600_000).toISOString();
    const stale = !mark.rows[0] || mark.rows[0].value < cutoff || Number(count) === 0;
    if (stale) {
      await writeSeed(tx, user.id, now);
      const stamp = now.toISOString();
      const updated = await tx.query("UPDATE app_state SET value = $1 WHERE key = 'demo_seeded_at'", [stamp]);
      if (!updated.rowCount) await tx.query("INSERT INTO app_state (key, value) VALUES ('demo_seeded_at', $1)", [stamp]);
    }
    return { user, reseeded: stale };
  });
}
