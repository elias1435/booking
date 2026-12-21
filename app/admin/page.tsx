"use client";
import { useEffect, useState } from "react";
import { defaults, type Settings } from "@/lib/config";
import { api, money } from "@/lib/client";
import { timeLabel, type Slot } from "@/lib/slots";
import ActivityPanel from "./activity";
import UsersPanel, { AccountPanel } from "./users";
import PaymentsPanel from "./payments";
import ImageField from "./image-field";
import BookingCalendar from "./calendar";
import { NO_PERMISSIONS, type Permissions } from "@/lib/permissions";
type Booking = {
  id: string;
  date: string;
  name: string;
  email: string;
  phone: string;
  notes: string;
  slots: Slot[];
  total: number;
  currency: string;
  status: string;
  created_at: string;
};
export default function Admin() {
  const [auth, setAuth] = useState<boolean | null>(null);
  const [me, setMe] = useState<{ email: string; role: string; uid: number } | null>(null);
  const [features, setFeatures] = useState({ payments: false, smsConfigured: false });
  const [permissions, setPermissions] = useState<Permissions>(NO_PERMISSIONS);
  const [smsTestTo, setSmsTestTo] = useState("");
  const [smsTest, setSmsTest] = useState<{ busy?: boolean; text?: string; ok?: boolean }>({});
  async function sendTestSms() {
    setSmsTest({ busy: true });
    try {
      const r = await api("admin/sms/test", "POST", { to: smsTestTo });
      setSmsTest({
        ok: r.ok,
        text: r.ok
          ? "Sent — check the phone. (Saved in Activity as “Text message sent”.)"
          : `Not sent: ${r.error}${r.detail ? ` — ${r.detail}` : ""}`,
      });
    } catch (e) {
      setSmsTest({ ok: false, text: (e as Error).message });
    }
  }
  const [tab, setTab] = useState("bookings");
  const [s, setS] = useState<Settings>(defaults);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [view, setView] = useState<"calendar" | "list">("calendar");
  const [query, setQuery] = useState("");
  const [textQuery, setTextQuery] = useState("");
  const [date, setDate] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [cancelId, setCancelId] = useState("");
  const [mail, setMail] = useState<{
    emailConfigured: boolean;
    pendingEmails: number;
  } | null>(null);
  async function load() {
    try {
      const [a, b, c] = await Promise.all([
        api(`admin/bookings${date ? "?date=" + date : ""}`),
        api("settings"),
        api("admin/status"),
      ]);
      setBookings(a.bookings);
      setS(b.settings);
      setMail(c);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    api("session")
      .then((d) => {
        setAuth(d.admin);
        setMe(d.me);
        if (d.features) setFeatures(d.features);
        if (d.permissions) setPermissions(d.permissions);
      })
      .catch((e) => {
        setAuth(false);
        setError(e.message);
      });
  }, []);
  useEffect(() => {
    if (auth) load();
  }, [auth, date]);
  async function login(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setBusy(true);
    const f = new FormData(e.currentTarget);
    try {
      await api("login", "POST", {
        email: f.get("email"),
        password: f.get("password"),
      });
      const d = await api("session");
      setTab("bookings");
      setMe(d.me);
      if (d.features) setFeatures(d.features);
      if (d.permissions) setPermissions(d.permissions);
      setAuth(d.admin);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api("admin/settings", "PUT", s);
      setMessage("Settings saved. Your booking page now uses these settings.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function cancel() {
    setBusy(true);
    try {
      await api("admin/cancel", "POST", { id: cancelId });
      setCancelId("");
      setMessage("Booking cancelled and customer notification queued.");
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function update<K extends keyof Settings>(key: K, value: Settings[K]) {
    setS({ ...s, [key]: value });
  }
  function exportCSV() {
    const csv = [
      [
        "Reference",
        "Date",
        "Name",
        "Email",
        "Phone",
        "Tee times",
        "Total",
        "Currency",
        "Status",
        "Notes",
      ],
      ...filtered.map((b) => [
        b.id,
        b.date,
        b.name,
        b.email,
        b.phone,
        b.slots.map((x) => `Bay ${x.bayId} ${timeLabel(x.minute)}`).join("; "),
        String(b.total / 100),
        b.currency,
        b.status,
        b.notes,
      ]),
    ]
      .map((row) =>
        row
          .map(
            (v) =>
              '"' +
              String(v || "")
                .replace(/^[=+@\-\t\r]/, "'$&")
                .replaceAll('"', '""') +
              '"',
          )
          .join(","),
      )
      .join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "bookings.csv";
    a.click();
    URL.revokeObjectURL(url);
  }
  const filtered = bookings.filter((b) =>
    `${b.name} ${b.email} ${b.phone} ${b.id}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  const confirmed = bookings.filter((b) => b.status === "confirmed");
  if (auth === null) return <div className="login">Checking session…</div>;
  if (!auth)
    return (
      <div className="login">
        <a href="/book">View booking page</a>
        <div className="card">
          <h1>Admin sign in</h1>
          <p className="muted">Manage reservations and venue settings.</p>
          <form className="stack" onSubmit={login}>
            <label>
              Email
              <input
                name="email"
                type="email"
                autoComplete="username"
                required
              />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
          </form>
        </div>
      </div>
    );
  const field = (key: keyof Settings, label: string, type = "text") => (
    <label key={key}>
      {label}
      <input
        type={type}
        value={String(s[key])}
        onChange={(e) =>
          update(
            key,
            (type === "number"
              ? Number(e.target.value)
              : e.target.value) as never,
          )
        }
        required={
          ![
            "logoUrl",
            "heroUrl",
            "phone",
            "address",
            "hours",
            "notificationEmail",
            "posterUrl",
            "foodMenu",
            "promoRibbon",
            "promoTitle",
            "promoSubtitle",
            "promoThanks",
            "smsAdminPhone",
          ].includes(key)
        }
      />
    </label>
  );
  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <h3>{s.businessName}</h3>
        <p className="muted">VENUE ADMIN</p>
        {(me?.role === "staff"
          ? ["bookings", "account"]
          : [
              "bookings",
              "activity",
              ...(features.payments ? ["payments"] : []),
              "users",
              "settings",
              "email",
              "account",
            ]
        ).map((t) => (
          <button
            className={t === tab ? "active" : ""}
            key={t}
            onClick={() => {
              setTab(t);
              setMessage("");
              setError("");
            }}
          >
            {t === "account" ? "My account" : t[0].toUpperCase() + t.slice(1)}
          </button>
        ))}
        <a href="/book" target="_blank" rel="noreferrer">
          View booking page
        </a>
        <button
          onClick={async () => {
            await api("logout", "POST");
            setAuth(false);
          }}
        >
          Sign out
        </button>
      </aside>
      <main
        className={`admin-main${tab === "bookings" && view === "calendar" ? " admin-main--wide" : ""}`}
      >
        <div className="admin-top">
          <div>
            <p className="eyebrow">ADMINISTRATION</p>
            <h1>
              {tab === "bookings"
                ? "Bookings"
                : tab === "activity"
                  ? "Activity log"
                  : tab === "payments"
                    ? "Payments"
                    : tab === "users"
                      ? "Users & access"
                      : tab === "account"
                        ? "My account"
                        : tab === "settings"
                          ? "Venue settings"
                          : "Email delivery"}
            </h1>
          </div>
          <span>
            Signed in as {me?.email || "administrator"}
            {me?.role === "staff" ? " (management)" : ""}
          </span>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {message && (
          <p className="success" role="status">
            {message}
          </p>
        )}
        {tab === "bookings" && (
          <div className="view-toggle" role="tablist" aria-label="Bookings view">
            {(["calendar", "list"] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={view === v}
                className={view === v ? "active" : "secondary"}
                onClick={() => setView(v)}
              >
                {v === "calendar" ? "Calendar" : "List"}
              </button>
            ))}
          </div>
        )}
        {tab === "bookings" && view === "calendar" && (
          <BookingCalendar s={s} permissions={permissions} onChanged={load} />
        )}
        {tab === "bookings" && view === "list" && (
          <>
            <div className="stat-grid">
              <div className="stat">
                <span>Reservations shown</span>
                <strong>{bookings.length}</strong>
              </div>
              <div className="stat">
                <span>Confirmed bookings</span>
                <strong>{confirmed.length}</strong>
              </div>
              <div className="stat">
                <span>Reserved tee times</span>
                <strong>
                  {confirmed.reduce((a, b) => a + b.slots.length, 0)}
                </strong>
              </div>
            </div>
            <section className="admin-panel">
              <div className="form-grid">
                <label>
                  Filter by date
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </label>
                <label>
                  Search bookings
                  <input
                    type="search"
                    placeholder="Name, email, phone or reference"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
              </div>
              <div className="actions" style={{ marginTop: 16 }}>
                <button
                  className="secondary"
                  onClick={() => {
                    setDate("");
                    setQuery("");
                  }}
                >
                  Clear filters
                </button>
                <button className="secondary" onClick={load}>
                  Refresh
                </button>
                <button onClick={exportCSV}>Export CSV</button>
              </div>
              <p className="muted" style={{ marginTop: 16 }}>
                Showing up to 1,000 most recent records. Filter by date to find
                older reservations.
              </p>
              <div className="grid-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      {[
                        "Customer",
                        "Date & tee times",
                        "Amount",
                        "Status",
                        "Actions",
                      ].map((t) => (
                        <th key={t}>{t}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((b) => (
                      <tr key={b.id}>
                        <td>
                          <strong>{b.name}</strong>
                          <small>
                            <a href={`mailto:${b.email}`}>{b.email}</a>
                          </small>
                          <small>{b.phone}</small>
                          <small>{b.notes}</small>
                          <small className="muted">{b.id}</small>
                        </td>
                        <td className="nowrap">
                          <strong>{b.date}</strong>
                          {b.slots.map((x) => (
                            <small key={`${x.bayId}:${x.minute}`}>
                              {s.bays.find((y) => y.id === x.bayId)?.name ||
                                `Bay ${x.bayId}`}{" "}
                              · {timeLabel(x.minute)}
                            </small>
                          ))}
                        </td>
                        <td>
                          {money(b.total, b.currency)}
                          <small>Pay at venue</small>
                        </td>
                        <td>
                          <span className={`badge ${b.status}`}>
                            {b.status}
                          </span>
                        </td>
                        <td>
                          {b.status === "confirmed" && (
                            <button
                              className="secondary"
                              onClick={() => setCancelId(b.id)}
                            >
                              Cancel
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!filtered.length && (
                  <p style={{ padding: 24 }}>No bookings found.</p>
                )}
              </div>
              {cancelId && (
                <div className="notice">
                  <p>
                    Cancel booking {cancelId}? All tee times will become
                    available and the customer will receive an email.
                  </p>
                  <div className="actions">
                    <button disabled={busy} onClick={cancel}>
                      Confirm cancellation
                    </button>
                    <button
                      className="secondary"
                      onClick={() => setCancelId("")}
                    >
                      Keep booking
                    </button>
                  </div>
                </div>
              )}
            </section>
          </>
        )}
        {tab === "settings" && (
          <form className="settings-form" onSubmit={save}>
            <section className="admin-panel">
              <h2>Business & appearance</h2>
              <div className="form-grid">
                {field("businessName", "Business name")}
                {field("contactEmail", "Public contact email (shown on website)", "email")}
                {field(
                  "notificationEmail",
                  "Booking notification email (admin)",
                  "email",
                )}
                {field("phone", "Phone")}
                {field("address", "Address")}
                {field("timezone", "Timezone (Lethbridge: America/Edmonton)")}
                {field("currency", "Currency code (e.g. CAD, USD, BDT)")}
                {field("primaryColor", "Accent / button color", "color")}
                <div className="full image-fields">
                  <h3>Website images</h3>
                  <ImageField
                    label="Logo"
                    value={s.logoUrl}
                    fallback="/images/logo-white.png"
                    onChange={(v) => update("logoUrl", v)}
                  />
                  <ImageField
                    label="Book a Bay page banner"
                    value={s.heroUrl}
                    fallback="/images/hero.jpg"
                    onChange={(v) => update("heroUrl", v)}
                  />
                  <ImageField
                    label="Home — Why Luxe Golf"
                    value={s.whyImage}
                    fallback="/images/why-luxe.webp"
                    onChange={(v) => update("whyImage", v)}
                  />
                  <ImageField
                    label="Home — Private room"
                    value={s.privateRoomImage}
                    fallback="/images/private-rooms.webp"
                    onChange={(v) => update("privateRoomImage", v)}
                  />
                  <ImageField
                    label="Home — Open space"
                    value={s.openSpaceImage}
                    fallback="/images/open-space.webp"
                    onChange={(v) => update("openSpaceImage", v)}
                  />
                  <ImageField
                    label="Home — closing section background"
                    value={s.ctaImage}
                    fallback="/images/footer-bg.webp"
                    onChange={(v) => update("ctaImage", v)}
                  />
                  <ImageField
                    label="Home — poster (shown when the offer panel is off)"
                    value={s.posterUrl}
                    fallback="/images/poster.webp"
                    onChange={(v) => update("posterUrl", v)}
                  />
                </div>
                <label className="checkbox full">
                  <input
                    type="checkbox"
                    checked={s.promoEnabled}
                    onChange={(e) => update("promoEnabled", e.target.checked)}
                  />
                  Show the special-offer panel on the home page (prices come from
                  the rates below)
                </label>
                {field("promoRibbon", "Offer panel — ribbon text")}
                {field("promoTitle", "Offer panel — title")}
                {field("promoSubtitle", "Offer panel — subtitle")}
                {field("promoThanks", "Offer panel — bottom message")}
                <label className="full">
                  Food &amp; drinks menu (Pricing page). Lines starting with # are
                  headings; &quot;Item | $9&quot; adds a priced item; other lines are text.
                  <textarea
                    rows={8}
                    value={s.foodMenu}
                    onChange={(e) => update("foodMenu", e.target.value)}
                  />
                </label>
                <label className="checkbox full">
                  <input
                    type="checkbox"
                    checked={s.smsEnabled}
                    onChange={(e) => update("smsEnabled", e.target.checked)}
                  />
                  Text (SMS) notifications to customers and admin
                  {!features.smsConfigured && " — add FLOWROUTE_ACCESS_KEY, FLOWROUTE_SECRET_KEY and FLOWROUTE_FROM in Hostinger first"}
                </label>
                {field("smsAdminPhone", "Admin mobile for SMS alerts (e.g. 403-555-0100)", "tel")}
                <div className="full sms-test">
                  <label>
                    Send a test text to
                    <input
                      type="tel"
                      placeholder="403-555-0100"
                      value={smsTestTo}
                      onChange={(e) => setSmsTestTo(e.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    className="secondary"
                    disabled={smsTest.busy || smsTestTo.replace(/\D/g, "").length < 10}
                    onClick={sendTestSms}
                  >
                    {smsTest.busy ? "Sending…" : "Send test SMS"}
                  </button>
                  {smsTest.text && (
                    <p className={smsTest.ok ? "success" : "error"}>{smsTest.text}</p>
                  )}
                  <p className="muted">
                    Every text (sent or failed, with Flowroute&apos;s reply) is listed under
                    Activity.
                  </p>
                </div>
                <label className="checkbox full">
                  <input
                    type="checkbox"
                    checked={s.customerCancelEnabled}
                    onChange={(e) => update("customerCancelEnabled", e.target.checked)}
                  />
                  Let customers cancel their own booking online (when off, the Manage
                  Booking page asks them to contact you)
                </label>
                {field("heading", "Booking heading")}
                <label className="full">
                  Introduction
                  <textarea
                    value={s.intro}
                    onChange={(e) => update("intro", e.target.value)}
                  />
                </label>
              </div>
            </section>
            <section className="admin-panel">
              <h2>Website colours</h2>
              <p className="muted">
                Colours apply to the public booking and management pages. The
                accent colour is above.
              </p>
              <div className="form-grid">
                {Object.entries(s.colors).map(([key, value]) => (
                  <label key={key}>
                    {key.replace(/([A-Z])/g, " $1")}
                    <input
                      type="color"
                      value={value}
                      onChange={(e) =>
                        update("colors", { ...s.colors, [key]: e.target.value })
                      }
                    />
                  </label>
                ))}
              </div>
            </section>
            <section className="admin-panel">
              <h2>Website text & labels</h2>
              <p className="muted">
                Edit customer navigation, headings, form labels, buttons and
                booking messages here. These fields contain plain text. Prices,
                dates, availability and validation rules remain controlled by
                the booking system.
              </p>
              <label>
                Find a text field
                <input
                  type="search"
                  value={textQuery}
                  onChange={(e) => setTextQuery(e.target.value)}
                  placeholder="Search by label or text"
                />
              </label>
              <div className="form-grid" style={{ marginTop: 18 }}>
                {Object.entries(s.labels)
                  .filter(([key, value]) =>
                    `${key} ${value}`
                      .toLowerCase()
                      .includes(textQuery.toLowerCase()),
                  )
                  .map(([key, value]) => (
                    <label key={key}>
                      {key.replace(/([A-Z])/g, " $1")}
                      <textarea
                        value={value}
                        maxLength={2000}
                        rows={value.length > 90 ? 3 : 2}
                        onChange={(e) =>
                          update("labels", {
                            ...s.labels,
                            [key]: e.target.value,
                          })
                        }
                      />
                    </label>
                  ))}
              </div>
            </section>
            <section className="admin-panel">
              <h2>Hours, rates & booking rules</h2>
              <div className="form-grid">
                {field("openHour", "Opening hour (0–23)", "number")}
                {field("closeHour", "Closing hour Sun–Thu (1–24)", "number")}
                {field(
                  "weekendCloseHour",
                  "Closing hour Fri–Sat (1–24, 24 = midnight)",
                  "number",
                )}
                <label className="full">
                  Opening hours text (shown in footer)
                  <textarea
                    rows={2}
                    value={s.hours}
                    onChange={(e) => update("hours", e.target.value as never)}
                  />
                </label>
                {field("privateHourlyRate", "Private room hourly rate (per bay)", "number")}
                {field("hourlyRate", "Open space hourly rate (per bay)", "number")}
                {field("happyHourlyRate", "Special / happy hour rate (all bays)", "number")}
                {field("happyStart", "Special rate starts (hour, 0–23)", "number")}
                {field("happyEnd", "Special rate ends Mon–Thu (hour)", "number")}
                {field("happyWeekendEnd", "Special rate ends Fri–Sun (hour, 0 = none)", "number")}
                {field(
                  "cancellationHours",
                  "Cancellation notice (hours)",
                  "number",
                )}
                {field("advanceDays", "Booking window (days)", "number")}
                <label className="full">
                  Closed dates (one YYYY-MM-DD per line)
                  <textarea
                    rows={4}
                    value={s.closedDates.join("\n")}
                    onChange={(e) =>
                      update(
                        "closedDates",
                        e.target.value
                          .split("\n")
                          .map((x) => x.trim())
                          .filter(Boolean),
                      )
                    }
                  />
                </label>
              </div>
              <p className="muted" style={{ marginTop: 12 }}>
                Rates are per bay per hour. Each selectable tee time is 30
                minutes. Payments are collected at the venue. Changing hours or
                closing dates does not cancel existing reservations.
              </p>
            </section>
            <section className="admin-panel">
              <h2>Golf bays</h2>
              <p className="muted">
                Keep bay IDs stable so existing bookings retain their assigned
                bay. Disable bays to remove them from new bookings.
              </p>
              {s.bays.map((b, i) => (
                <div className="bay-row" key={b.id}>
                  <strong>#{b.id}</strong>
                  <label>
                    Name
                    <input
                      value={b.name}
                      onChange={(e) =>
                        update(
                          "bays",
                          s.bays.map((x, n) =>
                            n === i ? { ...x, name: e.target.value } : x,
                          ),
                        )
                      }
                    />
                  </label>
                  <label>
                    Type
                    <select
                      value={b.type}
                      onChange={(e) =>
                        update(
                          "bays",
                          s.bays.map((x, n) =>
                            n === i
                              ? {
                                  ...x,
                                  type: e.target.value as "private" | "open",
                                }
                              : x,
                          ),
                        )
                      }
                    >
                      <option value="private">Private</option>
                      <option value="open">Open</option>
                    </select>
                  </label>
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={b.rightHandOnly}
                      onChange={(e) =>
                        update(
                          "bays",
                          s.bays.map((x, n) =>
                            n === i
                              ? { ...x, rightHandOnly: e.target.checked }
                              : x,
                          ),
                        )
                      }
                    />
                    RH only
                  </label>
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={b.active}
                      onChange={(e) =>
                        update(
                          "bays",
                          s.bays.map((x, n) =>
                            n === i ? { ...x, active: e.target.checked } : x,
                          ),
                        )
                      }
                    />
                    Active
                  </label>
                </div>
              ))}
              <button
                className="secondary"
                type="button"
                onClick={() => {
                  const id = Math.max(...s.bays.map((b) => b.id)) + 1;
                  update("bays", [
                    ...s.bays,
                    {
                      id,
                      name: `Bay ${id}`,
                      type: "open",
                      active: true,
                      rightHandOnly: false,
                    },
                  ]);
                }}
              >
                Add bay
              </button>
            </section>
            <section className="admin-panel">
              <h2>Before you book cards</h2>
              {s.policies.map((p, i) => (
                <div className="form-grid" key={i} style={{ marginBottom: 20 }}>
                  <label>
                    Title
                    <input
                      value={p.title}
                      onChange={(e) =>
                        update(
                          "policies",
                          s.policies.map((x, n) =>
                            n === i ? { ...x, title: e.target.value } : x,
                          ),
                        )
                      }
                    />
                  </label>
                  <label>
                    Description
                    <textarea
                      value={p.body}
                      onChange={(e) =>
                        update(
                          "policies",
                          s.policies.map((x, n) =>
                            n === i ? { ...x, body: e.target.value } : x,
                          ),
                        )
                      }
                    />
                  </label>
                </div>
              ))}
              <p className="muted">
                Use {"{cancellationHours}"} in card text to insert your
                cancellation notice setting.
              </p>
            </section>
            <button disabled={busy}>
              {busy ? "Saving…" : "Save all settings"}
            </button>
          </form>
        )}
        {tab === "activity" && <ActivityPanel />}
        {tab === "users" && me && <UsersPanel me={me} />}
        {tab === "account" && me && <AccountPanel me={me} />}
        {tab === "payments" && (
          <PaymentsPanel
            s={s}
            onSaved={(paymentProvider, paymentMode) =>
              setS({ ...s, paymentProvider, paymentMode })
            }
          />
        )}
        {tab === "email" && (
          <section className="admin-panel">
            <h2>Booking email notifications</h2>
            <p>
              SMTP:{" "}
              <strong>
                {mail?.emailConfigured ? "Configured" : "Not configured"}
              </strong>
            </p>
            <p>
              Unsent messages: <strong>{mail?.pendingEmails ?? "—"}</strong>
            </p>
            <p>
              Customer confirmations, management links, cancellations,
              rescheduling, and new-booking admin notifications are queued for
              delivery. Failed messages are retained and retried up to five
              times.
            </p>
            <p className="muted">
              Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD and SMTP_FROM
              in Hostinger environment variables. Use a verified sender address.
              Configure the email retry cron described in the README.
            </p>
            <button
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const d = await api("admin/mail", "POST");
                  setMessage(
                    d.configured
                      ? `Sent ${d.sent} queued emails.`
                      : "Configure SMTP before sending.",
                  );
                  await load();
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Retry email delivery
            </button>
          </section>
        )}
      </main>
    </div>
  );
}
