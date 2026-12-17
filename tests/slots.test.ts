import { test } from "node:test";
import assert from "node:assert/strict";
import { defaults, settingsSchema } from "../lib/config";
import {
  slotPrice,
  validateSlots,
  validateDate,
  localNow,
  slotStart,
  extensionSlots,
} from "../lib/slots";
const future = localNow(defaults).plus({ days: 2 }).toISODate()!;
test("special, private-room and open-space half-hour rates use integer cents", () => {
  const monday = "2030-01-07"; // Mon–Thu special 9–17
  const saturday = "2030-01-12"; // Fri–Sun special until 11
  // Special rate $35/hr → $17.50 per tee time on every bay
  assert.equal(slotPrice({ bayId: 1, minute: 12 * 60 }, monday, defaults), 1750);
  assert.equal(slotPrice({ bayId: 4, minute: 10 * 60 }, saturday, defaults), 1750);
  // Private room (bays 1–3) $50/hr, open space (bays 4–5) $40/hr
  assert.equal(slotPrice({ bayId: 1, minute: 18 * 60 }, monday, defaults), 2500);
  assert.equal(slotPrice({ bayId: 5, minute: 18 * 60 }, monday, defaults), 2000);
  assert.equal(slotPrice({ bayId: 2, minute: 12 * 60 }, saturday, defaults), 2500);
});
test("valid future multi-bay slots are accepted", () =>
  assert.equal(
    validateSlots(
      future,
      [
        { bayId: 1, minute: 600 },
        { bayId: 2, minute: 630 },
      ],
      defaults,
    ),
    true,
  ));
test("duplicates, missing bays, disabled bays and invalid intervals are rejected", () => {
  assert.equal(
    validateSlots(
      future,
      [
        { bayId: 1, minute: 600 },
        { bayId: 1, minute: 600 },
      ],
      defaults,
    ),
    false,
  );
  assert.equal(
    validateSlots(future, [{ bayId: 99, minute: 600 }], defaults),
    false,
  );
  assert.equal(
    validateSlots(future, [{ bayId: 1, minute: 615 }], defaults),
    false,
  );
  assert.equal(
    validateSlots(future, [{ bayId: 1, minute: 1440 }], defaults),
    false,
  );
  assert.equal(
    validateSlots(future, [{ bayId: 1, minute: 600 }], {
      ...defaults,
      bays: defaults.bays.map((b) => ({ ...b, active: false })),
    }),
    false,
  );
});
test("past dates, closures, malformed and out-of-window dates are rejected", () => {
  assert.equal(validateDate("2020-01-01", defaults), false);
  assert.equal(validateDate("2026-02-30", defaults), false);
  assert.equal(
    validateDate(future, { ...defaults, closedDates: [future] }),
    false,
  );
  assert.equal(
    validateDate(localNow(defaults).plus({ days: 61 }).toISODate()!, defaults),
    false,
  );
});
test("venue timezone determines appointment instants", () => {
  const s = { ...defaults, timezone: "Asia/Dhaka" };
  assert.equal(
    slotStart("2027-01-01", 600, s).toUTC().toISO(),
    "2027-01-01T04:00:00.000Z",
  );
});
test("settings reject invalid timezone, hours and duplicate IDs", () => {
  assert.equal(
    settingsSchema.safeParse({ ...defaults, timezone: "bad/zone" }).success,
    false,
  );
  assert.equal(
    settingsSchema.safeParse({ ...defaults, closeHour: 9 }).success,
    false,
  );
  assert.equal(
    settingsSchema.safeParse({
      ...defaults,
      bays: [defaults.bays[0], defaults.bays[0]],
    }).success,
    false,
  );
});
test("daylight saving changes keep local booking hours stable", () => {
  assert.equal(
    slotStart("2027-03-14", 600, defaults).toFormat("HH:mm"),
    "10:00",
  );
  assert.equal(
    slotStart("2027-11-07", 600, defaults).toFormat("HH:mm"),
    "10:00",
  );
});
test("add-time slots go before the first or after the last tee time of each bay", () => {
  const current = [
    { bayId: 2, minute: 21 * 60 },
    { bayId: 2, minute: 21 * 60 + 30 },
  ];
  assert.deepEqual(extensionSlots(current, 60, "before"), [
    { bayId: 2, minute: 20 * 60 },
    { bayId: 2, minute: 20 * 60 + 30 },
  ]);
  assert.deepEqual(extensionSlots(current, 30, "after"), [{ bayId: 2, minute: 22 * 60 }]);
  assert.deepEqual(extensionSlots(current, 60, "after", 9), []);
});
