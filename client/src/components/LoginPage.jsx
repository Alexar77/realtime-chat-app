import { useState } from "react";
import { api } from "../api.js";

export default function LoginPage({ onLogin }) {
  const [isNew, setIsNew] = useState(false);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    const { username, password } = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError(null);
    try {
      onLogin(await (isNew ? api.register : api.login)(username, password));
    } catch (failure) {
      setError(failure.message);
      setBusy(false);
    }
  };

  return (
    <main className="login">
      <form onSubmit={submit}>
        <img src="/icon.svg" alt="" width="44" height="44" />
        <h1>{isNew ? "Create your account" : "Log in to chat"}</h1>
        <label>
          Username
          <input name="username" autoComplete="username" autoCapitalize="none" spellCheck="false" maxLength="20" required autoFocus />
        </label>
        <label>
          Password
          <input name="password" type="password" autoComplete={isNew ? "new-password" : "current-password"} required
            minLength={isNew ? 8 : undefined} aria-describedby={isNew ? "password-help" : undefined} />
        </label>
        {isNew && <p id="password-help" className="help">At least 8 characters.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{isNew ? "Create account" : "Log in"}</button>
        <p className="switch">
          {isNew ? "Already have an account?" : "New here?"}{" "}
          <button type="button" className="link" onClick={() => { setIsNew(!isNew); setError(null); }}>
            {isNew ? "Log in" : "Create an account"}
          </button>
        </p>
      </form>
    </main>
  );
}
