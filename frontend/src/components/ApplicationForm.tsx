import { useState, type FormEvent } from "react";
import { ApiError, STATUSES, type Application, type ApplicationInput } from "../api";
import { STATUS_LABEL } from "./StatusBadge";
import { todayLocal } from "../dates";

interface Props {
  initial?: Application;
  onSave: (a: ApplicationInput) => Promise<void>;
  onCancel: () => void;
}

export default function ApplicationForm({ initial, onSave, onCancel }: Props) {
  const [form, setForm] = useState<ApplicationInput>(
    initial ?? { company: "", role: "", status: "applied", applied_on: todayLocal(), source: "", job_url: "", location: "", salary: "", notes: "", next_action: "", next_action_on: "" },
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof ApplicationInput) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      await onSave(form);
    } catch (err) {
      if (err instanceof ApiError && err.details) setErrors(Object.fromEntries(err.details.map((d) => [d.field, d.message])));
      else setErrors({ form: err instanceof Error ? err.message : "Could not save" });
      setBusy(false);
    }
  }

  const field = (k: keyof ApplicationInput, label: string, props: Record<string, unknown> = {}) => (
    <label>
      {label}
      <input value={(form[k] as string) ?? ""} onChange={set(k)} aria-invalid={Boolean(errors[k])} {...props} />
      {errors[k] && <span className="error small">{errors[k]}</span>}
    </label>
  );

  return (
    <form onSubmit={submit} className="stack">
      <div className="grid2">
        {field("company", "Company *", { required: true, autoFocus: true })}
        {field("role", "Role *", { required: true })}
        <label>
          Status
          <select value={form.status} onChange={set("status")}>
            {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
        </label>
        {field("applied_on", "Applied on", { type: "date" })}
        {field("source", "Source", { placeholder: "LinkedIn, Naukri, referral…" })}
        {field("location", "Location", { placeholder: "Remote, Bengaluru…" })}
        {field("salary", "Salary / CTC", { placeholder: "e.g. 8 LPA" })}
        {field("job_url", "Job link", { type: "url", placeholder: "https://…" })}
        {field("next_action", "Next action", { placeholder: "Follow up with recruiter…" })}
        {field("next_action_on", "Next action on", { type: "date" })}
      </div>
      <label>
        Notes
        <textarea rows={3} value={form.notes ?? ""} onChange={set("notes")} placeholder="Recruiter name, interview rounds, follow-ups…" />
      </label>
      {errors.form && <p className="error" role="alert">{errors.form}</p>}
      <div className="row end">
        <button type="button" onClick={onCancel}>Cancel</button>
        <button className="primary" disabled={busy}>{busy ? "Saving…" : initial ? "Save changes" : "Add application"}</button>
      </div>
    </form>
  );
}
