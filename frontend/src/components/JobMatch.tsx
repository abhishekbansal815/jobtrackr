import { useEffect, useId, useState } from "react";
import { api, ApiError, type MatchGroup, type MatchResult } from "../api";

function Group({ title, group }: { title: string; group: MatchGroup }) {
  if (group.have.length === 0 && group.missing.length === 0) return null;
  return (
    <div className="match-group">
      <h3>{title}</h3>
      <ul className="match-list">
        {group.have.map((s) => <li key={`h-${s}`} className="match-have"><span aria-hidden>✓</span> {s}<span className="sr-only"> (in your skills)</span></li>)}
        {group.missing.map((s) => <li key={`m-${s}`} className="match-missing"><span aria-hidden>✗</span> {s}<span className="sr-only"> (not in your skills)</span></li>)}
      </ul>
    </div>
  );
}

/**
 * Paste a job description and see which of its skills appear in your own list.
 * Self-contained and optional: every failure stays inside this card, so it can
 * never take the rest of the dashboard down with it.
 */
export default function JobMatch() {
  const [open, setOpen] = useState(false);
  const [skills, setSkills] = useState("");
  const [saved, setSaved] = useState("");
  const [jd, setJd] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MatchResult | null>(null);
  const skillsId = useId();
  const jdId = useId();

  // Only fetch the saved skills once the card is opened.
  useEffect(() => {
    if (!open) return;
    api.matchProfile().then((p) => { setSkills(p.skills); setSaved(p.skills); }).catch(() => { /* leave it empty */ });
  }, [open]);

  async function analyse() {
    setBusy(true); setError(null); setResult(null);
    try {
      if (skills.trim() !== saved.trim()) { await api.saveMatchProfile(skills); setSaved(skills.trim()); }
      setResult(await api.matchJob(jd));
    } catch (e) {
      setError(e instanceof ApiError || e instanceof Error ? e.message : "Couldn't analyse that right now.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card job-match" aria-label="Job match">
      <div className="row between">
        <h2>Match a job description</h2>
        <button onClick={() => setOpen((o) => !o)} aria-expanded={open}>{open ? "Hide" : "Open"}</button>
      </div>
      {!open && <p className="muted small">Paste a posting and see which of its skills you already list.</p>}
      {open && (
        <div className="stack">
          <label htmlFor={skillsId}>Your skills
            <textarea id={skillsId} rows={3} maxLength={4000} value={skills} onChange={(e) => setSkills(e.target.value)}
              placeholder="e.g. TypeScript, React, Node.js, PostgreSQL, REST APIs, Docker" />
          </label>
          <label htmlFor={jdId}>Job description
            <textarea id={jdId} rows={6} maxLength={8000} value={jd} onChange={(e) => setJd(e.target.value)}
              placeholder="Paste the requirements section of the posting…" />
          </label>
          <div className="row">
            <button className="primary" disabled={busy || jd.trim().length < 40 || !skills.trim()} onClick={() => void analyse()}>
              {busy ? "Analysing…" : "Analyse"}
            </button>
            <span className="muted small">The posting is read by an AI model (Groq); the comparison with your skills is done by plain code.</span>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          {result && (
            <div aria-live="polite">
              <p className="match-score">
                {result.score === null
                  ? "The posting doesn't name any required skills."
                  : <><strong>{result.score}%</strong> of the required skills are in your list ({result.required.have.length} of {result.required.have.length + result.required.missing.length}).</>}
              </p>
              <div className="grid2">
                <Group title="Required" group={result.required} />
                <Group title="Nice to have" group={result.niceToHave} />
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
