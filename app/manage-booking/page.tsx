"use client";
import { useEffect, useState, type CSSProperties } from "react";
import { defaults, type Settings } from "@/lib/config";
import { api, money } from "@/lib/client";
import { siteTheme } from "@/lib/customization";
import {
  timeLabel,
  localNow,
  slotStart,
  slotPrice,
  closeHourFor,
  extensionSlots,
  type Slot,
} from "@/lib/slots";
import { SiteFooter, SlotPicker } from "../booking";
import { SiteNav } from "../site";
type Booking = {
  id: string;
  name: string;
  email: string;
  date: string;
  status: string;
  slots: Slot[];
  total: number;
  currency: string;
};
export default function Manage() {
  const [s, setS] = useState<Settings>(defaults);
  const [token, setToken] = useState("");
  const [b, setB] = useState<Booking | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState(localNow(defaults).toISODate()!);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [extendMinutes, setExtendMinutes] = useState(60);
  const [extendBay, setExtendBay] = useState(0);
  const [direction, setDirection] = useState<"before" | "after">("after");
  const [reserved, setReserved] = useState<Slot[]>([]);
  // Taken tee times on the booking's date, to show which options are free.
  useEffect(() => {
    if (!b) return;
    api(`availability?date=${b.date}`)
      .then((d) => setReserved(d.reserved || []))
      .catch(() => setReserved([]));
  }, [b]);
  /** Why adding time this way isn't possible, or null if it is. */
  function blocked(dir: "before" | "after"): string | null {
    if (!b) return null;
    const add = extensionSlots(b.slots, extendMinutes, dir, extendBay || undefined);
    const close = closeHourFor(b.date, s) * 60;
    if (dir === "before" && add.some((x) => x.minute < s.openHour * 60))
      return `We open at ${timeLabel(s.openHour * 60)}`;
    if (dir === "after" && add.some((x) => x.minute >= close))
      return `We close at ${timeLabel(close)}`;
    if (add.some((x) => slotStart(b.date, x.minute, s) <= localNow(s)))
      return "That time has already passed";
    if (add.some((x) => reserved.some((r) => r.bayId === x.bayId && r.minute === x.minute)))
      return `The bay is already booked ${dir === "before" ? "just before" : "right after"} your session`;
    return null;
  }
  /** "Bay 02: 9:00 PM – 10:00 PM" for each bay. */
  function ranges(list: Slot[]) {
    const byBay = new Map<number, number[]>();
    for (const x of list) byBay.set(x.bayId, [...(byBay.get(x.bayId) || []), x.minute]);
    return [...byBay.entries()]
      .sort((a, z) => a[0] - z[0])
      .map(
        ([bay, mins]) =>
          `${s.bays.find((y) => y.id === bay)?.name || `Bay ${bay}`}: ${timeLabel(Math.min(...mins))} – ${timeLabel(Math.max(...mins) + 30)}`,
      );
  }
  async function extend() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api("manage/extend", "POST", {
        token,
        minutes: extendMinutes,
        direction,
        ...(extendBay ? { bayId: extendBay } : {}),
      });
      setMessage(
        `Done — ${extendMinutes} minutes added ${direction === "before" ? "before" : "after"} your session. We've emailed you the updated times.`,
      );
      await load(token);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function load(t: string) {
    try {
      const d = await api(`manage?token=${encodeURIComponent(t)}`);
      setB(d.booking);
      setS(d.settings);
      setDate(d.booking.date);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("token") || "";
    setToken(t);
    if (t) load(t);
    else
      api("settings")
        .then((d) => setS(d.settings))
        .catch(() => {});
  }, []);
  async function request(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("manage/request", "POST", {
        email: new FormData(e.currentTarget).get("email"),
      });
      setMessage(s.labels.linksSent);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function change(action: string) {
    setBusy(true);
    setError("");
    try {
      await api(`manage/${action}`, "POST", {
        token,
        ...(action === "reschedule" ? { date, slots } : {}),
      });
      setMessage(
        action === "cancel"
          ? s.labels.cancelledMessage
          : s.labels.rescheduledMessage,
      );
      setEditing(false);
      setConfirmCancel(false);
      await load(token);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="public-site" style={siteTheme(s)}>
      <SiteNav s={s} alwaysSolid />
      <main className="manage-page">
        <a href="/book">{s.labels.backToBooking}</a>
        <h1 style={{ marginTop: 24 }}>{s.labels.manageHeading}</h1>
        {message && (
          <p className="success" role="status">
            {message}
          </p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {!token ? (
          <form className="card stack" onSubmit={request}>
            <h2>{s.labels.findHeading}</h2>
            <p>{s.labels.findDescription}</p>
            <label>
              {s.labels.emailLabel}
              <input name="email" type="email" autoComplete="email" required />
            </label>
            <button disabled={busy}>
              {busy ? s.labels.sending : s.labels.emailLinks}
            </button>
          </form>
        ) : !b ? (
          <p>{error ? s.labels.invalidLinkMessage : s.labels.loadingBooking}</p>
        ) : (
          <>
            <section className="card">
              <h2>
                {b.status === "cancelled"
                  ? s.labels.cancelledHeading
                  : s.labels.reservationHeading}
              </h2>
              <p>
                {s.labels.greeting} {b.name}
              </p>
              <p>
                {s.labels.referenceLabel}: {b.id}
              </p>
              <p>
                <strong>{b.date}</strong> · {s.timezone}
              </p>
              {b.slots.map((x) => (
                <p key={`${x.bayId}:${x.minute}`}>
                  {s.bays.find((y) => y.id === x.bayId)?.name ||
                    `Bay ${x.bayId}`}{" "}
                  · {timeLabel(x.minute)} – {timeLabel(x.minute + 30)}
                </p>
              ))}
              <p>
                <strong>{money(b.total, b.currency)}</strong> ·{" "}
                {s.labels.payAtVenue}
              </p>
              <p className="muted">
                {s.labels.changeNotice.replaceAll(
                  "{cancellationHours}",
                  String(s.cancellationHours),
                )}{" "}
                <a href={`mailto:${s.contactEmail}`}>{s.contactEmail}</a>
              </p>
              {b.status === "confirmed" && (
                <div className="actions">
                  <button
                    onClick={() => {
                      setEditing(!editing);
                      setConfirmCancel(false);
                    }}
                  >
                    {s.labels.rescheduleButton}
                  </button>
                  {s.customerCancelEnabled ? (
                    <button
                      className="secondary"
                      onClick={() => setConfirmCancel(true)}
                    >
                      {s.labels.cancelButton}
                    </button>
                  ) : (
                    <p className="muted manage-cancel-note">
                      Need to cancel? Please contact us
                      {s.phone ? (
                        <>
                          {" "}
                          at <a href={`tel:${s.phone.replace(/[^\d+]/g, "")}`}>{s.phone}</a>
                        </>
                      ) : null}
                      .
                    </p>
                  )}
                </div>
              )}
              {confirmCancel && (
                <div className="notice">
                  <p>{s.labels.cancelQuestion}</p>
                  <div className="actions">
                    <button disabled={busy} onClick={() => change("cancel")}>
                      {s.labels.confirmCancel}
                    </button>
                    <button
                      className="secondary"
                      onClick={() => setConfirmCancel(false)}
                    >
                      {s.labels.keepBooking}
                    </button>
                  </div>
                </div>
              )}
            </section>
            {b.status === "confirmed" && (
              <section className="card extend-card">
                {(() => {
                  const why = { before: blocked("before"), after: blocked("after") };
                  const added = extensionSlots(
                    b.slots,
                    extendMinutes,
                    direction,
                    extendBay || undefined,
                  );
                  const extra = added.reduce((sum, x) => sum + slotPrice(x, b.date, s), 0);
                  const after = [...b.slots, ...added];
                  const chosenBlocked = why[direction];
                  return (
                    <>
                      <h2>Add more time</h2>
                      <p className="muted">
                        Add time before or after your session on the same bay. Pay
                        the difference at the venue. Want a different time
                        altogether? Use <strong>{s.labels.rescheduleButton}</strong> above.
                      </p>
                      <div className="extend-choice" role="radiogroup" aria-label="When to add time">
                        {(["before", "after"] as const).map((dir) => (
                          <button
                            type="button"
                            key={dir}
                            role="radio"
                            aria-checked={direction === dir}
                            className={`extend-option${direction === dir ? " is-selected" : ""}`}
                            onClick={() => setDirection(dir)}
                          >
                            <strong>{dir === "before" ? "Start earlier" : "Stay later"}</strong>
                            <span>
                              {dir === "before"
                                ? "Add time before your session"
                                : "Add time after your session"}
                            </span>
                            {why[dir] && <em>Not available: {why[dir]}</em>}
                          </button>
                        ))}
                      </div>
                      <div className="extend-controls">
                        <label>
                          How much time
                          <select
                            value={extendMinutes}
                            onChange={(e) => setExtendMinutes(Number(e.target.value))}
                          >
                            <option value={30}>30 minutes</option>
                            <option value={60}>1 hour</option>
                            <option value={90}>1.5 hours</option>
                            <option value={120}>2 hours</option>
                          </select>
                        </label>
                        {new Set(b.slots.map((x) => x.bayId)).size > 1 && (
                          <label>
                            Bay
                            <select
                              value={extendBay}
                              onChange={(e) => setExtendBay(Number(e.target.value))}
                            >
                              <option value={0}>All my bays</option>
                              {[...new Set(b.slots.map((x) => x.bayId))].map((id) => (
                                <option key={id} value={id}>
                                  {s.bays.find((y) => y.id === id)?.name || `Bay ${id}`}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                      </div>
                      <div className="extend-preview">
                        <div>
                          <small>Current</small>
                          {ranges(b.slots).map((r) => (
                            <p key={r}>{r}</p>
                          ))}
                        </div>
                        <div>
                          <small>New</small>
                          {ranges(after).map((r) => (
                            <p key={r}>
                              <strong>{r}</strong>
                            </p>
                          ))}
                          <p className="muted">
                            +{money(extra, b.currency)} · pay at the venue
                          </p>
                        </div>
                      </div>
                      <button disabled={busy || !!chosenBlocked} onClick={extend}>
                        {busy
                          ? s.labels.saving
                          : chosenBlocked
                            ? "Not available"
                            : `${direction === "before" ? "Start" : "Stay"} ${extendMinutes} min ${direction === "before" ? "earlier" : "later"}`}
                      </button>
                    </>
                  );
                })()}
              </section>
            )}
            {editing && (
              <section>
                <h2>{s.labels.newTimesHeading}</h2>
                <p>{s.labels.rescheduleNotice}</p>
                <SlotPicker
                  s={s}
                  date={date}
                  setDate={setDate}
                  selected={slots}
                  setSelected={setSlots}
                />
                <div className="card">
                  <p>
                    {slots.length} {s.labels.selectedCount}
                  </p>
                  <button
                    disabled={busy || !slots.length}
                    onClick={() => change("reschedule")}
                  >
                    {busy ? s.labels.saving : s.labels.confirmNewTimes}
                  </button>
                </div>
              </section>
            )}
          </>
        )}
      </main>
      <SiteFooter s={s} />
    </div>
  );
}
