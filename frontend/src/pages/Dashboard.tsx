import { useCallback, useEffect, useState } from "react";
import { api, STATUSES, type Application, type ApplicationInput, type Stats, type Status } from "../api";
import { useAuth } from "../auth";
import ApplicationForm from "../components/ApplicationForm";
import StatusBadge, { STATUS_LABEL } from "../components/StatusBadge";

type Editing = { mode: "new" } | { mode: "edit"; app: Application } | null;

export default function Dashboard() {
  const { user, logout } = useAuth();
  const [items, setItems] = useState<Application[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [filter, setFilter] = useState<Status | "all">("all");
  const [editing, setEditing] = useState<Editing>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const [list, s] = await Promise.all([api.list(filter === "all" ? undefined : filter), api.stats()]);
      setItems(list.items);
      setStats(s);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load applications");
    } finally {
      setLoading(false);
    }
  }, [filter]);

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
    await load();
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

      {stats && (
        <section className="stats" aria-label="Summary">
          <div className="stat"><span className="stat-n">{stats.total}</span><span className="muted small">Total</span></div>
          <div className="stat"><span className="stat-n">{stats.byStatus.applied}</span><span className="muted small">Awaiting reply</span></div>
          <div className="stat"><span className="stat-n">{stats.byStatus.interview}</span><span className="muted small">Interviews</span></div>
          <div className="stat"><span className="stat-n">{stats.byStatus.offer}</span><span className="muted small">Offers</span></div>
          <div className="stat"><span className="stat-n">{stats.responseRate}%</span><span className="muted small">Response rate</span></div>
        </section>
      )}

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
          <button className="primary" onClick={() => setEditing({ mode: "new" })}>+ Add application</button>
        </div>

        {error && <p className="error" role="alert">{error}</p>}
        {loading ? (
          <p className="muted center">Loading…</p>
        ) : items.length === 0 ? (
          <div className="empty">
            <p><strong>No applications {filter === "all" ? "yet" : `with status "${STATUS_LABEL[filter]}"`}.</strong></p>
            {filter === "all" && <p className="muted">Add the first job you applied to and track it from here.</p>}
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Company</th><th>Role</th><th>Status</th><th>Applied</th><th>Source</th><th aria-label="Actions" /></tr>
              </thead>
              <tbody>
                {items.map((a) => (
                  <tr key={a.id}>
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
                      <button className="link" onClick={() => setEditing({ mode: "edit", app: a })}>Edit</button>
                      <button className="link danger" onClick={() => remove(a)}>Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editing && (
        <div className="modal-backdrop" onClick={() => setEditing(null)}>
          <div className="card modal" role="dialog" aria-modal="true" aria-label="Application" onClick={(e) => e.stopPropagation()}>
            <h2>{editing.mode === "edit" ? "Edit application" : "New application"}</h2>
            <ApplicationForm initial={editing.mode === "edit" ? editing.app : undefined} onSave={save} onCancel={() => setEditing(null)} />
          </div>
        </div>
      )}
      <footer className="muted small center">JobTrackr · <a href="https://github.com/abhishekbansal815/jobtrackr">source on GitHub</a></footer>
    </div>
  );
}
