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
  created_at: string;
  updated_at: string;
}
export type ApplicationInput = Partial<Omit<Application, "id" | "created_at" | "updated_at">>;
export interface Stats { total: number; byStatus: Record<Status, number>; responseRate: number }

const BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");
const TOKEN_KEY = "jobtrackr.token";

// localStorage can throw (private mode, blocked storage); the app still works for the session.
export const tokenStore = {
  get: () => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } },
  set: (t: string) => { try { localStorage.setItem(TOKEN_KEY, t); } catch { /* ignore */ } },
  clear: () => { try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } },
};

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
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, body.error ?? `Request failed (${res.status})`, body.details);
  return body as T;
}

export const api = {
  register: (name: string, email: string, password: string) =>
    request<{ token: string; user: User }>("/api/auth/register", { method: "POST", body: JSON.stringify({ name, email, password }) }),
  login: (email: string, password: string) =>
    request<{ token: string; user: User }>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),
  me: () => request<{ user: User }>("/api/auth/me"),
  list: (status?: Status) =>
    request<{ items: Application[] }>(`/api/applications${status ? `?status=${status}` : ""}`),
  stats: () => request<Stats>("/api/applications/stats"),
  create: (a: ApplicationInput) => request<Application>("/api/applications", { method: "POST", body: JSON.stringify(a) }),
  update: (id: number, a: ApplicationInput) =>
    request<Application>(`/api/applications/${id}`, { method: "PATCH", body: JSON.stringify(a) }),
  remove: (id: number) => request<void>(`/api/applications/${id}`, { method: "DELETE" }),
};
