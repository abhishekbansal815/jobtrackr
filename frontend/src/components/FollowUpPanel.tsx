import type { Application, FollowUps } from "../api";
import { dueLabel } from "../dates";

interface Props {
  data: FollowUps;
  onOpen: (a: Application) => void;
}

function Row({ a, today, overdue, onOpen }: { a: Application; today: string; overdue: boolean; onOpen: (a: Application) => void }) {
  return (
    <li>
      <button className="link" onClick={() => onOpen(a)}>{a.company}</button>
      <span className="muted"> · {a.next_action ?? "Follow up"}</span>
      <span className={overdue ? "due-late" : "muted"}>
        {" "}· {a.next_action_on ? dueLabel(a.next_action_on, today) : ""}
      </span>
    </li>
  );
}

/**
 * Sits above the table when something needs chasing. Hidden entirely when
 * nothing is due, so an empty state never takes up room.
 */
export default function FollowUpPanel({ data, onOpen }: Props) {
  const { overdue, dueSoon, today } = data;
  if (overdue.length === 0 && dueSoon.length === 0) return null;

  return (
    <section className="card follow-ups" aria-label="Follow-ups">
      <div className="row between wrap">
        <h2>Needs a nudge</h2>
        <span className="muted small">
          {overdue.length > 0 && `${overdue.length} overdue`}
          {overdue.length > 0 && dueSoon.length > 0 && " · "}
          {dueSoon.length > 0 && `${dueSoon.length} due this week`}
        </span>
      </div>

      {overdue.length > 0 && (
        <>
          <h3 className="due-late small">Overdue</h3>
          <ul className="follow-list">
            {overdue.map((a) => <Row key={a.id} a={a} today={today} overdue onOpen={onOpen} />)}
          </ul>
        </>
      )}

      {dueSoon.length > 0 && (
        <>
          <h3 className="muted small">Due this week</h3>
          <ul className="follow-list">
            {dueSoon.map((a) => <Row key={a.id} a={a} today={today} overdue={false} onOpen={onOpen} />)}
          </ul>
        </>
      )}
    </section>
  );
}
