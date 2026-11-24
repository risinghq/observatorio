import { useEffect, useState, type FormEvent, type ReactNode } from "react";

import "./auth.css";
import {
  INVITE_PREFIX,
  request,
  RequestError,
  type Session,
  type User,
} from "./session.ts";

type State =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "login" }
  | { kind: "invite"; token: string }
  | { kind: "ready"; session: Session };

function inviteToken(): string | null {
  const hash = window.location.hash;
  return hash.startsWith(INVITE_PREFIX)
    ? hash.slice(INVITE_PREFIX.length)
    : null;
}

function clearHash() {
  history.replaceState(null, "", window.location.pathname);
}

export function Gate({
  children,
}: {
  children: (session: Session, logout: () => void) => ReactNode;
}) {
  const [state, setState] = useState<State>(() => {
    const token = inviteToken();
    return token ? { kind: "invite", token } : { kind: "loading" };
  });

  useEffect(() => {
    if (state.kind !== "loading") return;
    request<Session>("/me")
      .then((session) => setState({ kind: "ready", session }))
      .catch((err) =>
        setState(
          err instanceof RequestError && err.status === 401
            ? { kind: "login" }
            : { kind: "failed" },
        ),
      );
  }, [state.kind]);

  const signedIn = (user: User) => {
    clearHash();
    setState({ kind: "ready", session: { user, mode: "cloud" } });
  };

  const logout = () => {
    request("/auth/session", "DELETE").finally(() =>
      setState({ kind: "login" }),
    );
  };

  switch (state.kind) {
    case "loading":
      return null;
    case "failed":
      return (
        <p className="error">
          No se pudo conectar con el observatorio. Recarga la página.
        </p>
      );
    case "login":
      return <Login onDone={signedIn} />;
    case "invite":
      return (
        <SetPassword
          token={state.token}
          onDone={signedIn}
          onLogin={() => {
            clearHash();
            setState({ kind: "loading" });
          }}
        />
      );
    case "ready":
      return children(state.session, logout);
  }
}

function useSubmit(action: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    action()
      .catch((err: Error) => setError(err.message))
      .finally(() => setBusy(false));
  };
  return { busy, error, submit };
}

function Login({ onDone }: { onDone: (user: User) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { busy, error, submit } = useSubmit(async () => {
    const { user } = await request<{ user: User }>("/auth/session", "POST", {
      email,
      password,
    });
    onDone(user);
  });

  return (
    <form className="auth" onSubmit={submit}>
      <h1>Observatorio</h1>
      <label>
        Correo
        <input
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>
      <label>
        Contraseña
        <input
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      {error && (
        <p className="auth-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy}>
        {busy ? "Entrando…" : "Entrar"}
      </button>
      <p className="auth-hint">
        ¿Olvidaste tu contraseña? Pide un enlace nuevo a quien administra el
        observatorio.
      </p>
    </form>
  );
}

function SetPassword({
  token,
  onDone,
  onLogin,
}: {
  token: string;
  onDone: (user: User) => void;
  onLogin: () => void;
}) {
  const [email, setEmail] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [password, setPassword] = useState("");

  useEffect(() => {
    request<{ email: string }>("/auth/invite/check", "POST", { token })
      .then((r) => setEmail(r.email))
      .catch(() => setInvalid(true));
  }, [token]);

  const { busy, error, submit } = useSubmit(async () => {
    const { user } = await request<{ user: User }>(
      "/auth/invite/accept",
      "POST",
      { token, password },
    );
    onDone(user);
  });

  if (invalid) {
    return (
      <div className="auth">
        <h1>Observatorio</h1>
        <p>
          Este enlace ya no sirve. Pide uno nuevo a quien administra el
          observatorio.
        </p>
        <button type="button" onClick={onLogin}>
          Ir a entrar
        </button>
      </div>
    );
  }
  if (!email) return null;

  return (
    <form className="auth" onSubmit={submit}>
      <h1>Crea tu contraseña</h1>
      <p className="auth-hint">Para {email}</p>
      <input
        type="email"
        autoComplete="username"
        value={email}
        readOnly
        hidden
      />
      <label>
        Contraseña nueva
        <input
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          aria-describedby="password-hint"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      <p id="password-hint" className="auth-hint">
        Al menos 10 caracteres.
      </p>
      {error && (
        <p className="auth-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" disabled={busy}>
        {busy ? "Guardando…" : "Guardar y entrar"}
      </button>
    </form>
  );
}
