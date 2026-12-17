export const STATUSES = ["wishlist", "applied", "screening", "interview", "offer", "rejected", "ghosted"] as const;
export type Status = (typeof STATUSES)[number];

export interface User { id: number; email: string; name: string }
export interface Application {
  id: number;
  company: string;
  role: string;
  status: Status;
  source: string | null;
  job_url: string | null;
  location: string | null;
  salary: string | null;
  notes: string | null;
  applied_on: string | null;
  next_action: string | null;
  next_action_on: string | null;
  created_at: string;
  updated_at: string;
}
export type ApplicationInput = Partial<Omit<Application, "id" | "created_at" | "updated_at">>;
export interface Stats { total: number; byStatus: Record<Status, number>; responseRate: number }

/** One step in an application's status timeline. `from_status` is null for the first entry. */
export interface StatusChange { id: number; from_status: Status | null; to_status: Status; changed_at: string }

/** One page of results, plus enough to render a pager. */
export interface Paged<T> { items: T[]; total: number; page: number; limit: number; pages: number }
export interface ListParams { status?: Status; q?: string; page?: number; limit?: number }

/** Applications needing a nudge, split around the client's own idea of today. */
export interface FollowUps { today: string; overdue: Application[]; dueSoon: Application[] }

/** Numbers behind the two charts. */
export interface Analytics {
  perWeek: Array<{ weekStart: string; count: number }>;
  funnel: Array<{ status: Status; reached: number }>;
}

/** What the importer made of a file: how many rows went in, and what was wrong with the rest. */
export interface ImportResult {
  imported: number;
  skipped: number;
  errors: Array<{ row: number; field: string; message: string }>;
}

const BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");
const TOKEN_KEY = "jobtrackr.token";

/** The public demo login (also in the README); its data is rebuilt daily. */
export const DEMO_EMAIL = "demo@jobtrackr.app";

// localStorage can throw (private mode, blocked storage); the app still works for the session.
export const tokenStore = {
  get: () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } },
  set: (t: string) => { try { localStorage.setItem(TOKEN_KEY, t); } catch { /* ignore */ } },
  clear: () => { try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } },
};

export interface MatchGroup { have: string[]; missing: string[] }
export interface MatchResult { required: MatchGroup; niceToHave: MatchGroup; score: number | null }

export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: { field: string; message: string }[]) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = tokenStore.get();
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
  if (res.status === 204) return undefined as T;
  if (res.status === 401 && token) {
    // The API has ended this session (expired, or the account is gone):
    // forget the token and start again from the login page.
    tokenStore.clear();
    window.location.assign("/login");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, body.error ?? `Request failed (${res.status})`, body.details);
  return body as T;
}

export const api = {
  register: (name: string, email: string, password: string) =>
    request<{ token: string; user: User }>("/api/auth/register", { method: "POST", body: JSON.stringify({ name, email, password }) }),
  login: (email: string, password: string) =>
    request<{ token: string; user: User }>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),
  demo: () => request<{ token: string; user: User }>("/api/auth/demo", { method: "POST" }),
  me: () => request<{ user: User }>("/api/auth/me"),
  list: (params: ListParams = {}) => {
    const qs = new URLSearchParams();
    if (params.status) qs.set("status", params.status);
    if (params.q) qs.set("q", params.q);
    if (params.page && params.page > 1) qs.set("page", String(params.page));
    if (params.limit) qs.set("limit", String(params.limit));
    const query = qs.toString();
    return request<Paged<Application>>(`/api/applications${query ? `?${query}` : ""}`);
  },
  stats: () => request<Stats>("/api/applications/stats"),
  history: (id: number) => request<{ items: StatusChange[] }>(`/api/applications/${id}/history`),
  followUps: (today: string) => request<FollowUps>(`/api/applications/follow-ups?today=${today}`),
  analytics: (today: string) => request<Analytics>(`/api/applications/analytics?today=${today}`),
  importCsv: (csv: string) =>
    request<ImportResult>("/api/applications/import", { method: "POST", body: JSON.stringify({ csv }) }),

  /** The export needs the auth header, so it is fetched rather than linked, then saved as a file. */
  exportCsv: async (): Promise<{ blob: Blob; filename: string }> => {
    const token = tokenStore.get();
    const res = await fetch(`${BASE}/api/applications/export.csv`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new ApiError(res.status, `Export failed (${res.status})`);
    const disposition = res.headers.get("content-disposition") ?? "";
    const named = /filename="([^"]+)"/.exec(disposition);
    return { blob: await res.blob(), filename: named?.[1] ?? "jobtrackr.csv" };
  },
  matchProfile: () => request<{ skills: string }>("/api/match/profile"),
  saveMatchProfile: (skills: string) =>
    request<{ skills: string }>("/api/match/profile", { method: "PUT", body: JSON.stringify({ skills }) }),
  matchJob: (description: string) =>
    request<MatchResult>("/api/match", { method: "POST", body: JSON.stringify({ description }) }),
  create: (a: ApplicationInput) => request<Application>("/api/applications", { method: "POST", body: JSON.stringify(a) }),
  update: (id: number, a: ApplicationInput) =>
    request<Application>(`/api/applications/${id}`, { method: "PATCH", body: JSON.stringify(a) }),
  remove: (id: number) => request<void>(`/api/applications/${id}`, { method: "DELETE" }),
};
