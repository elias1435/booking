"use client";
import { useEffect, useState, type CSSProperties } from "react";
import { DateTime } from "luxon";
import { defaults, type Settings } from "@/lib/config";
import {
  slotPrice,
  isHappy,
  timeLabel,
  localNow,
  slotStart,
  closeHourFor,
  type Slot,
} from "@/lib/slots";
import { api, money } from "@/lib/client";
import { siteTheme } from "@/lib/customization";
import { SiteNav, allNavLinks } from "./site";
export function SiteHeader({ s }: { s: Settings }) {
  return (
    <>
      <SiteNav s={s} active="/book" />
      <div
        className="hero"
        style={{
          backgroundImage: `linear-gradient(180deg,rgba(0,0,0,.55) 0%,rgba(0,0,0,.35) 45%,rgba(0,0,0,.7) 100%),url("${s.heroUrl || "/images/hero.jpg"}")`,
        }}
      >
        <div className="hero-text">
          <p className="hero-eyebrow">{s.labels.heroTitle}</p>
          <h1>{s.businessName}</h1>
        </div>
      </div>
    </>
  );
}
export function SiteFooter({ s }: { s: Settings }) {
  return (
    <footer>
      <div>
        <h3>{s.businessName}</h3>
        {s.address && (
          <a
            href={`https://maps.google.com/?q=${encodeURIComponent(s.address)}`}
            target="_blank"
            rel="noreferrer"
          >
            {s.address}
          </a>
        )}
        {s.phone && (
          <a href={`tel:${s.phone.replace(/[^\d+]/g, "")}`}>{s.phone}</a>
        )}
        {s.contactEmail && (
          <a href={`mailto:${s.contactEmail}`}>{s.contactEmail}</a>
        )}
      </div>
      {s.hours && (
        <div>
          <h3>Hours</h3>
          <p>{s.hours}</p>
        </div>
      )}
      <div>
        <h3>{s.labels.menuTitle}</h3>
        {allNavLinks.map((l) => (
          <a key={l.href} href={l.href}>
            {l.label}
          </a>
        ))}
        <a href="/manage-booking">{s.labels.manageLink}</a>
      </div>
      <p className="copyright">
        © {new Date().getFullYear()} {s.businessName}
      </p>
    </footer>
  );
}
export function SlotPicker({
  s,
  date,
  setDate,
  selected,
  setSelected,
}: {
  s: Settings;
  date: string;
  setDate: (d: string) => void;
  selected: Slot[];
  setSelected: (v: Slot[]) => void;
}) {
  const [refresh, setRefresh] = useState(0);
  const [filter, setFilter] = useState("all");
  const [reserved, setReserved] = useState<Slot[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    let live = true;
    setLoading(true);
    setError("");
    setSelected([]);
    api(`availability?date=${date}`)
      .then((d) => {
        if (live) {
          setReserved(d.reserved);
          setClosed(!!d.closed);
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [date, refresh]); // Selection resets when the viewed day changes.
  const bays = s.bays.filter(
    (b) => b.active && (filter === "all" || b.type === filter),
  );
  const today = localNow(s).toISODate()!;
  function shift(n: number) {
    setDate(DateTime.fromISO(date).plus({ days: n }).toISODate()!);
  }
  return (
    <>
      <div className="toolbar">
        <div className="date-controls">
          <button
            onClick={() => shift(-1)}
            disabled={date <= today}
            aria-label="Previous day"
          >
            {s.labels.previousDay}
          </button>
          <label>
            {s.labels.dateLabel}
            <input
              type="date"
              value={date}
              min={today}
              max={localNow(s).plus({ days: s.advanceDays }).toISODate()!}
              onChange={(e) => e.target.value && setDate(e.target.value)}
            />
          </label>
          <button
            onClick={() => shift(1)}
            disabled={
              date >= localNow(s).plus({ days: s.advanceDays }).toISODate()!
            }
            aria-label="Next day"
          >
            {s.labels.nextDay}
          </button>
        </div>
        <div className="filters" role="group" aria-label="Bay type">
          {["all", "private", "open"].map((f) => (
            <button
              type="button"
              key={f}
              aria-pressed={f === filter}
              className={filter === f ? "active" : ""}
              onClick={() => setFilter(f)}
            >
              {f === "all"
                ? s.labels.allBays
                : f === "private"
                  ? s.labels.privateLabel
                  : s.labels.openLabel}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setRefresh(refresh + 1)}
            aria-label="Refresh availability"
          >
            {s.labels.refresh}
          </button>
        </div>
      </div>
      <div className="grid-meta">
        <strong>
          {DateTime.fromISO(date).toLocaleString(DateTime.DATE_HUGE)}
        </strong>
        <div className="legend">
          {[
            s.labels.openLabel,
            s.labels.happyHour,
            s.labels.selectedLabel,
            s.labels.bookedLabel,
            s.labels.closedLabel,
          ].map((t, i) => (
            <span key={t}>
              <i className={`legend-${i}`} />
              {t}
            </span>
          ))}
        </div>
      </div>
      {error ? (
        <p role="alert" className="error">
          {error}{" "}
          <button onClick={() => setRefresh(refresh + 1)}>
            {s.labels.retryAvailability}
          </button>
        </p>
      ) : null}
      {loading ? (
        <p className="notice" role="status">
          {s.labels.loadingTimes}
        </p>
      ) : null}
      {closed ? (
        <p className="notice">{s.labels.closedMessage}</p>
      ) : (
        <div className="grid-scroll" aria-busy={loading}>
          <table className="timetable">
            <thead>
              <tr>
                <th scope="col">{s.labels.timeLabel}</th>
                {bays.map((b) => (
                  <th scope="col" key={b.id}>
                    {b.name}
                    <small>
                      {b.type === "private"
                        ? s.labels.privateLabel
                        : s.labels.openLabel}
                    </small>
                    {b.rightHandOnly && (
                      <small className="rh">{s.labels.rightHandLabel}</small>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from(
                { length: closeHourFor(date, s) - s.openHour },
                (_, i) => s.openHour + i,
              ).map((hour) => (
                <tr key={hour}>
                  <th scope="row">{timeLabel(hour * 60)}</th>
                  {bays.map((b) => (
                    <td key={b.id}>
                      {[0, 30].map((offset) => {
                        const minute = hour * 60 + offset;
                        const booked = reserved.some(
                          (x) => x.bayId === b.id && x.minute === minute,
                        );
                        const past = slotStart(date, minute, s) <= localNow(s);
                        const chosen = selected.some(
                          (x) => x.bayId === b.id && x.minute === minute,
                        );
                        const happy = isHappy(date, minute, s);
                        const price = slotPrice({ bayId: b.id, minute }, date, s);
                        return (
                          <button
                            type="button"
                            key={minute}
                            disabled={loading || !!error || booked || past}
                            aria-pressed={chosen}
                            aria-label={`${b.name}, ${timeLabel(minute)}, ${booked ? s.labels.bookedLabel : past ? s.labels.closedLabel : money(price, s.currency)}`}
                            className={`slot ${chosen ? "selected" : booked ? "booked" : past ? "closed" : happy ? "happy" : "available"}`}
                            onClick={() =>
                              setSelected(
                                chosen
                                  ? selected.filter(
                                      (x) =>
                                        x.bayId !== b.id || x.minute !== minute,
                                    )
                                  : [...selected, { bayId: b.id, minute }],
                              )
                            }
                          >
                            <b>{timeLabel(minute).replace(/ [AP]M/, "")}</b>
                            <span>
                              {booked
                                ? s.labels.bookedLabel
                                : past
                                  ? s.labels.closedLabel
                                  : `${money(price, s.currency)}${happy ? " HH" : ""}`}
                            </span>
                          </button>
                        );
                      })}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
/** Dark palette used only on the Book a Bay page. */
const darkColors: Record<string, string> = {
  text: "#f2f3f5",
  muted: "#a4a8ad",
  background: "#161719",
  panel: "#1e2023",
  card: "#25272b",
  border: "#34373c",
  available: "#25272b",
  availableText: "#ffffff",
  availableBorder: "#3a3d42",
  happy: "#2a2822",
  happyText: "#ffffff",
  happyBorder: "#7a6a3a",
  booked: "#1c1d20",
  bookedText: "#7d8187",
  closed: "#1c1d20",
  closedText: "#5f6368",
  success: "#16301f",
  successText: "#8fe0a9",
  notice: "#2e2a1a",
  noticeText: "#f1d98a",
  error: "#3a1a1f",
  errorText: "#ff9aa8",
};

export default function Booking({ dark = false }: { dark?: boolean }) {
  const [s, setS] = useState(defaults);
  const [date, setDate] = useState(localNow(defaults).toISODate()!);
  const [selected, setSelected] = useState<Slot[]>([]);
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{
    id: string;
    token: string | null;
    total: number;
    currency: string;
    paid?: boolean;
  } | null>(null);
  const [confirming, setConfirming] = useState(false);
  // Returning from Stripe / PayPal checkout.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const payment = q.get("payment");
    const booking = q.get("booking");
    if (!payment || !booking) return;
    const clean = () =>
      window.history.replaceState(null, "", window.location.pathname + "#book");
    if (payment === "cancelled") {
      api("payments/cancel", "POST", { booking }).catch(() => {});
      setError("Payment was cancelled. Your selected times were released.");
      clean();
      return;
    }
    const ref = payment === "stripe" ? q.get("session_id") : q.get("token");
    if (!ref) return;
    setConfirming(true);
    api("payments/confirm", "POST", { booking, provider: payment, ref })
      .then((d) => setResult(d))
      .catch((e) => setError((e as Error).message))
      .finally(() => {
        setConfirming(false);
        clean();
        document.getElementById("book")?.scrollIntoView();
      });
  }, []);
  const payOnline = s.paymentProvider === "stripe" || s.paymentProvider === "paypal";
  useEffect(() => {
    api("settings")
      .then((d) => {
        setS(d.settings);
        setPreview(!d.databaseReady);
        setDate(localNow(d.settings).toISODate()!);
      })
      .catch((e) => setError(e.message));
  }, []);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setBusy(true);
    const f = new FormData(e.currentTarget);
    try {
      const data = await api("bookings", "POST", {
        date,
        slots: selected,
        name: f.get("name"),
        email: f.get("email"),
        phone: f.get("phone"),
        notes: f.get("notes"),
        website: f.get("website"),
        accepted: f.get("accepted") === "on",
      });
      if (data.paymentUrl) {
        window.location.href = data.paymentUrl;
        return;
      }
      setResult(data);
      setSelected([]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const total = selected.reduce((sum, x) => sum + slotPrice(x, date, s), 0);
  return (
    <div
      className={`public-site${dark ? " book-dark" : ""}`}
      style={siteTheme(dark ? { ...s, colors: { ...s.colors, ...darkColors } } : s)}
    >
      <SiteHeader s={s} />
      <main>
        <section className="policy-panel">
          <p className="eyebrow">{s.labels.important}</p>
          <h2>{s.labels.beforeHeading}</h2>
          <div className="policy-grid">
            {s.policies.map((p, i) => (
              <article key={i}>
                <div className="policy-icon">{["▣", "♧", "◈", "☛"][i % 4]}</div>
                <h3>{p.title}</h3>
                <p>
                  {p.body.replaceAll(
                    "{cancellationHours}",
                    String(s.cancellationHours),
                  )}
                </p>
              </article>
            ))}
          </div>
        </section>
        <section id="book" className="booking-section">
          <p className="eyebrow">{s.labels.bookingEyebrow}</p>
          <h2>{s.heading}</h2>
          <p className="intro" id="rates">
            {s.intro}
          </p>
          {!result && (
            <p className="manage-link">
              {s.labels.alreadyBooked}{" "}
              <a href="/manage-booking">{s.labels.manageEmail}</a>
            </p>
          )}
          {preview && <p className="notice">{s.labels.previewMessage}</p>}
          {confirming && (
            <p className="notice" role="status">
              Confirming your payment…
            </p>
          )}
          {result ? (
            <div className="success" role="status">
              <span className="success-icon">✓</span>
              <h2>{s.labels.successHeading}</h2>
              <p>{s.labels.successMessage}</p>
              <p>
                {s.labels.referenceLabel}: <strong>{result.id}</strong>
              </p>
              <p>
                {money(result.total, result.currency)} ·{" "}
                {result.paid ? "Paid online" : s.labels.payAtVenue}
              </p>
              {result.token ? (
                <a
                  className="button"
                  href={`/manage-booking?token=${result.token}`}
                >
                  {s.labels.manageButton}
                </a>
              ) : (
                <p className="muted">
                  Check your email for the link to manage this booking.
                </p>
              )}
              <button className="secondary" onClick={() => setResult(null)}>
                {s.labels.anotherBooking}
              </button>
            </div>
          ) : (
            <>
              <SlotPicker
                s={s}
                date={date}
                setDate={setDate}
                selected={selected}
                setSelected={setSelected}
              />
              <div className="checkout">
                <div className="selection-summary">
                  {selected.length ? (
                    <>
                      <h3>{s.labels.selectionHeading}</h3>
                      <p>
                        {DateTime.fromISO(date).toFormat("cccc, LLLL d, yyyy")}{" "}
                        · {s.timezone}
                      </p>
                      <ul>
                        {[...selected]
                          .sort(
                            (a, b) => a.bayId - b.bayId || a.minute - b.minute,
                          )
                          .map((x) => (
                            <li key={`${x.bayId}:${x.minute}`}>
                              <span>
                                <strong>
                                  {s.bays.find((b) => b.id === x.bayId)?.name}
                                </strong>
                                <br />
                                {timeLabel(x.minute)} –{" "}
                                {timeLabel(x.minute + 30)}
                              </span>
                              <span>
                                {money(slotPrice(x, date, s), s.currency)}{" "}
                                <button
                                  aria-label={`Remove ${timeLabel(x.minute)}`}
                                  className="remove"
                                  onClick={() =>
                                    setSelected(selected.filter((y) => y !== x))
                                  }
                                >
                                  ×
                                </button>
                              </span>
                            </li>
                          ))}
                      </ul>
                      <div className="total">
                        <strong>{s.labels.totalLabel}</strong>
                        <strong>{money(total, s.currency)}</strong>
                      </div>
                      <p className="muted">
                        {payOnline
                          ? `Pay online with ${s.paymentProvider === "stripe" ? "card" : "PayPal"}`
                          : s.labels.payAtVenue}{" "}
                        · {selected.length * 30} {s.labels.minutesTotal}
                      </p>
                    </>
                  ) : (
                    <p>{s.labels.emptySelection}</p>
                  )}
                </div>
                <form onSubmit={submit} className="booking-form">
                  <label>
                    {s.labels.nameLabel}
                    <input
                      name="name"
                      autoComplete="name"
                      required
                      minLength={2}
                      maxLength={120}
                    />
                  </label>
                  <label>
                    {s.labels.emailLabel}
                    <input
                      name="email"
                      type="email"
                      autoComplete="email"
                      required
                      maxLength={254}
                    />
                  </label>
                  <label className="full">
                    {s.labels.phoneLabel}
                    <input
                      name="phone"
                      type="tel"
                      autoComplete="tel"
                      required
                      minLength={5}
                      maxLength={60}
                    />
                  </label>
                  <label className="full">
                    {s.labels.notesLabel}
                    <textarea name="notes" maxLength={2000} rows={3} />
                  </label>
                  <label className="honeypot" aria-hidden="true">
                    Website
                    <input name="website" tabIndex={-1} autoComplete="off" />
                  </label>
                  <label className="checkbox full">
                    <input type="checkbox" name="accepted" required />
                    {s.labels.consent}
                  </label>
                  {error && (
                    <p className="error full" role="alert">
                      {error}
                    </p>
                  )}
                  <button
                    className="full"
                    disabled={!selected.length || busy || preview}
                  >
                    {busy
                      ? s.labels.confirming
                      : payOnline
                        ? `Continue to payment · ${money(total, s.currency)}`
                        : s.labels.submitBooking}
                  </button>
                  <p className="full muted">{s.labels.emailNotice}</p>
                </form>
              </div>
            </>
          )}
        </section>
      </main>
      <SiteFooter s={s} />
    </div>
  );
}
