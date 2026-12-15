import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ApiError } from "../api";
import { useAuth } from "../auth";

export default function AuthPage({ mode }: { mode: "login" | "register" }) {
  const { login, register, tryDemo } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isLogin = mode === "login";

  async function run(action: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await action();
    } catch (err) {
      if (err instanceof ApiError && err.details?.length) setError(err.details.map((d) => d.message).join(". "));
      else if (err instanceof ApiError) setError(err.message);
      else setError("Can't reach the server. If it was idle, it may take up to a minute to wake up; please try again.");
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void run(() => (isLogin ? login(email, password) : register(name, email, password)));
  }

  return (
    <main className="auth">
      <div className="card auth-card">
        <h1 className="brand">JobTrackr</h1>
        <p className="muted">Every application, status and follow-up in one place.</p>
        <form onSubmit={submit} className="stack">
          {!isLogin && (
            <label>Name<input value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" /></label>
          )}
          <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></label>
          <label>
            Password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required
              minLength={isLogin ? 1 : 8} autoComplete={isLogin ? "current-password" : "new-password"} />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="primary" disabled={busy}>{busy ? "Please wait…" : isLogin ? "Log in" : "Create account"}</button>
        </form>
        <div className="demo-cta">
          <span className="muted small">or</span>
          <button type="button" onClick={() => void run(tryDemo)} disabled={busy}>Try the demo</button>
          <span className="muted small">No sign-up. Sample data that resets every day.</span>
        </div>
        <p className="muted small">
          {isLogin ? <>New here? <Link to="/register">Create an account</Link></> : <>Have an account? <Link to="/login">Log in</Link></>}
        </p>
      </div>
    </main>
  );
}
