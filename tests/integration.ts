import assert from "node:assert/strict";
import { DateTime } from "luxon";
async function run() {
  const base = process.env.APP_URL || "http://localhost:3000";
  async function request(
    path: string,
    method = "GET",
    body?: unknown,
    cookie?: string,
  ) {
    return fetch(`${base}/api/${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        Origin: base,
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  }
  const settings = await (await request("settings")).json();
  const date = DateTime.now()
    .setZone(settings.settings.timezone)
    .plus({ days: 5 })
    .toISODate();
  const payload = {
    date,
    slots: [{ bayId: 1, minute: 600 }],
    name: "Integration Test",
    email: "integration@example.test",
    phone: "0000000000",
    notes: "Isolated integration test",
    accepted: true,
  };
  const results = await Promise.all([
    request("bookings", "POST", payload),
    request("bookings", "POST", payload),
  ]);
  assert.deepEqual(
    results.map((r) => r.status).sort(),
    [201, 409],
    "exactly one concurrent booking must succeed",
  );
  const booking = await results.find((r) => r.status === 201)!.json();
  const available = await (await request(`availability?date=${date}`)).json();
  assert(
    available.reserved.some(
      (s: { bayId: number; minute: number }) =>
        s.bayId === 1 && s.minute === 600,
    ),
  );
  assert.equal((await request("admin/bookings")).status, 401);
  assert.equal(
    (
      await request("bookings", "POST", {
        ...payload,
        slots: [{ bayId: 1, minute: 615 }],
      })
    ).status,
    400,
  );
  const badOrigin = await fetch(`${base}/api/bookings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://untrusted.example",
    },
    body: JSON.stringify(payload),
  });
  assert.equal(badOrigin.status, 403);
  const managed = await (await request(`manage?token=${booking.token}`)).json();
  assert.equal(managed.booking.id, booking.id);
  assert.equal(managed.booking.token_hash, undefined);
  assert.equal(
    (
      await request("manage/reschedule", "POST", {
        token: booking.token,
        date,
        slots: [{ bayId: 2, minute: 660 }],
      })
    ).status,
    200,
  );
  // Customer self-cancellation is off by default (Admin > Settings).
  assert.equal(
    (await request("manage/cancel", "POST", { token: booking.token })).status,
    403,
  );
  const adminLogin = await request("login", "POST", {
    email: process.env.ADMIN_EMAIL,
    password: process.env.ADMIN_PASSWORD,
  });
  assert.equal(adminLogin.status, 200);
  const adminCookie = adminLogin.headers.get("set-cookie")!.split(";")[0];
  // Admin creates a phone booking (no email) on another bay.
  const phoneBooking = await request(
    "admin/bookings/create",
    "POST",
    {
      date,
      slots: [{ bayId: 2, minute: 600 }],
      name: "Phone Customer",
      phone: "2222222222",
      email: "",
      sendConfirmation: false,
    },
    adminCookie,
  );
  assert.equal(phoneBooking.status, 201);
  const created = await phoneBooking.json();
  assert.equal(
    (await request("admin/cancel", "POST", { id: created.id }, adminCookie)).status,
    200,
  );
  // Admin edits details, then extends the session by 30 minutes.
  assert.equal(
    (
      await request(
        "admin/bookings/update",
        "POST",
        {
          id: booking.id,
          details: {
            name: "Integration Edited",
            email: "integration@example.test",
            phone: "1111111111",
            notes: "",
          },
        },
        adminCookie,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await request(
        "admin/bookings/update",
        "POST",
        {
          id: booking.id,
          schedule: {
            date,
            slots: [
              { bayId: 1, minute: 600 },
              { bayId: 1, minute: 630 },
            ],
          },
        },
        adminCookie,
      )
    ).status,
    200,
  );
  assert.equal(
    (await request("admin/cancel", "POST", { id: booking.id }, adminCookie)).status,
    200,
  );
  const cancelled = await (
    await request(`manage?token=${booking.token}`)
  ).json();
  assert.equal(cancelled.booking.status, "cancelled");
  const after = await (await request(`availability?date=${date}`)).json();
  assert(
    !after.reserved.some(
      (s: { bayId: number; minute: number }) =>
        (s.bayId === 1 && s.minute === 600) ||
        (s.bayId === 2 && s.minute === 660),
    ),
  );
  const login = await request("login", "POST", {
    email: process.env.ADMIN_EMAIL,
    password: process.env.ADMIN_PASSWORD,
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  assert.equal(
    (await request("admin/bookings", "GET", undefined, cookie)).status,
    200,
  );
  console.log(
    "Integration passed: concurrency, availability, admin protection, origin validation, management, rescheduling and cancellation.",
  );
}
run().catch((e) => {
  console.error(e);
  process.exit(1);
});
