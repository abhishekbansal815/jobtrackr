import { useCallback, useEffect, useState } from "react";
import { api, DEMO_EMAIL, STATUSES, type Analytics as AnalyticsData, type Application, type ApplicationInput, type FollowUps, type Stats, type Status } from "../api";
import { useAuth } from "../auth";
import ApplicationForm from "../components/ApplicationForm";
import Modal from "../components/Modal";
import StatusBadge, { STATUS_LABEL } from "../components/StatusBadge";
import StatusTimeline from "../components/StatusTimeline";
import FollowUpPanel from "../components/FollowUpPanel";
import PanelSkeleton from "../components/PanelSkeleton";
import PanelError from "../components/PanelError";
import ImportExport from "../components/ImportExport";
import Analytics from "../components/Analytics";
import JobMatch from "../components/JobMatch";
import { todayLocal } from "../dates";

type Editing = { mode: "new" } | { mode: "edit"; app: Application } | null;

const PAGE_SIZE = 10;
const CLOSED: Status[] = ["rejected", "ghosted"];

/** A follow-up date in the past, on an application still worth chasing. */
function isOverdue(a: Application): boolean {
  return !!a.next_action_on && a.next_action_on < todayLocal() && !CLOSED.includes(a.status);
}

export default function Dashboard() {
  const { user, logout } = useAuth();
  const [items, setItems] = useState<Application[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [filter, setFilter] = useState<Status | "all">("all");
  const [search, setSearch] = useState("");     // what the user is typing
  const [query, setQuery] = useState("");       // what we actually send, debounced
  const [page, setPage] = useState(1);
  const [pageInfo, setPageInfo] = useState({ total: 0, pages: 1 });
  const [editing, setEditing] = useState<Editing>(null);
  const closeEditor = useCallback(() => setEditing(null), []);
  const [historyFor, setHistoryFor] = useState<Application | null>(null);
  const closeHistory = useCallback(() => setHistoryFor(null), []);
  // undefined = still loading (placeholder), null = failed (error + retry).
  const [followUps, setFollowUps] = useState<FollowUps | null | undefined>(undefined);
  const [analytics, setAnalytics] = useState<AnalyticsData | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Wait for a pause in typing before searching, so one query runs instead of one per keystroke.
  useEffect(() => {
    const t = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  // A narrower filter can leave you past the last page, so start again at the first.
  useEffect(() => { setPage(1); }, [filter, query]);

  const loadFollowUps = useCallback(() => {
    setFollowUps(undefined);
    api.followUps(todayLocal()).then(setFollowUps).catch(() => setFollowUps(null));
  }, []);

  const loadAnalytics = useCallback(() => {
    setAnalytics(undefined);
    api.analytics(todayLocal()).then(setAnalytics).catch(() => setAnalytics(null));
  }, []);

  const load = useCallback(async () => {
    // These two panels are extras: each is fetched on its own and its failure is
    // swallowed, so that during a deploy — when the static site is live but the
    // API is still a version behind and has no /follow-ups route — only the
    // panel is hidden, not the whole dashboard.
    //
    // They start here, before the await below, rather than after it. Neither
    // depends on the list or the stats, so waiting on those bought nothing and
    // cost a whole extra round trip: the panels arrived a wave late, and on a
    // cold API that gap is long enough to read as a broken page.
    loadFollowUps();
    loadAnalytics();

    try {
      const [list, s] = await Promise.all([
        api.list({ status: filter === "all" ? undefined : filter, q: query || undefined, page, limit: PAGE_SIZE }),
        api.stats(),
      ]);
      setItems(list.items);
      setPageInfo({ total: list.total, pages: list.pages });
      setStats(s);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load applications");
    } finally {
      setLoading(false);
    }
  }, [filter, query, page, loadFollowUps, loadAnalytics]);

  useEffect(() => { void load(); }, [load]);

  async function save(input: ApplicationInput) {
    if (editing?.mode === "edit") await api.update(editing.app.id, input);
    else await api.create(input);
    setEditing(null);
    await load();
  }

  async function changeStatus(a: Application, status: Status) {
    setItems((prev) => prev.map((x) => (x.id === a.id ? { ...x, status } : x))); // instant feedback
    try { await api.update(a.id, { status }); } finally { await load(); }
  }

  async function remove(a: Application) {
    if (!window.confirm(`Delete ${a.role} at ${a.company}?`)) return;
    await api.remove(a.id);
    // Removing the only row on a later page would leave it empty, so step back instead.
    if (items.length === 1 && page > 1) setPage((p) => p - 1);
    else await load();
  }

  return (
    <div className="page">
      <header className="topbar">
        <h1 className="brand">JobTrackr</h1>
        <div className="row">
          <span className="muted small">Hi, {user?.name}</span>
          <button onClick={logout}>Log out</button>
        </div>
      </header>

      {user?.email === DEMO_EMAIL && (
        <p className="demo-banner" role="note">
          You're in the demo. Change anything you like: the sample data resets every day.
        </p>
      )}

      {stats && (
        <section className="stats" aria-label="Summary">
          <div className="stat"><span className="stat-n">{stats.total}</span><span className="muted small">Total</span></div>
          <div className="stat"><span className="stat-n">{stats.byStatus.applied}</span><span className="muted small">Awaiting reply</span></div>
          <div className="stat"><span className="stat-n">{stats.byStatus.interview}</span><span className="muted small">Interviews</span></div>
          <div className="stat"><span className="stat-n">{stats.byStatus.offer}</span><span className="muted small">Offers</span></div>
          <div className="stat"><span className="stat-n">{stats.responseRate}%</span><span className="muted small">Response rate</span></div>
        </section>
      )}

      {followUps === undefined ? <PanelSkeleton label="Needs a nudge" rows={3} />
        : followUps === null ? <PanelError label="Needs a nudge" onRetry={loadFollowUps} />
        : <FollowUpPanel data={followUps} onOpen={(a) => setEditing({ mode: "edit", app: a })} />}

      {analytics === undefined ? <PanelSkeleton label="How it is going" rows={4} />
        : analytics === null ? <PanelError label="How it is going" onRetry={loadAnalytics} />
        : <Analytics data={analytics} />}

      <JobMatch />

      <section className="card">
        <div className="row between wrap">
          <div className="tabs" role="tablist">
            {(["all", ...STATUSES] as const).map((s) => (
              <button key={s} role="tab" aria-selected={filter === s} className={filter === s ? "tab active" : "tab"}
                onClick={() => setFilter(s)}>
                {s === "all" ? "All" : STATUS_LABEL[s]}
                {stats && <span className="count">{s === "all" ? stats.total : stats.byStatus[s]}</span>}
              </button>
            ))}
          </div>
          <div className="row between search-row">
            <input className="search" type="search" value={search} aria-label="Search company or role"
              placeholder="Search company or role…" onChange={(e) => setSearch(e.target.value)} />
            <button className="primary" onClick={() => setEditing({ mode: "new" })}>+ Add application</button>
          </div>
          <ImportExport onImported={() => { setPage(1); void load(); }} />
        </div>

        {error && <p className="error" role="alert">{error}</p>}
        {loading ? (
          <p className="muted center">Loading…</p>
        ) : items.length === 0 ? (
          <div className="empty">
            {query ? (
              <>
                <p><strong>Nothing matches “{query}”.</strong></p>
                <p className="muted">Try a shorter search, or clear it to see everything.</p>
              </>
            ) : (
              <>
                <p><strong>No applications {filter === "all" ? "yet" : `with status "${STATUS_LABEL[filter]}"`}.</strong></p>
                {filter === "all" && <p className="muted">Add the first job you applied to and track it from here.</p>}
              </>
            )}
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Company</th><th>Role</th><th>Status</th><th>Applied</th><th>Source</th><th aria-label="Actions" /></tr>
              </thead>
              <tbody>
                {items.map((a) => (
                  <tr key={a.id} className={isOverdue(a) ? "row-overdue" : undefined}>
                    <td>
                      <strong>{a.company}</strong>
                      {a.location && <div className="muted small">{a.location}</div>}
                    </td>
                    <td>{a.job_url ? <a href={a.job_url} target="_blank" rel="noreferrer">{a.role}</a> : a.role}</td>
                    <td>
                      <StatusBadge status={a.status} />
                      <select className="status-select" aria-label={`Change status of ${a.company}`} value={a.status}
                        onChange={(e) => changeStatus(a, e.target.value as Status)}>
                        {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
                      </select>
                    </td>
                    <td className="nowrap">{a.applied_on ?? "—"}</td>
                    <td>{a.source ?? "—"}</td>
                    <td className="nowrap">
                      <button className="link" onClick={() => setHistoryFor(a)}>History</button>
                      <button className="link" onClick={() => setEditing({ mode: "edit", app: a })}>Edit</button>
                      <button className="link danger" onClick={() => remove(a)}>Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!loading && pageInfo.total > 0 && (
          <div className="row between pager">
            <span className="muted small">
              Showing {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, pageInfo.total)} of {pageInfo.total}
            </span>
            {pageInfo.pages > 1 && (
              <div className="row">
                <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
                <span className="muted small">Page {page} of {pageInfo.pages}</span>
                <button disabled={page >= pageInfo.pages} onClick={() => setPage((p) => p + 1)}>Next</button>
              </div>
            )}
          </div>
        )}
      </section>

      {editing && (
        <Modal label="Application" onClose={closeEditor}>
          <h2>{editing.mode === "edit" ? "Edit application" : "New application"}</h2>
          <ApplicationForm initial={editing.mode === "edit" ? editing.app : undefined} onSave={save} onCancel={closeEditor} />
        </Modal>
      )}

      {historyFor && <StatusTimeline app={historyFor} onClose={closeHistory} />}

      <footer className="muted small center">JobTrackr · <a href="https://github.com/abhishekbansal815/jobtrackr">source on GitHub</a></footer>
    </div>
  );
}
