import { useEffect, useState, type FormEvent } from "react";

import { Field } from "../Field.tsx";
import css from "./Users.module.css";
import { request, ROLE_NAMES, type Role, type User } from "./session.ts";

type Row = {
  email: string;
  name: string | null;
  role: Role;
  status: "active" | "invited" | "none";
};

const STATUS_NAMES: Record<Row["status"], string> = {
  active: "Activo",
  invited: "Enlace enviado",
  none: "Sin acceso",
};

const ROLES = Object.keys(ROLE_NAMES) as Role[];

function fetchUsers(
  setRows: (rows: Row[]) => void,
  setError: (message: string) => void,
) {
  request<{ users: Row[] }>("/users")
    .then((r) => setRows(r.users))
    .catch((err: Error) => setError(err.message));
}

export function Users({ me }: { me: User }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<{ email: string; url: string } | null>(null);

  const load = () => fetchUsers(setRows, setError);

  useEffect(() => fetchUsers(setRows, setError), []);

  const act = (action: () => Promise<unknown>) => {
    setError(null);
    action()
      .then(load)
      .catch((err: Error) => setError(err.message));
  };

  const newLink = (email: string) =>
    act(async () => {
      const r = await request<{ link: string }>(
        `/users/${encodeURIComponent(email)}/link`,
        "POST",
      );
      setLink({ email, url: r.link });
    });

  const changeRole = (email: string, role: Role) =>
    act(() =>
      request(`/users/${encodeURIComponent(email)}`, "PATCH", { role }),
    );

  const removeAccess = (email: string) => {
    if (
      !confirm(
        `${email} ya no podrá entrar: se borran sus llaves de acceso. Para devolverle el acceso, crea un enlace nuevo.`,
      )
    )
      return;
    act(() => request(`/users/${encodeURIComponent(email)}/access`, "DELETE"));
  };

  return (
    <>
      <h1>Usuarios</h1>
      <Invite
        onInvited={(email, url) => {
          setLink({ email, url });
          load();
        }}
      />
      {link && <LinkBox {...link} onClose={() => setLink(null)} />}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!rows ? (
        <p className="empty">Cargando…</p>
      ) : (
        <table className={css.table}>
          <thead>
            <tr>
              <th>Persona</th>
              <th>Rol</th>
              <th>Estado</th>
              <th>
                <span className="visually-hidden">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => {
              const self = u.email === me.email;
              return (
                <tr key={u.email}>
                  <td>
                    {u.name && <div>{u.name}</div>}
                    <div className="muted">{u.email}</div>
                  </td>
                  <td>
                    {self ? (
                      ROLE_NAMES[u.role]
                    ) : (
                      <select
                        aria-label={`Rol de ${u.email}`}
                        value={u.role}
                        onChange={(e) =>
                          changeRole(u.email, e.target.value as Role)
                        }
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {ROLE_NAMES[r]}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td>{self ? "Tu cuenta" : STATUS_NAMES[u.status]}</td>
                  <td className={css.actions}>
                    {!self && (
                      <>
                        <button type="button" onClick={() => newLink(u.email)}>
                          Nuevo enlace
                        </button>
                        {u.status !== "none" && (
                          <button
                            type="button"
                            className="danger"
                            onClick={() => removeAccess(u.email)}
                          >
                            Quitar acceso
                          </button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}

function Invite({
  onInvited,
}: {
  onInvited: (email: string, url: string) => void;
}) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("reader");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    request<{ link: string }>("/users", "POST", {
      email,
      name: name.trim() || undefined,
      role,
    })
      .then((r) => {
        onInvited(email.trim().toLowerCase(), r.link);
        setEmail("");
        setName("");
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setBusy(false));
  };

  return (
    <form className={css.invite} onSubmit={submit}>
      <Field label="Correo">
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </Field>
      <Field label="Nombre">
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Rol">
        <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_NAMES[r]}
            </option>
          ))}
        </select>
      </Field>
      <button type="submit" className="primary" disabled={busy}>
        Dar acceso
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function LinkBox({
  email,
  url,
  onClose,
}: {
  email: string;
  url: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const copy = () =>
    navigator.clipboard.writeText(url).then(() => setCopied(true));

  return (
    <div className={css.link}>
      <p>
        Envía este enlace a {email}. Sirve una vez durante 7 días para crear una
        llave de acceso en su dispositivo.
      </p>
      <div className={css.copy}>
        <input readOnly value={url} onFocus={(e) => e.target.select()} />
        <button type="button" className="primary" onClick={copy}>
          {copied ? "Copiado" : "Copiar"}
        </button>
        <button type="button" onClick={onClose}>
          Cerrar
        </button>
      </div>
    </div>
  );
}
