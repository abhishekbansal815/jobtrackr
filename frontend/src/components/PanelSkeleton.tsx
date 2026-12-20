/**
 * A placeholder for a panel whose data is still in flight.
 *
 * Without it, a panel that has not answered yet renders nothing at all, so the
 * page looks finished while it is still filling in. On a cold API that gap runs
 * to tens of seconds, and a visitor reads a short page as a broken one rather
 * than a slow one.
 *
 * The bars are decorative, so they are hidden from assistive technology; the
 * section carries the real name and a busy flag instead.
 */
export default function PanelSkeleton({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <section className="card skeleton" aria-label={label} aria-busy="true">
      <h2>{label}</h2>
      <div className="skeleton-bars" aria-hidden="true">
        {Array.from({ length: rows }, (_, i) => (
          <span key={i} className="skeleton-bar" />
        ))}
      </div>
    </section>
  );
}
