"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DateTime } from "luxon";
import type { Settings } from "@/lib/config";
import { api, money } from "@/lib/client";
import { closeHourFor, localNow, timeLabel, slotPrice, type Slot } from "@/lib/slots";
import type { Permissions } from "@/lib/permissions";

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
};
type Block = { booking: Booking; bayId: number; start: number; end: number };

const SLOT = 30;
const ACTIVE = ["confirmed", "pending_payment"];

/** Day view: bays as columns, half-hours as rows, bookings as blocks. */
type Row = { bayId: number; start: number; end: number };

/** Booking slots grouped into one continuous range per bay. */
function toRows(slots: Slot[]): Row[] {
  const byBay = new Map<number, number[]>();
  for (const x of slots) byBay.set(x.bayId, [...(byBay.get(x.bayId) || []), x.minute]);
  return [...byBay.entries()]
    .sort((a, z) => a[0] - z[0])
    .map(([bayId, mins]) => ({
      bayId,
      start: Math.min(...mins),
      end: Math.max(...mins) + SLOT,
    }));
}
function toSlots(rows: Row[]): Slot[] {
  const out: Slot[] = [];
  for (const r of rows)
    for (let m = r.start; m < r.end; m += SLOT) out.push({ bayId: r.bayId, minute: m });
  return out;
}

export default function BookingCalendar({
  s,
  permissions,
  onChanged,
}: {
  s: Settings;
  permissions: Permissions;
  onChanged?: () => void;
}) {
  const [mode, setMode] = useState<"view" | "details" | "time">("view");
  const [form, setForm] = useState({ name: "", email: "", phone: "", notes: "" });
  const [editDate, setEditDate] = useState("");
  const [editRows, setEditRows] = useState<Row[]>([]);
  const [saving, setSaving] = useState(false);
  const canTime = permissions.changeTime || permissions.extend || permissions.reduce;
  // New phone / walk-in booking.
  const [newOpen, setNewOpen] = useState(false);
  const [newDate, setNewDate] = useState("");
  const [newRows, setNewRows] = useState<Row[]>([]);
  const [newForm, setNewForm] = useState({
    name: "",
    phone: "",
    email: "",
    notes: "",
    sendConfirmation: true,
  });
  const [newError, setNewError] = useState("");
  const [date, setDate] = useState(() => localNow(s).toISODate()!);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [selected, setSelected] = useState<Booking | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [refreshIn, setRefreshIn] = useState(60);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const d = await api(`admin/bookings?date=${date}`);
      setBookings(d.bookings);
      setRefreshIn(60);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [date]);

  useEffect(() => {
    load();
    setSelected(null);
    setConfirming(false);
  }, [load]);

  // Auto refresh every minute so new online bookings appear.
  useEffect(() => {
    const t = setInterval(() => {
      setRefreshIn((n) => {
        if (n <= 1) {
          load();
          return 60;
        }
        return n - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [load]);

  // Popup: close with Escape, stop the page scrolling behind it.
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSelected(null);
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [selected]);

  const bays = s.bays.filter((b) => b.active);
  const open = s.openHour * 60;
  const close = closeHourFor(date, s) * 60;

  const blocks = useMemo(() => {
    const out: Block[] = [];
    for (const b of bookings.filter((x) => ACTIVE.includes(x.status))) {
      const byBay = new Map<number, number[]>();
      for (const sl of b.slots) byBay.set(sl.bayId, [...(byBay.get(sl.bayId) || []), sl.minute]);
      for (const [bayId, mins] of byBay) {
        mins.sort((a, z) => a - z);
        let start = mins[0];
        let prev = mins[0];
        for (const m of [...mins.slice(1), Infinity]) {
          if (m !== prev + SLOT) {
            out.push({ booking: b, bayId, start, end: prev + SLOT });
            start = m;
          }
          prev = m;
        }
      }
    }
    return out;
  }, [bookings]);

  // Rows cover opening hours, stretched if a booking falls outside them.
  const first = Math.min(open, ...blocks.map((b) => b.start));
  const last = Math.max(close, ...blocks.map((b) => b.end));
  const rows: number[] = [];
  for (let m = first; m < last; m += SLOT) rows.push(m);
  const rowOf = (m: number) => (m - first) / SLOT + 2; // row 1 = header

  const day = DateTime.fromISO(date);
  const shift = (days: number) => setDate(day.plus({ days }).toISODate()!);
  const nowMin = (() => {
    const n = localNow(s);
    return n.toISODate() === date ? n.hour * 60 + n.minute : null;
  })();

  function startEdit(b: Booking, m: "details" | "time") {
    setError("");
    setConfirming(false);
    setForm({ name: b.name, email: b.email, phone: b.phone, notes: b.notes || "" });
    setEditDate(b.date);
    setEditRows(toRows(b.slots));
    setMode(m);
  }
  async function save(b: Booking) {
    setSaving(true);
    setError("");
    try {
      await api(
        "admin/bookings/update",
        "POST",
        mode === "details"
          ? { id: b.id, details: form }
          : { id: b.id, schedule: { date: editDate, slots: toSlots(editRows) } },
      );
      setMode("view");
      setSelected(null);
      await load();
      onChanged?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  /** Start/end choices for a bay row, limited by what this user may do. */
  function choices(row: Row, original: Row | undefined, which: "start" | "end") {
    const openM = s.openHour * 60;
    const closeM = closeHourFor(editDate || date, s) * 60;
    const out: number[] = [];
    const lo = which === "start" ? openM : row.start + SLOT;
    const hi = which === "start" ? row.end - SLOT : closeM;
    for (let m = lo; m <= hi; m += SLOT) {
      if (!permissions.changeTime && original) {
        const o = which === "start" ? original.start : original.end;
        const more = which === "start" ? m < o : m > o;
        const less = which === "start" ? m > o : m < o;
        if (more && !permissions.extend) continue;
        if (less && !permissions.reduce) continue;
      }
      out.push(m);
    }
    return out;
  }

  function openNew(bayId?: number, start?: number) {
    const firstBay = bayId ?? s.bays.find((b) => b.active)?.id ?? 1;
    const closeM = closeHourFor(date, s) * 60;
    let st = start ?? Math.max(s.openHour * 60, Math.ceil(((localNow(s).hour * 60 + localNow(s).minute) || 0) / SLOT) * SLOT);
    if (st < s.openHour * 60 || st >= closeM) st = s.openHour * 60;
    setNewDate(date);
    setNewRows([{ bayId: firstBay, start: st, end: Math.min(st + 60, closeM) }]);
    setNewForm({ name: "", phone: "", email: "", notes: "", sendConfirmation: true });
    setNewError("");
    setNewOpen(true);
  }
  async function createBooking() {
    setSaving(true);
    setNewError("");
    try {
      await api("admin/bookings/create", "POST", {
        date: newDate,
        slots: toSlots(newRows),
        ...newForm,
      });
      setNewOpen(false);
      if (newDate !== date) setDate(newDate);
      else await load();
      onChanged?.();
    } catch (e) {
      setNewError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  /** Taken tee times on the chosen date, to grey out choices. */
  const takenOn = (d: string) =>
    d === date
      ? new Set(
          bookings
            .filter((b) => ACTIVE.includes(b.status))
            .flatMap((b) => b.slots.map((x) => `${x.bayId}:${x.minute}`)),
        )
      : new Set<string>();

  async function cancel(b: Booking) {
    setError("");
    try {
      await api("admin/cancel", "POST", { id: b.id });
      setSelected(null);
      setConfirming(false);
      await load();
      onChanged?.();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const range = (b: Booking) => {
    const byBay = new Map<number, number[]>();
    for (const sl of b.slots) byBay.set(sl.bayId, [...(byBay.get(sl.bayId) || []), sl.minute]);
    return [...byBay.entries()]
      .sort((a, z) => a[0] - z[0])
      .map(
        ([bay, mins]) =>
          `${s.bays.find((y) => y.id === bay)?.name || `Bay ${bay}`}: ${timeLabel(Math.min(...mins))} – ${timeLabel(Math.max(...mins) + SLOT)}`,
      );
  };

  return (
    <section className="admin-panel cal">
      <div className="cal__bar">
        <div className="cal__nav">
          <button type="button" className="secondary" onClick={() => shift(-1)} aria-label="Previous day">
            ‹
          </button>
          <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          <button type="button" className="secondary" onClick={() => shift(1)} aria-label="Next day">
            ›
          </button>
          <button type="button" className="secondary" onClick={() => setDate(localNow(s).toISODate()!)}>
            Today
          </button>
          {permissions.create && (
            <button type="button" onClick={() => openNew()}>
              + New booking
            </button>
          )}
        </div>
        <div className="cal__meta">
          <strong>{day.toFormat("cccc, d LLLL yyyy")}</strong>
          <span className="muted">
            {bookings.filter((b) => b.status === "confirmed").length} bookings ·{" "}
            {loading ? "refreshing…" : `auto refresh in ${refreshIn}s`}
          </span>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="cal__scroll">
        <div
          className="cal__grid"
          style={{
            gridTemplateColumns: `72px repeat(${bays.length}, minmax(140px, 1fr))`,
            gridTemplateRows: `48px repeat(${rows.length}, 32px)`,
          }}
        >
          <div className="cal__corner">Time</div>
          {bays.map((b, i) => (
            <div key={b.id} className="cal__head" style={{ gridColumn: i + 2 }}>
              <strong>{b.name}</strong>
              <small>{b.type === "private" ? "Private room" : "Open space"}</small>
            </div>
          ))}
          {rows.map((m, r) => (
            <div
              key={m}
              className={`cal__time${m % 60 === 0 ? " is-hour" : ""}`}
              style={{ gridRow: r + 2, gridColumn: 1 }}
            >
              {m % 60 === 0 ? timeLabel(m) : ""}
            </div>
          ))}
          {rows.map((m, r) =>
            bays.map((b, i) => (
              <div
                key={`${m}-${b.id}`}
                className={`cal__cell${m % 60 === 0 ? " is-hour" : ""}${m < open || m >= close ? " is-closed" : ""}${permissions.create && m >= open && m < close ? " is-bookable" : ""}`}
                style={{ gridRow: r + 2, gridColumn: i + 2 }}
                onClick={
                  permissions.create && m >= open && m < close
                    ? () => openNew(b.id, m)
                    : undefined
                }
                title={permissions.create && m >= open && m < close ? `New booking: ${b.name} ${timeLabel(m)}` : undefined}
              />
            )),
          )}
          {blocks.map((bl) => {
            const col = bays.findIndex((b) => b.id === bl.bayId);
            if (col < 0) return null;
            const pending = bl.booking.status !== "confirmed";
            return (
              <button
                type="button"
                key={`${bl.booking.id}-${bl.bayId}-${bl.start}`}
                className={`cal__block${selected?.id === bl.booking.id ? " is-selected" : ""}${pending ? " is-pending" : ""}${bl.end - bl.start <= SLOT ? " is-short" : ""}`}
                style={{
                  gridColumn: col + 2,
                  gridRow: `${rowOf(bl.start)} / ${rowOf(bl.end)}`,
                }}
                onClick={() => {
                  setSelected(bl.booking);
                  setConfirming(false);
                  setMode("view");
                  setError("");
                }}
              >
                <strong title={bl.booking.name}>{bl.booking.name}</strong>
                <span>
                  {timeLabel(bl.start)} – {timeLabel(bl.end)}
                </span>
                {bl.end - bl.start >= 90 && <span>{bl.booking.phone}</span>}
                {pending && <em>Awaiting payment</em>}
              </button>
            );
          })}
          {nowMin !== null && nowMin >= first && nowMin < last && (
            <div
              className="cal__now"
              style={{
                gridColumn: `2 / ${bays.length + 2}`,
                gridRow: rowOf(Math.floor(nowMin / SLOT) * SLOT),
                marginTop: `${((nowMin % SLOT) / SLOT) * 32}px`,
              }}
              aria-hidden="true"
            />
          )}
        </div>
      </div>
      {newOpen && (
        <div
          className="cal-modal"
          role="presentation"
          onClick={(e) => e.target === e.currentTarget && setNewOpen(false)}
        >
          <div className="cal-modal__box" role="dialog" aria-modal="true" aria-labelledby="cal-new-title">
            <button
              type="button"
              className="cal-modal__close"
              aria-label="Close"
              onClick={() => setNewOpen(false)}
            >
              ×
            </button>
            <h3 id="cal-new-title">New booking</h3>
            {(() => {
              const taken = takenOn(newDate);
              const closeM = closeHourFor(newDate || date, s) * 60;
              const times: number[] = [];
              for (let m = s.openHour * 60; m <= closeM; m += SLOT) times.push(m);
              const total = toSlots(newRows).reduce(
                (sum, x) => sum + slotPrice(x, newDate || date, s),
                0,
              );
              const clash = toSlots(newRows).some((x) => taken.has(`${x.bayId}:${x.minute}`));
              const setRow = (i: number, patch: Partial<Row>) =>
                setNewRows(newRows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
              return (
                <div className="cal-edit">
                  <label>
                    Date
                    <input
                      type="date"
                      value={newDate}
                      onChange={(e) => e.target.value && setNewDate(e.target.value)}
                    />
                  </label>
                  {newRows.map((row, i) => (
                    <div key={i} className="cal-edit__row">
                      <label>
                        Bay
                        <select value={row.bayId} onChange={(e) => setRow(i, { bayId: Number(e.target.value) })}>
                          {s.bays
                            .filter((b) => b.active)
                            .map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.name}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label>
                        Start
                        <select
                          value={row.start}
                          onChange={(e) => {
                            const st = Number(e.target.value);
                            setRow(i, { start: st, end: Math.max(row.end, st + SLOT) });
                          }}
                        >
                          {times.filter((m) => m < closeM).map((m) => (
                            <option key={m} value={m}>
                              {timeLabel(m)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        End
                        <select value={row.end} onChange={(e) => setRow(i, { end: Number(e.target.value) })}>
                          {times.filter((m) => m > row.start).map((m) => (
                            <option key={m} value={m}>
                              {timeLabel(m)}
                            </option>
                          ))}
                        </select>
                      </label>
                      {newRows.length > 1 && (
                        <button
                          type="button"
                          className="secondary cal-edit__remove"
                          onClick={() => setNewRows(newRows.filter((_, j) => j !== i))}
                        >
                          Remove bay
                        </button>
                      )}
                    </div>
                  ))}
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      const used = new Set(newRows.map((r) => r.bayId));
                      const next = s.bays.find((b) => b.active && !used.has(b.id));
                      if (next) setNewRows([...newRows, { ...newRows[0], bayId: next.id }]);
                    }}
                  >
                    + Add another bay
                  </button>
                  {clash && <p className="error">Some of these times are already booked.</p>}
                  <label>
                    Customer name
                    <input
                      value={newForm.name}
                      onChange={(e) => setNewForm({ ...newForm, name: e.target.value })}
                    />
                  </label>
                  <label>
                    Phone
                    <input
                      type="tel"
                      value={newForm.phone}
                      onChange={(e) => setNewForm({ ...newForm, phone: e.target.value })}
                    />
                  </label>
                  <label>
                    Email (optional)
                    <input
                      type="email"
                      value={newForm.email}
                      onChange={(e) => setNewForm({ ...newForm, email: e.target.value })}
                    />
                  </label>
                  <label>
                    Notes
                    <textarea
                      rows={2}
                      value={newForm.notes}
                      onChange={(e) => setNewForm({ ...newForm, notes: e.target.value })}
                    />
                  </label>
                  <label className="checkbox cal-edit__check">
                    <input
                      type="checkbox"
                      checked={newForm.sendConfirmation}
                      onChange={(e) => setNewForm({ ...newForm, sendConfirmation: e.target.checked })}
                    />
                    Send the customer a confirmation (email, and text if enabled)
                  </label>
                  <p className="muted">
                    Total: <strong>{money(total, s.currency)}</strong> · pay at the venue
                  </p>
                  {newError && <p className="error">{newError}</p>}
                  <div className="cal-modal__actions">
                    <button
                      type="button"
                      disabled={saving || clash || newForm.name.trim().length < 2 || newForm.phone.trim().length < 5}
                      onClick={createBooking}
                    >
                      {saving ? "Saving…" : "Create booking"}
                    </button>
                    <button type="button" className="secondary" onClick={() => setNewOpen(false)}>
                      Cancel
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}
      {selected && (
        <div
          className="cal-modal"
          role="presentation"
          onClick={(e) => e.target === e.currentTarget && setSelected(null)}
        >
          <div
            className="cal-modal__box"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cal-modal-title"
          >
            <button
              type="button"
              className="cal-modal__close"
              aria-label="Close"
              onClick={() => setSelected(null)}
            >
              ×
            </button>
            <p className="cal-modal__status" data-status={selected.status}>
              {selected.status.replace("_", " ")}
            </p>
            <h3 id="cal-modal-title">{selected.name}</h3>
            {mode === "details" && (
              <div className="cal-edit">
                <label>
                  Name
                  <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </label>
                <label>
                  Phone
                  <input
                    type="tel"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  />
                </label>
                <label>
                  Email
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                  />
                </label>
                <label>
                  Notes
                  <textarea
                    rows={3}
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  />
                </label>
              </div>
            )}
            {mode === "time" &&
              (() => {
                const originals = toRows(selected.slots);
                const newTotal = toSlots(editRows).reduce(
                  (sum, x) => sum + slotPrice(x, editDate, s),
                  0,
                );
                const setRow = (i: number, patch: Partial<Row>) =>
                  setEditRows(editRows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
                return (
                  <div className="cal-edit">
                    <label>
                      Date
                      <input
                        type="date"
                        value={editDate}
                        disabled={!permissions.changeTime}
                        onChange={(e) => e.target.value && setEditDate(e.target.value)}
                      />
                    </label>
                    {editRows.map((row, i) => {
                      const original = originals.find((o) => o.bayId === row.bayId);
                      return (
                        <div key={i} className="cal-edit__row">
                          <label>
                            Bay
                            <select
                              value={row.bayId}
                              disabled={!permissions.changeTime}
                              onChange={(e) => setRow(i, { bayId: Number(e.target.value) })}
                            >
                              {s.bays
                                .filter((b) => b.active)
                                .map((b) => (
                                  <option key={b.id} value={b.id}>
                                    {b.name}
                                  </option>
                                ))}
                            </select>
                          </label>
                          <label>
                            Start
                            <select
                              value={row.start}
                              onChange={(e) => setRow(i, { start: Number(e.target.value) })}
                            >
                              {choices(row, original, "start").map((m) => (
                                <option key={m} value={m}>
                                  {timeLabel(m)}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label>
                            End
                            <select
                              value={row.end}
                              onChange={(e) => setRow(i, { end: Number(e.target.value) })}
                            >
                              {choices(row, original, "end").map((m) => (
                                <option key={m} value={m}>
                                  {timeLabel(m)}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                      );
                    })}
                    <p className="muted">
                      New total: <strong>{money(newTotal, selected.currency)}</strong>. The
                      customer gets an email with the new times.
                    </p>
                  </div>
                );
              })()}
            <dl className="cal-modal__list" hidden={mode !== "view"}>
              <dt>Phone</dt>
              <dd>
                <a href={`tel:${selected.phone}`}>{selected.phone}</a>
              </dd>
              <dt>Email</dt>
              <dd>
                <a href={`mailto:${selected.email}`}>{selected.email}</a>
              </dd>
              <dt>Date</dt>
              <dd>{DateTime.fromISO(selected.date).toFormat("ccc, d LLL yyyy")}</dd>
              <dt>Times</dt>
              <dd>
                {range(selected).map((r) => (
                  <span key={r} className="cal-modal__range">
                    {r}
                  </span>
                ))}
              </dd>
              <dt>Total</dt>
              <dd>{money(selected.total, selected.currency)}</dd>
              {selected.notes && (
                <>
                  <dt>Notes</dt>
                  <dd>{selected.notes}</dd>
                </>
              )}
              <dt>Reference</dt>
              <dd className="cal-modal__ref">{selected.id}</dd>
            </dl>
            {error && <p className="error">{error}</p>}
            <div className="cal-modal__actions">
              {mode !== "view" && (
                <>
                  <button type="button" disabled={saving} onClick={() => save(selected)}>
                    {saving ? "Saving…" : "Save changes"}
                  </button>
                  <button type="button" className="secondary" onClick={() => setMode("view")}>
                    Back
                  </button>
                </>
              )}
              {mode === "view" && selected.status === "confirmed" && permissions.editDetails && (
                <button type="button" onClick={() => startEdit(selected, "details")}>
                  Edit details
                </button>
              )}
              {mode === "view" && selected.status === "confirmed" && canTime && (
                <button type="button" onClick={() => startEdit(selected, "time")}>
                  Change times
                </button>
              )}
              {mode === "view" &&
                selected.status === "confirmed" &&
                permissions.cancel &&
                (confirming ? (
                  <>
                    <button type="button" onClick={() => cancel(selected)}>
                      Yes, cancel booking
                    </button>
                    <button type="button" className="secondary" onClick={() => setConfirming(false)}>
                      Keep it
                    </button>
                  </>
                ) : (
                  <button type="button" className="secondary" onClick={() => setConfirming(true)}>
                    Cancel booking
                  </button>
                ))}
              <button type="button" className="secondary" onClick={() => setSelected(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
