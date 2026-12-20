/**
 * Shown in place of a panel whose data could not be loaded.
 *
 * A failed panel used to render nothing at all, which is indistinguishable
 * from a panel that has no data — or from one that does not exist. During a
 * deploy, when the API is briefly a version behind, both side panels could
 * vanish and stay gone until the visitor happened to reload. Saying so, and
 * offering a way to try again, costs one line and removes the guesswork.
 */
export default function PanelError({ label, onRetry }: { label: string; onRetry: () => void }) {
  return (
    <section className="card panel-error" aria-label={label}>
      <h2>{label}</h2>
      <p className="muted">This section could not be loaded.</p>
      <button type="button" onClick={onRetry}>Try again</button>
    </section>
  );
}
