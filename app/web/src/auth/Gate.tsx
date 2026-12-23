import { useEffect, useState, type ReactNode } from "react";

import css from "./Gate.module.css";
import {
  passkeysSupported,
  registerPasskey,
  signInWithPasskey,
} from "./passkey.ts";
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
  history.replaceState(
    null,
    "",
    window.location.pathname + window.location.search,
  );
}

/** Renders `guest`, when given, instead of the login to a visitor without a session. */
export function Gate({
  children,
  guest,
}: {
  children: (session: Session, logout: () => void) => ReactNode;
  guest?: ReactNode;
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
    setState({ kind: "ready", session: { user, login: true } });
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
      return guest ?? <Login onDone={signedIn} />;
    case "invite":
      return (
        <Invite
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

function useAction(action: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = () => {
    setBusy(true);
    setError(null);
    action()
      .catch((err: Error) => setError(err.message))
      .finally(() => setBusy(false));
  };
  return { busy, error, run };
}

function Unsupported() {
  return (
    <p className="error" role="alert">
      Este navegador no puede usar llaves de acceso. Abre el observatorio en
      Chrome, Safari, Edge o Firefox actualizados.
    </p>
  );
}

function ErrorLine({ error }: { error: string | null }) {
  return (
    error && (
      <p className="error" role="alert">
        {error}
      </p>
    )
  );
}

function Login({ onDone }: { onDone: (user: User) => void }) {
  const { busy, error, run } = useAction(async () =>
    onDone(await signInWithPasskey()),
  );

  return (
    <div className={css.card}>
      <h1>Observatorio</h1>
      <p>Entra con la llave de acceso que creaste con tu invitación.</p>
      {passkeysSupported() ? (
        <>
          <ErrorLine error={error} />
          <button
            type="button"
            className="primary"
            onClick={run}
            disabled={busy}
          >
            {busy ? "Esperando a tu dispositivo…" : "Entrar"}
          </button>
        </>
      ) : (
        <Unsupported />
      )}
      <p className="muted">
        ¿Es un dispositivo nuevo? Pide un enlace a quien administra el
        observatorio.
      </p>
    </div>
  );
}

function Invite({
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

  useEffect(() => {
    request<{ email: string }>("/auth/invite/check", "POST", { token })
      .then((r) => setEmail(r.email))
      .catch(() => setInvalid(true));
  }, [token]);

  const { busy, error, run } = useAction(async () =>
    onDone(await registerPasskey(token)),
  );

  if (invalid) {
    return (
      <div className={css.card}>
        <h1>Observatorio</h1>
        <p>
          Este enlace ya no sirve. Pide uno nuevo a quien administra el
          observatorio.
        </p>
        <button type="button" className="primary" onClick={onLogin}>
          Ir a entrar
        </button>
      </div>
    );
  }
  if (!email) return null;

  return (
    <div className={css.card}>
      <h1>Crea tu llave de acceso</h1>
      <p>
        Tu teléfono o tu computadora la guardan, y con ella entrarás desde
        ahora. No hay contraseña.
      </p>
      <p className="muted">Para {email}. El enlace sirve una vez.</p>
      {passkeysSupported() ? (
        <>
          <ErrorLine error={error} />
          <button
            type="button"
            className="primary"
            onClick={run}
            disabled={busy}
          >
            {busy ? "Esperando a tu dispositivo…" : "Crear y entrar"}
          </button>
        </>
      ) : (
        <Unsupported />
      )}
    </div>
  );
}
