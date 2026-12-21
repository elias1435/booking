"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import {
  BOOKING_PERMISSIONS,
  PERMISSION_KEYS,
  NO_PERMISSIONS,
  normalizePermissions,
  type Permissions,
} from "@/lib/permissions";

type User = {
  id: number;
  email: string;
  name: string;
  role: "admin" | "staff";
  active: boolean;
  last_login: string | null;
  permissions: Record<string, boolean> | null;
};
type Me = { email: string; role: string; uid: number };

export default function UsersPanel({ me }: { me: Me }) {
  const [users, setUsers] = useState<User[]>([]);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [resetId, setResetId] = useState<number | null>(null);
  const [resetPw, setResetPw] = useState("");
  const [defaults, setDefaults] = useState<Permissions>(NO_PERMISSIONS);
  const [permsId, setPermsId] = useState<number | null>(null);
  const [own, setOwn] = useState<Permissions | null>(null);

  async function load() {
    try {
      const d = await api("admin/users");
      setUsers(d.users);
      if (d.defaults) setDefaults(d.defaults);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    load();
  }, []);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await fn();
      setMessage(ok);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    await run(
      () =>
        api("admin/users", "POST", {
          email: f.get("email"),
          name: f.get("name"),
          password: f.get("password"),
          role: f.get("role"),
        }),
      "User added. They can sign in now.",
    );
    form.reset();
  }

  const checks = (
    value: Permissions,
    onChange: (v: Permissions) => void,
    disabled = false,
  ) => (
    <div className="perm-list">
      {PERMISSION_KEYS.map((k) => (
        <label key={k} className="checkbox">
          <input
            type="checkbox"
            checked={value[k]}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, [k]: e.target.checked })}
          />
          {BOOKING_PERMISSIONS[k]}
        </label>
      ))}
    </div>
  );

  return (
    <>
      {error && <p className="error" role="alert">{error}</p>}
      {message && <p className="success" role="status">{message}</p>}
      {!me.uid && (
        <p className="notice">
          You&apos;re signed in with the backup login (ADMIN_EMAIL / ADMIN_PASSWORD
          in Hostinger). Add yourself as a user below so you can change your
          password here in future. The backup login keeps working as a recovery
          option.
        </p>
      )}
      <section className="admin-panel">
        <h2>Management permissions</h2>
        <p className="muted">
          What Management users can do with an existing booking (from the booking
          calendar). Admins can always do everything. You can give one person their
          own permissions with <strong>Permissions</strong> in the list below.
        </p>
        {checks(defaults, setDefaults)}
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            run(() => api("admin/permissions", "PUT", defaults), "Management permissions saved.")
          }
        >
          Save permissions
        </button>
      </section>
      <section className="admin-panel">
        <h2>Add a user</h2>
        <form className="form-grid" onSubmit={add}>
          <label>
            Name
            <input name="name" maxLength={120} />
          </label>
          <label>
            Email
            <input name="email" type="email" required />
          </label>
          <label>
            Password (min 8 characters)
            <input name="password" type="password" minLength={8} required autoComplete="new-password" />
          </label>
          <label>
            Access
            <select name="role" defaultValue="staff">
              <option value="admin">Admin — full access</option>
              <option value="staff">Management — bookings &amp; activity only</option>
            </select>
          </label>
          <div className="full">
            <button disabled={busy}>Add user</button>
          </div>
        </form>
      </section>
      <section className="admin-panel">
        <h2>Users</h2>
        <div className="grid-scroll">
          <table className="data-table">
            <thead>
              <tr>
                {["User", "Access", "Status", "Last sign-in", "Actions"].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const self = u.id === me.uid;
                return (
                  <tr key={u.id}>
                    <td>
                      <strong>{u.name || u.email}</strong>
                      <small>{u.email}{self ? " (you)" : ""}</small>
                    </td>
                    <td>
                      <select
                        value={u.role}
                        disabled={busy || self}
                        onChange={(e) =>
                          run(
                            () => api("admin/users/update", "POST", { id: u.id, role: e.target.value }),
                            "Access updated.",
                          )
                        }
                      >
                        <option value="admin">Admin</option>
                        <option value="staff">Management</option>
                      </select>
                    </td>
                    <td>
                      <span className={`badge ${u.active ? "" : "cancelled"}`}>
                        {u.active ? "Active" : "Disabled"}
                      </span>
                    </td>
                    <td className="nowrap">{u.last_login || "—"}</td>
                    <td>
                      <div className="actions">
                        <button
                          className="secondary"
                          disabled={busy || self}
                          onClick={() =>
                            run(
                              () => api("admin/users/update", "POST", { id: u.id, active: !u.active }),
                              u.active ? "User disabled." : "User enabled.",
                            )
                          }
                        >
                          {u.active ? "Disable" : "Enable"}
                        </button>
                        <button
                          className="secondary"
                          disabled={busy}
                          onClick={() => {
                            setResetId(resetId === u.id ? null : u.id);
                            setResetPw("");
                          }}
                        >
                          Set password
                        </button>
                        {u.role === "staff" && (
                          <button
                            className="secondary"
                            disabled={busy}
                            onClick={() => {
                              setPermsId(permsId === u.id ? null : u.id);
                              setOwn(u.permissions ? normalizePermissions(u.permissions) : null);
                            }}
                          >
                            Permissions{u.permissions ? " (custom)" : ""}
                          </button>
                        )}
                        <button
                          className="secondary"
                          disabled={busy || self}
                          onClick={() => {
                            if (window.confirm(`Delete ${u.email}? This can't be undone.`))
                              run(() => api("admin/users/delete", "POST", { id: u.id }), "User deleted.");
                          }}
                        >
                          Delete
                        </button>
                      </div>
                      {permsId === u.id && (
                        <div className="perm-user">
                          <label className="checkbox">
                            <input
                              type="checkbox"
                              checked={own === null}
                              onChange={(e) => setOwn(e.target.checked ? null : { ...defaults })}
                            />
                            Use Management defaults
                          </label>
                          {checks(own ?? defaults, (v) => setOwn(v))}
                          <p className="muted perm-note">
                            {own === null
                              ? "Following the Management defaults above. Tick or untick any box to give this person their own permissions."
                              : "This person has their own permissions. Tick “Use Management defaults” to follow the defaults again."}
                          </p>
                          <button
                            disabled={busy}
                            onClick={() =>
                              run(
                                () =>
                                  api("admin/users/update", "POST", {
                                    id: u.id,
                                    permissions: own,
                                  }),
                                own ? "Custom permissions saved." : "Now using Management defaults.",
                              ).then(() => setPermsId(null))
                            }
                          >
                            Save
                          </button>
                        </div>
                      )}
                      {resetId === u.id && (
                        <div className="actions" style={{ marginTop: 8 }}>
                          <input
                            type="password"
                            placeholder="New password (min 8)"
                            minLength={8}
                            value={resetPw}
                            autoComplete="new-password"
                            onChange={(e) => setResetPw(e.target.value)}
                          />
                          <button
                            disabled={busy || resetPw.length < 8}
                            onClick={() =>
                              run(
                                () => api("admin/users/update", "POST", { id: u.id, password: resetPw }),
                                "Password updated.",
                              ).then(() => setResetId(null))
                            }
                          >
                            Save
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {!users.length && (
                <tr>
                  <td colSpan={5} className="muted">No users yet — add one above.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

export function AccountPanel({ me }: { me: Me }) {
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setMessage("");
    if (pw !== pw2) return setError("Passwords don't match");
    setBusy(true);
    try {
      await api("admin/account/password", "POST", { password: pw });
      setMessage("Password changed.");
      setPw("");
      setPw2("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="admin-panel">
      <h2>My account</h2>
      <p>
        Signed in as <strong>{me.email}</strong> · {me.role === "admin" ? "Admin" : "Management"}
        {!me.uid && " (backup login from Hostinger)"}
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      {message && <p className="success" role="status">{message}</p>}
      <form className="form-grid" onSubmit={save}>
        <label>
          New password (min 8)
          <input type="password" minLength={8} required value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
        </label>
        <label>
          Repeat new password
          <input type="password" minLength={8} required value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" />
        </label>
        <div className="full">
          <button disabled={busy}>Change password</button>
        </div>
      </form>
    </section>
  );
}
