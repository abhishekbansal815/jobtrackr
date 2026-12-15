import { useEffect, useState } from "react";
import { api, type Application, type StatusChange } from "../api";
import StatusBadge from "./StatusBadge";
import { useEscape } from "../useEscape";

/** Whole days between two timestamps, floored, never negative. */
function daysBetween(a: string, b: string): number {
  return Math.max(0, Math.floor((new Date(b).getTime() - new Date(a).getTime()) / 86_400_000));
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

/** "3 days", "1 day", "same day" — how long it sat at this status before moving on. */
function spent(days: number): string {
  if (days === 0) return "same day";
  return days === 1 ? "1 day" : `${days} days`;
}

export default function StatusTimeline({ app, onClose }: { app: Application; onClose: () => void }) {
  const [items, setItems] = useState<StatusChange[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEscape(onClose);

  useEffect(() => {
    let live = true;
    api.history(app.id)
      .then((r) => { if (live) setItems(r.items); })
      .catch((e: unknown) => { if (live) setError(e instanceof Error ? e.message : "Could not load the timeline"); });
    return () => { live = false; };
  }, [app.id]);

  const now = new Date().toISOString();

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="card modal" role="dialog" aria-modal="true" aria-label="Status history"
        onClick={(e) => e.stopPropagation()}>
        <div className="row between">
          <h2>{app.company}</h2>
          <button onClick={onClose} aria-label="Close">Close</button>
        </div>
        <p className="muted">{app.role}</p>

        {error && <p className="error">{error}</p>}
        {!items && !error && <p className="muted">Loading…</p>}

        {items && items.length === 0 && <p className="muted">No status changes recorded yet.</p>}

        {items && items.length > 0 && (
          <ol className="timeline">
            {items.map((h, i) => {
              const next = items[i + 1];
              const held = daysBetween(h.changed_at, next ? next.changed_at : now);
              return (
                <li key={h.id}>
                  <div className="timeline-dot" aria-hidden="true" />
                  <div className="timeline-body">
                    <div className="row">
                      {h.from_status ? (
                        <>
                          <StatusBadge status={h.from_status} />
                          <span className="muted" aria-hidden="true">→</span>
                        </>
                      ) : (
                        <span className="muted small">Added as</span>
                      )}
                      <StatusBadge status={h.to_status} />
                    </div>
                    <p className="muted small">
                      {formatDate(h.changed_at)} ·{" "}
                      {next ? spent(held) : held === 0 ? "current" : `${spent(held)} so far`}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </div>
  );
}
