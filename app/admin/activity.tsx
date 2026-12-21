"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";

type Entry = {
  id: number;
  created_at: string;
  actor_type: "admin" | "customer" | "system";
  actor: string;
  action: string;
  target: string;
  details: string | null;
  ip: string;
  user_agent: string;
};

const labels: Record<string, string> = {
  login_success: "Signed in",
  login_failed: "Failed sign-in",
  logout: "Signed out",
  settings_updated: "Updated settings",
  booking_created: "Created booking",
  booking_cancelled: "Cancelled booking",
  booking_rescheduled: "Rescheduled booking",
  booking_cancelled_by_admin: "Cancelled booking (admin)",
  manage_link_requested: "Requested manage link",
  booking_extended: "Extended session",
  booking_started: "Started booking (awaiting payment)",
  booking_paid: "Paid booking",
  payment_cancelled: "Cancelled at payment",
  sms_not_delivered: "Text message not delivered",
  sms_sent: "Text message sent",
  image_uploaded: "Uploaded image",
  booking_created_by_staff: "Created booking (phone / walk-in)",
  booking_edited: "Edited booking",
  permissions_updated: "Updated Management permissions",
  sms_failed: "Text message failed",
  user_created: "Added user",
  user_updated: "Updated user",
  user_deleted: "Deleted user",
  password_changed: "Changed password",
};

function detailText(d: string | null) {
  if (!d) return "";
  try {
    const o = JSON.parse(d);
    return Object.entries(o)
      .map(([k, v]) => `${k}: ${v}`)
      .join(" · ");
  } catch {
    return d;
  }
}

export default function ActivityPanel() {
  const [rows, setRows] = useState<Entry[]>([]);
  const [type, setType] = useState("");
  const [q, setQ] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function load() {
    setLoading(true);
    setError("");
    try {
      const p = new URLSearchParams();
      if (type) p.set("type", type);
      if (q) p.set("q", q);
      if (from) p.set("from", from);
      if (to) p.set("to", to);
      const d = await api(`admin/activity?${p}`);
      setRows(d.activity);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type, from, to]);

  function exportCSV() {
    const cell = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;
    const csv = [
      ["Time", "Type", "Who", "Action", "Reference", "Details", "IP"],
      ...rows.map((r) => [
        r.created_at,
        r.actor_type,
        r.actor,
        labels[r.action] || r.action,
        r.target,
        detailText(r.details),
        r.ip,
      ]),
    ]
      .map((r) => r.map(cell).join(","))
      .join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `activity-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  }

  return (
    <section className="admin-panel">
      <div className="form-grid">
        <label>
          Who
          <select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">Everyone</option>
            <option value="admin">Admin</option>
            <option value="customer">Customers</option>
            <option value="system">System</option>
          </select>
        </label>
        <label>
          Search
          <input
            type="search"
            placeholder="Email, action, reference or IP"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && load()}
          />
        </label>
        <label>
          From
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label>
          To
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>
      <div className="actions" style={{ marginTop: 16 }}>
        <button className="secondary" onClick={load} disabled={loading}>
          {loading ? "Loading…" : "Search / refresh"}
        </button>
        <button onClick={exportCSV} disabled={!rows.length}>
          Export CSV
        </button>
      </div>
      {error && (
        <p className="error" role="alert" style={{ marginTop: 16 }}>
          {error}
        </p>
      )}
      <p className="muted" style={{ marginTop: 16 }}>
        Latest {rows.length} events (times in UTC). Passwords are never logged.
      </p>
      <div className="grid-scroll">
        <table className="data-table">
          <thead>
            <tr>
              {["Time", "Who", "Action", "Details", "IP"].map((t) => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="nowrap">{r.created_at}</td>
                <td>
                  <span className={`badge ${r.actor_type === "admin" ? "" : "cancelled"}`}>
                    {r.actor_type}
                  </span>
                  <small>{r.actor}</small>
                </td>
                <td>
                  <strong
                    style={r.action === "login_failed" ? { color: "#b3261e" } : undefined}
                  >
                    {labels[r.action] || r.action}
                  </strong>
                  {r.target && <small>{r.target}</small>}
                </td>
                <td>
                  <small>{detailText(r.details)}</small>
                </td>
                <td>
                  <small title={r.user_agent}>{r.ip}</small>
                </td>
              </tr>
            ))}
            {!rows.length && !loading && (
              <tr>
                <td colSpan={5} className="muted">
                  No activity recorded yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
