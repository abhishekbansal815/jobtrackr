import { useState } from "react";
import type { Analytics as Data } from "../api";
import { STATUS_LABEL } from "./StatusBadge";

/**
 * Funnel stages are ordered, so they get an ordinal ramp: one hue, stepping
 * light to dark. The steps are spaced far enough apart in lightness to stay
 * distinguishable, and the lightest still reads against a white card.
 */
const FUNNEL_RAMP = ["#7dabf8", "#4a90f7", "#2563eb", "#17357e"];

const PLOT = { w: 720, h: 170, left: 30, right: 8, top: 10, bottom: 26 };

function shortDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined,
    { day: "numeric", month: "short", timeZone: "UTC" });
}

function WeeklyBars({ data }: { data: Data["perWeek"] }) {
  const max = Math.max(1, ...data.map((w) => w.count));
  const innerW = PLOT.w - PLOT.left - PLOT.right;
  const innerH = PLOT.h - PLOT.top - PLOT.bottom;
  const slot = innerW / data.length;
  const barW = Math.max(4, Math.min(34, slot - 14));
  const baseline = PLOT.top + innerH;
  const busiest = data.reduce((best, w, i) => (w.count > data[best].count ? i : best), 0);

  return (
    <svg viewBox={`0 0 ${PLOT.w} ${PLOT.h}`} className="chart" role="img"
      aria-label={`Applications sent per week over the last ${data.length} weeks`}>
      <line x1={PLOT.left - 6} y1={baseline} x2={PLOT.w - PLOT.right} y2={baseline}
        stroke="var(--border)" strokeWidth="1" />
      <text x="0" y={baseline} className="axis">0</text>

      {data.map((w, i) => {
        const height = (w.count / max) * innerH;
        const x = PLOT.left + i * slot + (slot - barW) / 2;
        // Label only the busiest week; the rest are carried by hover and the table.
        const labelled = i === busiest && w.count > 0;
        return (
          <g key={w.weekStart}>
            <title>{`Week of ${shortDate(w.weekStart)}: ${w.count} application${w.count === 1 ? "" : "s"}`}</title>
            {w.count > 0 && (
              <rect x={x} y={baseline - height} width={barW} height={height} rx="4"
                fill="var(--primary)" />
            )}
            <rect x={x} y={PLOT.top} width={barW} height={innerH} fill="transparent" />
            {labelled && (
              <text x={x + barW / 2} y={baseline - height - 5} className="axis mid">{w.count}</text>
            )}
            {(i === 0 || i === data.length - 1 || i === busiest) && (
              <text x={x + barW / 2} y={PLOT.h - 8} className="axis mid">{shortDate(w.weekStart)}</text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function Funnel({ data }: { data: Data["funnel"] }) {
  const top = Math.max(1, data[0]?.reached ?? 1);
  return (
    <ul className="funnel">
      {data.map((stage, i) => {
        const previous = i === 0 ? null : data[i - 1].reached;
        const rate = previous && previous > 0 ? Math.round((stage.reached / previous) * 100) : null;
        return (
          <li key={stage.status}>
            <span className="funnel-name">{STATUS_LABEL[stage.status]}</span>
            <span className="funnel-track">
              <span className="funnel-bar" style={{
                width: `${Math.max(stage.reached === 0 ? 0 : 2, (stage.reached / top) * 100)}%`,
                background: FUNNEL_RAMP[i] ?? FUNNEL_RAMP[FUNNEL_RAMP.length - 1],
              }} />
            </span>
            <span className="funnel-value">
              {stage.reached}
              {rate !== null && <span className="muted"> · {rate}%</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function Numbers({ data }: { data: Data }) {
  return (
    <div className="chart-tables">
      <table>
        <caption className="muted small">Applications per week</caption>
        <thead><tr><th>Week of</th><th>Sent</th></tr></thead>
        <tbody>
          {data.perWeek.map((w) => (
            <tr key={w.weekStart}><td>{shortDate(w.weekStart)}</td><td>{w.count}</td></tr>
          ))}
        </tbody>
      </table>
      <table>
        <caption className="muted small">Stages reached</caption>
        <thead><tr><th>Stage</th><th>Reached</th></tr></thead>
        <tbody>
          {data.funnel.map((s) => (
            <tr key={s.status}><td>{STATUS_LABEL[s.status]}</td><td>{s.reached}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Analytics({ data }: { data: Data }) {
  const [asTable, setAsTable] = useState(false);
  const sent = data.perWeek.reduce((n, w) => n + w.count, 0);
  if (sent === 0 && data.funnel.every((s) => s.reached === 0)) return null;

  return (
    <section className="card analytics" aria-label="Charts">
      <div className="row between wrap">
        <h2>How it is going</h2>
        <button className="link small" onClick={() => setAsTable((v) => !v)}>
          {asTable ? "Show charts" : "Show numbers"}
        </button>
      </div>

      {asTable ? <Numbers data={data} /> : (
        <div className="chart-grid">
          <div>
            <h3 className="muted small">Applications per week</h3>
            <WeeklyBars data={data.perWeek} />
          </div>
          <div>
            <h3 className="muted small">How far they got</h3>
            <Funnel data={data.funnel} />
            <p className="muted small funnel-note">
              Counts every application that ever reached a stage, even if it was later rejected.
              Each % is the share of the stage above it.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
