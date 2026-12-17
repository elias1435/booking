import { DateTime } from "luxon";
import type { Settings } from "./config";
export type Slot = { bayId: number; minute: number };
/** Closing hour for a date: Friday and Saturday use weekendCloseHour. */
export function closeHourFor(date: string, s: Settings) {
  const weekday = DateTime.fromISO(date, { zone: s.timezone }).weekday;
  return weekday === 5 || weekday === 6
    ? (s.weekendCloseHour ?? s.closeHour)
    : s.closeHour;
}
export function localNow(s: Settings) {
  return DateTime.now().setZone(s.timezone);
}
export function validateDate(date: string, s: Settings) {
  const d = DateTime.fromISO(date, { zone: s.timezone });
  const now = localNow(s);
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    d.isValid &&
    d.startOf("day") >= now.startOf("day") &&
    d.startOf("day") <= now.startOf("day").plus({ days: s.advanceDays }) &&
    !s.closedDates.includes(date)
  );
}
export function slotStart(date: string, minute: number, s: Settings) {
  return DateTime.fromISO(
    `${date}T${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`,
    { zone: s.timezone },
  );
}
/**
 * Discount ("happy hour") window: Monday–Thursday happyStart–happyEnd,
 * Friday–Sunday happyStart–happyWeekendEnd.
 */
export function isHappy(date: string, minute: number, s: Settings) {
  const weekday = DateTime.fromISO(date, { zone: s.timezone }).weekday;
  const end = weekday >= 5 ? (s.happyWeekendEnd ?? 0) : s.happyEnd;
  return minute >= s.happyStart * 60 && minute < end * 60;
}
/** Hourly rate for a bay at a time: private rooms and open space differ. */
export function hourlyRateFor(
  slot: Slot,
  date: string,
  s: Settings,
): number {
  if (isHappy(date, slot.minute, s)) return s.happyHourlyRate;
  const bay = s.bays.find((b) => b.id === slot.bayId);
  return bay?.type === "private"
    ? (s.privateHourlyRate ?? s.hourlyRate)
    : s.hourlyRate;
}
/** Price of one 30-minute tee time, in cents. */
export function slotPrice(slot: Slot, date: string, s: Settings) {
  return Math.round(hourlyRateFor(slot, date, s) * 50);
}
export function validateSlots(date: string, slots: Slot[], s: Settings) {
  return (
    validateDate(date, s) &&
    slots.length > 0 &&
    slots.length <= 48 &&
    new Set(slots.map((x) => `${x.bayId}:${x.minute}`)).size === slots.length &&
    slots.every(
      (x) =>
        s.bays.some((b) => b.id === x.bayId && b.active) &&
        Number.isInteger(x.minute) &&
        x.minute % 30 === 0 &&
        x.minute >= s.openHour * 60 &&
        x.minute < closeHourFor(date, s) * 60 &&
        slotStart(date, x.minute, s) > localNow(s),
    )
  );
}
export function timeLabel(minute: number) {
  return DateTime.fromObject({
    hour: Math.floor(minute / 60) % 24,
    minute: minute % 60,
  }).toFormat("h:mm a");
}

/**
 * Tee times to add when a customer adds more time to a booking.
 * "before" adds time ahead of the earliest tee time of each bay,
 * "after" adds time following the last one.
 */
export function extensionSlots(
  current: Slot[],
  minutes: number,
  direction: "before" | "after",
  bayId?: number,
): Slot[] {
  const bays = [...new Set(current.map((x) => x.bayId))].filter(
    (id) => !bayId || id === bayId,
  );
  const added: Slot[] = [];
  for (const bay of bays) {
    const mins = current.filter((x) => x.bayId === bay).map((x) => x.minute);
    if (direction === "after") {
      const end = Math.max(...mins);
      for (let m = end + 30; m <= end + minutes; m += 30)
        added.push({ bayId: bay, minute: m });
    } else {
      const start = Math.min(...mins);
      for (let m = start - minutes; m < start; m += 30)
        added.push({ bayId: bay, minute: m });
    }
  }
  return added;
}
