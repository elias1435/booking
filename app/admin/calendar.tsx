"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { DateTime } from "luxon";
import type { Settings } from "@/lib/config";
import { api, money } from "@/lib/client";
import { closeHourFor, localNow, timeLabel, type Slot } from "@/lib/slots";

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
export default function BookingCalendar({
  s,
  onChanged,
}: {
  s: Settings;
  onChanged?: () => void;
}) {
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
            gridTemplateRows: `48px repeat(${rows.length}, 28px)`,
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
                className={`cal__cell${m % 60 === 0 ? " is-hour" : ""}${m < open || m >= close ? " is-closed" : ""}`}
                style={{ gridRow: r + 2, gridColumn: i + 2 }}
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
                className={`cal__block${selected?.id === bl.booking.id ? " is-selected" : ""}${pending ? " is-pending" : ""}`}
                style={{
                  gridColumn: col + 2,
                  gridRow: `${rowOf(bl.start)} / ${rowOf(bl.end)}`,
                }}
                onClick={() => {
                  setSelected(bl.booking);
                  setConfirming(false);
                }}
              >
                <strong>{bl.booking.name}</strong>
                <span>
                  {timeLabel(bl.start)} – {timeLabel(bl.end)}
                </span>
                {bl.end - bl.start >= 60 && <span>{bl.booking.phone}</span>}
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
                marginTop: `${((nowMin % SLOT) / SLOT) * 28}px`,
              }}
              aria-hidden="true"
            />
          )}
        </div>
      </div>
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
            <dl className="cal-modal__list">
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
              {selected.status === "confirmed" &&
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
