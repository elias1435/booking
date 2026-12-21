import { NextRequest, NextResponse, after } from "next/server";
import { cookies } from "next/headers";
import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { db, settings } from "@/lib/db";
import { hasDatabaseConfiguration } from "@/lib/database-config.mjs";
import { settingsSchema, type Settings } from "@/lib/config";
import { currentAdmin, limit, signIn } from "@/lib/auth";
import { queueMail, flushMail } from "@/lib/mail";
import { logActivity, listActivity } from "@/lib/activity";
import { notifyBySms, sendSms, smsConfigured } from "@/lib/sms";
import { getMedia, saveMedia, MEDIA_MAX_BYTES, MEDIA_TYPES } from "@/lib/media";
import {
  resolvePermissions,
  normalizePermissions,
  BOOKING_PERMISSIONS,
  type BookingPermission,
} from "@/lib/permissions";
import {
  paymentsEnabled,
  releaseExpiredHolds,
  stripeCheckout,
  stripeVerify,
  paypalCheckout,
  paypalCapture,
  saveSecrets,
  maskedSecrets,
  ensurePaymentTables,
} from "@/lib/payments";
import {
  listAdminUsers,
  createAdminUser,
  updateAdminUser,
  deleteAdminUser,
} from "@/lib/admin-users";
import {
  validateDate,
  validateSlots,
  slotPrice,
  slotStart,
  timeLabel,
  extensionSlots,
  type Slot,
} from "@/lib/slots";
export const runtime = "nodejs";
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const slotSchema = z
  .array(z.object({ bayId: z.number().int(), minute: z.number().int() }))
  .min(1)
  .max(48);
const bookingSchema = z.object({
  date: z.string(),
  slots: slotSchema,
  name: z.string().trim().min(2).max(120),
  email: z.email().max(254),
  phone: z.string().trim().min(5).max(60),
  notes: z.string().max(2000).default(""),
  website: z.string().max(0).optional(),
  accepted: z.literal(true),
});
const parseJSON = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);
const safeBooking = (b: RowDataPacket) => {
  const { token_hash, ...safe } = b;
  void token_hash;
  return { ...safe, slots: parseJSON(b.slots) };
};
const reply = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
/** Booking permissions of the signed-in admin/Management user. */
async function permissionsOf(me: Awaited<ReturnType<typeof currentAdmin>>) {
  if (!me) return null;
  if (me.role === "admin") return resolvePermissions("admin", null, null);
  const st = await settings();
  return resolvePermissions("staff", st.managementPermissions, me.ownPermissions);
}
const noPermission = (p: BookingPermission) =>
  reply(
    { error: `You don't have permission to: ${BOOKING_PERMISSIONS[p].toLowerCase()}` },
    403,
  );

/** Settings without admin-only contact details, for public pages. */
function publicSettings(s: Settings): Settings {
  return { ...s, notificationEmail: "", smsAdminPhone: "" };
}
/** "Bay 01 7:00 PM–8:00 PM, Bay 02 …" — one range per bay. */
function slotSummary(s: Settings, slots: Slot[]) {
  const byBay = new Map<number, number[]>();
  for (const x of slots) byBay.set(x.bayId, [...(byBay.get(x.bayId) || []), x.minute]);
  return [...byBay.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([bay, mins]) => {
      const name = s.bays.find((b) => b.id === bay)?.name || `Bay ${bay}`;
      return `${name} ${timeLabel(Math.min(...mins))}–${timeLabel(Math.max(...mins) + 30)}`;
    })
    .join(", ");
}
const appBase = (req: NextRequest) =>
  process.env.APP_URL?.replace(/\/+$/, "") || req.nextUrl.origin;

/** Releases the held tee times of a booking that is still awaiting payment. */
async function releaseBooking(id: string, status: string) {
  const c = await db().getConnection();
  try {
    await c.beginTransaction();
    const [r] = await c.query<RowDataPacket[]>(
      "SELECT status FROM bookings WHERE id=? FOR UPDATE",
      [id],
    );
    if (r[0]?.status !== "pending_payment") {
      await c.rollback();
      return false;
    }
    await c.query("DELETE FROM reservations WHERE booking_id=?", [id]);
    await c.query(
      "UPDATE bookings SET status=?, payment_status='cancelled' WHERE id=?",
      [status, id],
    );
    await c.commit();
    return true;
  } catch (e) {
    await c.rollback();
    throw e;
  } finally {
    c.release();
  }
}
/** Customer confirmation + admin notification for a confirmed booking. */
async function queueBookingMails(
  c: PoolConnection,
  req: NextRequest,
  s: Settings,
  b: {
    id: string;
    name: string;
    email: string;
    phone: string;
    notes: string;
    date: string;
    slots: Slot[];
    total: number;
  },
  token: string,
  paidVia: "stripe" | "paypal" | null,
) {
  const url = `${process.env.APP_URL?.replace(/\/+$/, "") || req.nextUrl.origin}/manage-booking?token=${token}`;
  const detail = b.slots
    .map(
      (x) =>
        `${s.bays.find((y) => y.id === x.bayId)?.name}: ${timeLabel(x.minute)} – ${timeLabel(x.minute + 30)}`,
    )
    .join("\n");
  const amount = new Intl.NumberFormat("en", {
    style: "currency",
    currency: s.currency,
  }).format(b.total / 100);
  const payLine = paidVia
    ? `${amount} — paid online (${paidVia === "stripe" ? "card" : "PayPal"}).`
    : `${amount} — pay at the venue.`;
  await queueMail(
    c,
    b.id,
    "confirmation",
    b.email,
    `${s.businessName} — Booking confirmed`,
    `Hi ${b.name},\n\nYour booking is confirmed.\nReference: ${b.id}\nDate: ${b.date} (${s.timezone})\n${detail}\nTotal: ${payLine}\n\nManage or cancel your booking:\n${url}\n\n${s.address}\n${s.phone}\n${s.contactEmail}`,
  );
  const notifyTo = s.notificationEmail || s.contactEmail;
  if (notifyTo && notifyTo !== "bookings@example.com")
    await queueMail(
      c,
      b.id,
      "admin",
      notifyTo,
      `${s.businessName} — New booking${paidVia ? " (paid)" : ""}`,
      `${b.name}\n${b.email}\n${b.phone}\n${b.date}\n${detail}\nTotal: ${payLine}\nNotes: ${b.notes}\nReference: ${b.id}`,
    );
}
async function handler(
  req: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  try {
    const path = (await params).path.join("/");
    const me = await currentAdmin();
    const admin = !!me;
    if (req.method !== "GET") {
      const origin = req.headers.get("origin");
      if (origin) {
        const hostOf = (u?: string | null) => {
          try {
            return u ? new URL(u).host.toLowerCase() : "";
          } catch {
            return "";
          }
        };
        const allowed = new Set(
          [
            req.headers.get("x-forwarded-host")?.split(",")[0].trim(),
            req.headers.get("host"),
            req.nextUrl.host,
            hostOf(process.env.APP_URL),
          ]
            .filter(Boolean)
            .map((h) => h!.toLowerCase()),
        );
        if (!allowed.has(hostOf(origin)))
          return reply({ error: "Invalid request origin" }, 403);
      }
    }
    if (path === "settings" && req.method === "GET")
      return reply({
        settings: admin ? await settings() : publicSettings(await settings()),
        databaseReady: hasDatabaseConfiguration(),
      });
    if (path === "availability" && req.method === "GET") {
      const s = await settings();
      const date = req.nextUrl.searchParams.get("date") || "";
      if (!validateDate(date, s)) return reply({ reserved: [], closed: true });
      if (!hasDatabaseConfiguration())
        return reply({ reserved: [], preview: true });
      if (paymentsEnabled(s)) await releaseExpiredHolds().catch(() => {});
      const [reserved] = await db().query<RowDataPacket[]>(
        "SELECT bay_id AS bayId,minute FROM reservations WHERE date=?",
        [date],
      );
      return reply({ reserved });
    }
    const mediaMatch = /^media\/(\d+)$/.exec(path);
    if (mediaMatch && req.method === "GET") {
      const m = await getMedia(Number(mediaMatch[1]));
      if (!m) return reply({ error: "Not found" }, 404);
      return new NextResponse(new Uint8Array(m.data), {
        headers: {
          "Content-Type": m.mime,
          "Cache-Control": "public, max-age=31536000, immutable",
        },
      });
    }
    if (path === "session" && req.method === "GET")
      return reply({
        admin,
        me,
        permissions: await permissionsOf(me),
        features: {
          // Online payment is built but hidden until the client asks for it.
          payments: process.env.PAYMENTS_ENABLED === "true",
          smsConfigured: smsConfigured(),
        },
      });
    if (path === "sms/dlr" && req.method === "POST") {
      // Flowroute delivery receipt.
      const body = await req.json().catch(() => ({}));
      const a = body?.data?.attributes || {};
      if (a.status && !/deliver/i.test(String(a.status)))
        await logActivity(req, {
          actorType: "system",
          action: "sms_not_delivered",
          target: String(a.to || ""),
          details: { status: a.status, reason: a.status_desc || a.message || "" },
        });
      return reply({ ok: true });
    }
    if (path === "login" && req.method === "POST") {
      if (!(await limit("login-global", 100)))
        return reply(
          { error: "Too many login attempts. Try again in 15 minutes." },
          429,
        );
      const b = z
        .object({ email: z.email(), password: z.string().max(200) })
        .parse(await req.json());
      if (!(await limit(`login:${b.email.toLowerCase()}`, 8)))
        return reply(
          { error: "Too many login attempts. Try again in 15 minutes." },
          429,
        );
      const result = await signIn(b.email, b.password);
      await logActivity(req, {
        actorType: "admin",
        actor: b.email,
        action: result.ok ? "login_success" : "login_failed",
        details: result.ok
          ? { via: result.via, role: result.session.role }
          : { reason: result.reason, checked: result.via || "none" },
      });
      if (!result.ok && result.reason === "disabled")
        return reply({ error: "This account has been disabled" }, 403);
      if (!result.ok && result.reason === "not_configured")
        return reply(
          { error: "Admin login is not configured on the server" },
          500,
        );
      return result.ok
        ? reply({ ok: true })
        : reply({ error: "Invalid email or password" }, 401);
    }
    if (path === "logout" && req.method === "POST") {
      (await cookies()).delete("admin_session");
      if (admin)
        await logActivity(req, { actorType: "admin", action: "logout" });
      return reply({ ok: true });
    }
    if (path === "bookings" && req.method === "POST") {
      const b = bookingSchema.parse(await req.json());
      const s = await settings();
      if (!validateSlots(b.date, b.slots, s))
        return reply(
          {
            error:
              "These times are unavailable. Refresh and choose future tee times.",
          },
          400,
        );
      if (
        !(await limit(`booking:${b.email.toLowerCase()}`, 8)) ||
        !(await limit("booking-global", 200))
      )
        return reply({ error: "Too many requests. Try again later." }, 429);
      const pay = paymentsEnabled(s);
      if (pay) await releaseExpiredHolds();
      const c = await db().getConnection();
      const id = randomUUID(),
        token = randomBytes(32).toString("hex");
      const total = b.slots.reduce((sum, x) => sum + slotPrice(x, b.date, s), 0);
      try {
        await c.beginTransaction();
        await c.query(
          "INSERT INTO bookings(id,token_hash,date,name,email,phone,notes,slots,total,currency,status) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
          [
            id,
            hash(token),
            b.date,
            b.name,
            b.email,
            b.phone,
            b.notes,
            JSON.stringify(b.slots),
            total,
            s.currency,
            pay ? "pending_payment" : "confirmed",
          ],
        );
        for (const slot of [...b.slots].sort(
          (a, b) => a.bayId - b.bayId || a.minute - b.minute,
        ))
          await c.query(
            "INSERT INTO reservations(date,bay_id,minute,booking_id) VALUES(?,?,?,?)",
            [b.date, slot.bayId, slot.minute, id],
          );
        if (!pay) await queueBookingMails(c, req, s, { ...b, id, total }, token, null);
        await c.commit();
      } catch (error) {
        await c.rollback();
        if ((error as { code?: string }).code === "ER_DUP_ENTRY")
          return reply(
            {
              error:
                "A selected time was just booked. Refresh availability and select another time.",
            },
            409,
          );
        throw error;
      } finally {
        c.release();
      }
      await logActivity(req, {
        actorType: "customer",
        actor: b.email,
        action: pay ? "booking_started" : "booking_created",
        target: id,
        details: {
          name: b.name,
          phone: b.phone,
          date: b.date,
          slots: b.slots.length,
          total: total / 100,
          currency: s.currency,
          ...(pay ? { payment: `${s.paymentProvider} (${s.paymentMode})` } : {}),
        },
      });
      if (!pay) {
        after(() => flushMail().then(() => {}));
        after(() =>
          notifyBySms(
            s,
            b.phone,
            `${s.businessName}: your booking is confirmed for ${b.date}, ${slotSummary(s, b.slots)}. Ref ${id.slice(0, 8)}. Manage or extend: ${appBase(req)}/manage-booking?token=${token}`,
            `New booking: ${b.name} (${b.phone}) ${b.date}, ${slotSummary(s, b.slots)}.`,
          ),
        );
        return reply(
          { id, token, total, currency: s.currency, emailQueued: true },
          201,
        );
      }
      // Online payment: create a checkout and send the customer to it.
      const base = process.env.APP_URL?.replace(/\/+$/, "") || req.nextUrl.origin;
      const description = `${s.businessName} — ${b.date} — ${b.slots.length} tee time${b.slots.length > 1 ? "s" : ""}`;
      try {
        const checkout =
          s.paymentProvider === "stripe"
            ? await stripeCheckout({
                mode: s.paymentMode,
                bookingId: id,
                amount: total,
                currency: s.currency,
                email: b.email,
                description,
                successUrl: `${base}/book?payment=stripe&booking=${id}&session_id={CHECKOUT_SESSION_ID}`,
                cancelUrl: `${base}/book?payment=cancelled&booking=${id}`,
              })
            : await paypalCheckout({
                mode: s.paymentMode,
                bookingId: id,
                amount: total,
                currency: s.currency,
                description,
                brand: s.businessName,
                returnUrl: `${base}/book?payment=paypal&booking=${id}`,
                cancelUrl: `${base}/book?payment=cancelled&booking=${id}`,
              });
        await db().query(
          "UPDATE bookings SET payment_provider=?,payment_mode=?,payment_ref=?,payment_status='pending' WHERE id=?",
          [s.paymentProvider, s.paymentMode, checkout.ref, id],
        );
        return reply({ id, paymentUrl: checkout.url }, 201);
      } catch (e) {
        await releaseBooking(id, "payment_failed");
        await logActivity(req, {
          actorType: "system",
          action: "payment_setup_failed",
          target: id,
          details: { error: (e as Error).message },
        });
        console.error("[payments]", e);
        return reply(
          {
            error:
              "Online payment is unavailable right now. Please try again shortly or contact the venue.",
          },
          502,
        );
      }
    }
    if (path === "payments/confirm" && req.method === "POST") {
      const p = z
        .object({
          booking: z.uuid(),
          provider: z.enum(["stripe", "paypal"]),
          ref: z.string().min(5).max(200),
        })
        .parse(await req.json());
      const [rows] = await db().query<RowDataPacket[]>(
        "SELECT * FROM bookings WHERE id=?",
        [p.booking],
      );
      const bk = rows[0];
      if (!bk || bk.payment_provider !== p.provider || bk.payment_ref !== p.ref)
        return reply({ error: "Payment not found" }, 404);
      if (bk.status === "confirmed")
        return reply({ id: bk.id, total: bk.total, currency: bk.currency, paid: true, token: null });
      const mode = bk.payment_mode === "live" ? "live" : "sandbox";
      let v: { paid: boolean; bookingId: string; amount: number; currency: string };
      try {
        v =
          p.provider === "stripe"
            ? await stripeVerify(mode, p.ref)
            : await paypalCapture(mode, p.ref);
      } catch (e) {
        console.error("[payments]", e);
        return reply({ error: "Could not verify the payment. Please contact the venue." }, 502);
      }
      if (
        !v.paid ||
        v.bookingId !== bk.id ||
        v.amount !== bk.total ||
        v.currency.toUpperCase() !== String(bk.currency).toUpperCase()
      ) {
        await logActivity(req, {
          actorType: "system",
          action: "payment_not_verified",
          target: bk.id,
          details: { provider: p.provider, paid: v.paid, amount: v.amount / 100 },
        });
        return reply({ error: "Payment was not completed." }, 402);
      }
      const s = await settings();
      const token = randomBytes(32).toString("hex");
      const c = await db().getConnection();
      try {
        await c.beginTransaction();
        const [locked] = await c.query<RowDataPacket[]>(
          "SELECT status FROM bookings WHERE id=? FOR UPDATE",
          [bk.id],
        );
        if (locked[0].status === "confirmed") {
          await c.rollback();
          return reply({ id: bk.id, total: bk.total, currency: bk.currency, paid: true, token: null });
        }
        const slots: Slot[] = parseJSON(bk.slots);
        if (locked[0].status !== "pending_payment") {
          // Hold expired before payment finished: try to re-reserve.
          for (const slot of slots)
            await c.query(
              "INSERT INTO reservations(date,bay_id,minute,booking_id) VALUES(?,?,?,?)",
              [bk.date, slot.bayId, slot.minute, bk.id],
            );
        }
        await c.query(
          "UPDATE bookings SET status='confirmed',payment_status='paid',paid_at=NOW(),token_hash=? WHERE id=?",
          [hash(token), bk.id],
        );
        await queueBookingMails(
          c,
          req,
          s,
          { ...bk, slots, id: bk.id, total: bk.total } as never,
          token,
          p.provider,
        );
        await c.commit();
      } catch (e) {
        await c.rollback();
        if ((e as { code?: string }).code === "ER_DUP_ENTRY") {
          await db().query(
            "UPDATE bookings SET status='paid_conflict',payment_status='paid' WHERE id=?",
            [bk.id],
          );
          await logActivity(req, {
            actorType: "system",
            action: "paid_but_slot_taken",
            target: bk.id,
            details: { customer: bk.email, amount: bk.total / 100 },
          });
          return reply(
            {
              error:
                "Your payment went through, but the tee time was taken while you were paying. The venue will contact you to rebook or refund.",
            },
            409,
          );
        }
        throw e;
      } finally {
        c.release();
      }
      after(() => flushMail().then(() => {}));
      after(() =>
        notifyBySms(
          s,
          bk.phone,
          `${s.businessName}: your booking is confirmed for ${bk.date}, ${slotSummary(s, parseJSON(bk.slots))}. Ref ${String(bk.id).slice(0, 8)}. Manage or extend: ${appBase(req)}/manage-booking?token=${token}`,
          `New paid booking: ${bk.name} (${bk.phone}) ${bk.date}, ${slotSummary(s, parseJSON(bk.slots))}.`,
        ),
      );
      await logActivity(req, {
        actorType: "customer",
        actor: bk.email,
        action: "booking_paid",
        target: bk.id,
        details: { provider: `${p.provider} (${mode})`, amount: bk.total / 100, currency: bk.currency },
      });
      return reply({ id: bk.id, token, total: bk.total, currency: bk.currency, paid: true });
    }
    if (path === "payments/cancel" && req.method === "POST") {
      const { booking } = z.object({ booking: z.uuid() }).parse(await req.json());
      const released = await releaseBooking(booking, "cancelled_at_payment");
      if (released)
        await logActivity(req, {
          actorType: "customer",
          action: "payment_cancelled",
          target: booking,
        });
      return reply({ ok: true });
    }
    if (path === "manage" && req.method === "GET") {
      const token = req.nextUrl.searchParams.get("token") || "";
      if (!/^[a-f0-9]{64}$/.test(token))
        return reply({ error: "Invalid booking link" }, 404);
      const [rows] = await db().query<RowDataPacket[]>(
        "SELECT * FROM bookings WHERE token_hash=?",
        [hash(token)],
      );
      return rows.length
        ? reply({
            booking: safeBooking(rows[0]),
            settings: publicSettings(await settings()),
          })
        : reply({ error: "Booking not found" }, 404);
    }
    if (path === "manage/request" && req.method === "POST") {
      const { email } = z.object({ email: z.email() }).parse(await req.json());
      if (
        !(await limit(`manage:${email.toLowerCase()}`, 4)) ||
        !(await limit("manage-global", 100))
      )
        return reply({ error: "Please try again later" }, 429);
      const c = await db().getConnection();
      try {
        await c.beginTransaction();
        const [rows] = await c.query<RowDataPacket[]>(
          "SELECT id,date FROM bookings WHERE email=? AND status='confirmed' AND date>=? FOR UPDATE",
          [email, new Date(Date.now() - 86400000).toISOString().slice(0, 10)],
        );
        for (const b of rows) {
          const t = randomBytes(32).toString("hex");
          await c.query("UPDATE bookings SET token_hash=? WHERE id=?", [
            hash(t),
            b.id,
          ]);
          await queueMail(
            c,
            b.id,
            "manage",
            email,
            "Manage your golf booking",
            `Booking date: ${b.date}\nManage your booking:\n${process.env.APP_URL || req.nextUrl.origin}/manage-booking?token=${t}`,
          );
        }
        await c.commit();
        after(() => flushMail().then(() => {}));
        await logActivity(req, {
          actorType: "customer",
          actor: email,
          action: "manage_link_requested",
        });
        return reply({ ok: true });
      } catch (e) {
        await c.rollback();
        throw e;
      } finally {
        c.release();
      }
    }
    if (
      (path === "manage/cancel" || path === "manage/reschedule") &&
      req.method === "POST"
    ) {
      if (path === "manage/cancel" && !(await settings()).customerCancelEnabled)
        return reply(
          { error: "Online cancellation isn't available. Please contact us to cancel." },
          403,
        );
      const b = z
        .object({
          token: z.string().regex(/^[a-f0-9]{64}$/),
          date: z.string().optional(),
          slots: slotSchema.optional(),
        })
        .parse(await req.json());
      const s = await settings();
      const c = await db().getConnection();
      try {
        await c.beginTransaction();
        const [rows] = await c.query<RowDataPacket[]>(
          "SELECT * FROM bookings WHERE token_hash=? FOR UPDATE",
          [hash(b.token)],
        );
        const booking = rows[0];
        if (!booking || booking.status !== "confirmed") {
          await c.rollback();
          return reply({ error: "Active booking not found" }, 404);
        }
        const oldSlots = parseJSON(booking.slots);
        const first = Math.min(
          ...oldSlots.map((x: { minute: number }) => x.minute),
        );
        if (
          slotStart(booking.date, first, s).diffNow("hours").hours <
          s.cancellationHours
        ) {
          await c.rollback();
          return reply(
            {
              error: `Changes require at least ${s.cancellationHours} hours notice. Contact the venue.`,
            },
            400,
          );
        }
        await c.query("DELETE FROM reservations WHERE booking_id=?", [
          booking.id,
        ]);
        if (path === "manage/reschedule") {
          if (!b.date || !b.slots || !validateSlots(b.date, b.slots, s)) {
            await c.rollback();
            return reply({ error: "Invalid new tee times" }, 400);
          }
          for (const x of [...b.slots].sort(
            (a, b) => a.bayId - b.bayId || a.minute - b.minute,
          ))
            await c.query(
              "INSERT INTO reservations(date,bay_id,minute,booking_id) VALUES(?,?,?,?)",
              [b.date, x.bayId, x.minute, booking.id],
            );
          const total = b.slots.reduce(
            (sum, x) => sum + slotPrice(x, b.date!, s),
            0,
          );
          await c.query(
            "UPDATE bookings SET date=?,slots=?,total=?,currency=? WHERE id=?",
            [b.date, JSON.stringify(b.slots), total, s.currency, booking.id],
          );
        } else
          await c.query("UPDATE bookings SET status='cancelled' WHERE id=?", [
            booking.id,
          ]);
        const change = path.endsWith("cancel") ? "cancelled" : "rescheduled";
        await queueMail(
          c,
          booking.id,
          change,
          booking.email,
          `Booking ${change}`,
          `Hi ${booking.name},\nYour booking ${booking.id} has been ${change}.\n${b.date || booking.date}\n${b.slots?.map((x) => `${s.bays.find((y) => y.id === x.bayId)?.name}: ${timeLabel(x.minute)}`).join("\n") || ""}\n${s.contactEmail}`,
        );
        await c.commit();
        after(() => flushMail().then(() => {}));
        after(() =>
          notifyBySms(
            s,
            booking.phone,
            change === "cancelled"
              ? `${s.businessName}: your booking on ${booking.date} has been cancelled.`
              : `${s.businessName}: your booking is now ${b.date}, ${slotSummary(s, b.slots || [])}.`,
            change === "cancelled"
              ? `Booking cancelled by customer: ${booking.name} (${booking.phone}) ${booking.date}.`
              : `Booking rescheduled: ${booking.name} (${booking.phone}) ${booking.date} → ${b.date}, ${slotSummary(s, b.slots || [])}.`,
          ),
        );
        await logActivity(req, {
          actorType: "customer",
          actor: booking.email,
          action: change === "cancelled" ? "booking_cancelled" : "booking_rescheduled",
          target: booking.id,
          details:
            change === "cancelled"
              ? { date: booking.date }
              : { from: booking.date, to: b.date, slots: b.slots?.length },
        });
        return reply({ ok: true });
      } catch (e) {
        await c.rollback();
        if ((e as { code?: string }).code === "ER_DUP_ENTRY")
          return reply(
            { error: "A selected time is no longer available" },
            409,
          );
        throw e;
      } finally {
        c.release();
      }
    }
    if (path === "manage/extend" && req.method === "POST") {
      const b = z
        .object({
          token: z.string().regex(/^[a-f0-9]{64}$/),
          minutes: z.union([z.literal(30), z.literal(60), z.literal(90), z.literal(120)]),
          direction: z.enum(["before", "after"]).default("after"),
          bayId: z.number().int().positive().optional(),
        })
        .parse(await req.json());
      const s = await settings();
      const c = await db().getConnection();
      let booking: RowDataPacket | undefined;
      let added: Slot[] = [];
      let newSlots: Slot[] = [];
      let total = 0;
      try {
        await c.beginTransaction();
        const [rows] = await c.query<RowDataPacket[]>(
          "SELECT * FROM bookings WHERE token_hash=? FOR UPDATE",
          [hash(b.token)],
        );
        booking = rows[0];
        if (!booking || booking.status !== "confirmed") {
          await c.rollback();
          return reply({ error: "Active booking not found" }, 404);
        }
        const current: Slot[] = parseJSON(booking.slots);
        added = extensionSlots(current, b.minutes, b.direction, b.bayId);
        if (!added.length) {
          await c.rollback();
          return reply({ error: "That bay is not part of this booking" }, 400);
        }
        if (!validateSlots(booking.date, added, s)) {
          await c.rollback();
          return reply(
            {
              error:
                b.direction === "before"
                  ? "We can't start earlier than opening time or at a time that has already passed."
                  : "We can't add time past closing.",
            },
            400,
          );
        }
        for (const x of added)
          await c.query(
            "INSERT INTO reservations(date,bay_id,minute,booking_id) VALUES(?,?,?,?)",
            [booking.date, x.bayId, x.minute, booking.id],
          );
        newSlots = [...current, ...added].sort(
          (a, b) => a.bayId - b.bayId || a.minute - b.minute,
        );
        total = newSlots.reduce((sum, x) => sum + slotPrice(x, booking!.date, s), 0);
        await c.query("UPDATE bookings SET slots=?,total=? WHERE id=?", [
          JSON.stringify(newSlots),
          total,
          booking.id,
        ]);
        await queueMail(
          c,
          booking.id,
          "extended",
          booking.email,
          `${s.businessName} — More time added`,
          `Hi ${booking.name},\n\nYour session on ${booking.date} now ${b.direction === "before" ? "starts" : "ends"} ${b.minutes} minutes ${b.direction === "before" ? "earlier" : "later"}.\n${slotSummary(s, newSlots)}\nNew total: ${new Intl.NumberFormat("en", { style: "currency", currency: s.currency }).format(total / 100)} — pay at the venue.\n\n${s.address}\n${s.phone}`,
        );
        const notifyTo = s.notificationEmail || s.contactEmail;
        if (notifyTo)
          await queueMail(
            c,
            booking.id,
            "admin",
            notifyTo,
            `${s.businessName} — Session extended`,
            `${booking.name} (${booking.phone}) added ${b.minutes} min ${b.direction === "before" ? "before" : "after"} their session on ${booking.date}.\n${slotSummary(s, newSlots)}\nReference: ${booking.id}`,
          );
        await c.commit();
      } catch (e) {
        await c.rollback();
        if ((e as { code?: string }).code === "ER_DUP_ENTRY")
          return reply(
            {
              error:
                `Sorry, the bay is already booked ${b.direction === "before" ? "just before" : "right after"} your session. Try less time or contact us.`,
            },
            409,
          );
        throw e;
      } finally {
        c.release();
      }
      const bk = booking!;
      after(() => flushMail().then(() => {}));
      after(() =>
        notifyBySms(
          s,
          bk.phone,
          `${s.businessName}: ${b.minutes} min added ${b.direction === "before" ? "before" : "after"} your session on ${bk.date} — ${slotSummary(s, newSlots)}.`,
          `Time added: ${bk.name} (${bk.phone}) +${b.minutes} min ${b.direction} on ${bk.date}.`,
        ),
      );
      await logActivity(req, {
        actorType: "customer",
        actor: bk.email,
        action: "booking_extended",
        target: bk.id,
        details: {
          minutes: b.minutes,
          direction: b.direction,
          slotsAdded: added.length,
          total: total / 100,
        },
      });
      return reply({ ok: true, total });
    }
    if (path === "cron/mail" && req.method === "POST") {
      const value = req.headers.get("authorization") || "";
      const expected = `Bearer ${process.env.CRON_SECRET || ""}`;
      if (
        !process.env.CRON_SECRET ||
        value.length !== expected.length ||
        !timingSafeEqual(Buffer.from(value), Buffer.from(expected))
      )
        return reply({ error: "Unauthorized" }, 401);
      return reply(await flushMail());
    }
    if (path.startsWith("admin/")) {
      if (!me) return reply({ error: "Please sign in" }, 401);
      const adminOnly =
        path.startsWith("admin/users") ||
        path.startsWith("admin/payments") ||
        path === "admin/media" ||
        path === "admin/activity" ||
        path === "admin/permissions" ||
        path === "admin/settings";
      if (adminOnly && me.role !== "admin")
        return reply({ error: "Only admins can do this" }, 403);
      if (path === "admin/users" && req.method === "GET")
        return reply({
          users: await listAdminUsers(),
          me,
          defaults: normalizePermissions((await settings()).managementPermissions),
        });
      if (path === "admin/users" && req.method === "POST") {
        const u = z
          .object({
            email: z.email(),
            name: z.string().trim().max(120).default(""),
            password: z.string().min(8).max(200),
            role: z.enum(["admin", "staff"]),
          })
          .parse(await req.json());
        try {
          await createAdminUser(u);
        } catch (e) {
          if ((e as { code?: string }).code === "ER_DUP_ENTRY")
            return reply({ error: "A user with this email already exists" }, 409);
          throw e;
        }
        await logActivity(req, {
          actorType: "admin",
          actor: me.email,
          action: "user_created",
          target: u.email,
          details: { role: u.role },
        });
        return reply({ ok: true }, 201);
      }
      if (path === "admin/users/update" && req.method === "POST") {
        const u = z
          .object({
            id: z.number().int().positive(),
            name: z.string().trim().max(120).optional(),
            role: z.enum(["admin", "staff"]).optional(),
            active: z.boolean().optional(),
            password: z.string().min(8).max(200).optional(),
            permissions: z.record(z.string(), z.boolean()).nullable().optional(),
          })
          .parse(await req.json());
        if (u.permissions) u.permissions = normalizePermissions(u.permissions);
        if (u.id === me.uid && (u.active === false || u.role === "staff"))
          return reply({ error: "You can't disable or downgrade your own account" }, 400);
        await updateAdminUser(u.id, u);
        await logActivity(req, {
          actorType: "admin",
          actor: me.email,
          action: "user_updated",
          target: String(u.id),
          details: {
            ...(u.role ? { role: u.role } : {}),
            ...(u.active !== undefined ? { active: u.active } : {}),
            ...(u.password ? { password: "changed" } : {}),
            ...(u.name !== undefined ? { name: u.name } : {}),
            ...(u.permissions !== undefined
              ? { permissions: u.permissions === null ? "default" : "custom" }
              : {}),
          },
        });
        return reply({ ok: true });
      }
      if (path === "admin/users/delete" && req.method === "POST") {
        const { id } = z.object({ id: z.number().int().positive() }).parse(await req.json());
        if (id === me.uid)
          return reply({ error: "You can't delete your own account" }, 400);
        await deleteAdminUser(id);
        await logActivity(req, {
          actorType: "admin",
          actor: me.email,
          action: "user_deleted",
          target: String(id),
        });
        return reply({ ok: true });
      }
      if (path === "admin/account/password" && req.method === "POST") {
        const { password } = z
          .object({ password: z.string().min(8).max(200) })
          .parse(await req.json());
        if (!me.uid)
          return reply(
            {
              error:
                "You're signed in with the backup login from Hostinger. Create your own user in Users, or change ADMIN_PASSWORD in Hostinger.",
            },
            400,
          );
        await updateAdminUser(me.uid, { password });
        await logActivity(req, {
          actorType: "admin",
          actor: me.email,
          action: "password_changed",
        });
        return reply({ ok: true });
      }
      if (path === "admin/media" && req.method === "POST") {
        const form = await req.formData();
        const file = form.get("file");
        if (!(file instanceof File)) return reply({ error: "No file uploaded" }, 400);
        if (!MEDIA_TYPES.includes(file.type))
          return reply({ error: "Please upload a JPG, PNG, WebP, GIF or AVIF image" }, 400);
        if (file.size > MEDIA_MAX_BYTES)
          return reply({ error: "Image is too large (max 5 MB)" }, 400);
        const id = await saveMedia(file.name, file.type, Buffer.from(await file.arrayBuffer()));
        await logActivity(req, {
          actorType: "admin",
          actor: me.email,
          action: "image_uploaded",
          target: String(id),
          details: { name: file.name, kb: Math.round(file.size / 1024) },
        });
        return reply({ url: `/api/media/${id}` }, 201);
      }
      if (path === "admin/sms/test" && req.method === "POST") {
        const { to } = z.object({ to: z.string().min(7).max(30) }).parse(await req.json());
        const st = await settings();
        const result = await sendSms(
          { ...st, smsEnabled: true },
          to,
          `${st.businessName}: test message from your booking website.`,
          "test",
        );
        return reply(result);
      }
      if (path === "admin/payments" && req.method === "GET") {
        await ensurePaymentTables();
        return reply({ keys: await maskedSecrets() });
      }
      if (path === "admin/payments" && req.method === "PUT") {
        const keys = z
          .object({
            provider: z.enum(["none", "stripe", "paypal"]),
            mode: z.enum(["sandbox", "live"]),
            stripe: z.object({
              sandbox: z.object({ secretKey: z.string().max(300).optional() }),
              live: z.object({ secretKey: z.string().max(300).optional() }),
            }),
            paypal: z.object({
              sandbox: z.object({
                clientId: z.string().max(300).optional(),
                secret: z.string().max(300).optional(),
              }),
              live: z.object({
                clientId: z.string().max(300).optional(),
                secret: z.string().max(300).optional(),
              }),
            }),
          })
          .parse(await req.json());
        await saveSecrets({
          stripe: keys.stripe as never,
          paypal: keys.paypal as never,
        });
        const current = await settings();
        await db().query(
          "INSERT INTO settings(id,value) VALUES(1,?) ON DUPLICATE KEY UPDATE value=VALUES(value)",
          [
            JSON.stringify(
              settingsSchema.parse({
                ...current,
                paymentProvider: keys.provider,
                paymentMode: keys.mode,
              }),
            ),
          ],
        );
        await logActivity(req, {
          actorType: "admin",
          actor: me.email,
          action: "payments_updated",
          details: { provider: keys.provider, mode: keys.mode },
        });
        return reply({ ok: true, keys: await maskedSecrets() });
      }
      if (path === "admin/settings" && req.method === "PUT") {
        const s = settingsSchema.parse(await req.json());
        await db().query(
          "INSERT INTO settings(id,value) VALUES(1,?) ON DUPLICATE KEY UPDATE value=VALUES(value)",
          [JSON.stringify(s)],
        );
        await logActivity(req, {
          actorType: "admin",
          action: "settings_updated",
        });
        return reply({ ok: true });
      }
      if (path === "admin/activity" && req.method === "GET") {
        const p = req.nextUrl.searchParams;
        return reply({
          activity: await listActivity({
            actorType: p.get("type") || undefined,
            q: p.get("q")?.slice(0, 100) || undefined,
            from: p.get("from") || undefined,
            to: p.get("to") || undefined,
            limit: Number(p.get("limit")) || 300,
          }),
        });
      }
      if (path === "admin/bookings" && req.method === "GET") {
        const date = req.nextUrl.searchParams.get("date");
        const [rows] = await db().query<RowDataPacket[]>(
          `SELECT * FROM bookings ${date ? "WHERE date=?" : ""} ORDER BY date DESC,created_at DESC LIMIT 1000`,
          date ? [date] : [],
        );
        return reply({ bookings: rows.map(safeBooking) });
      }
      if (path === "admin/status" && req.method === "GET") {
        const [q] = await db().query<RowDataPacket[]>(
          "SELECT COUNT(*) count FROM mail_queue WHERE sent_at IS NULL",
        );
        return reply({
          emailConfigured: !!(
            process.env.SMTP_HOST && process.env.SMTP_PASSWORD
          ),
          pendingEmails: q[0].count,
        });
      }
      if (path === "admin/mail" && req.method === "POST")
        return reply(await flushMail());
      if (path === "admin/permissions" && req.method === "PUT") {
        const defaults = normalizePermissions(
          z.record(z.string(), z.boolean()).parse(await req.json()),
        );
        const current = await settings();
        await db().query(
          "INSERT INTO settings(id,value) VALUES(1,?) ON DUPLICATE KEY UPDATE value=VALUES(value)",
          [JSON.stringify(settingsSchema.parse({ ...current, managementPermissions: defaults }))],
        );
        await logActivity(req, {
          actorType: "admin",
          actor: me.email,
          action: "permissions_updated",
          details: defaults,
        });
        return reply({ ok: true, defaults });
      }
      if (path === "admin/bookings/create" && req.method === "POST") {
        const b = z
          .object({
            date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            slots: slotSchema,
            name: z.string().trim().min(2).max(120),
            phone: z.string().trim().min(5).max(60),
            email: z.union([z.literal(""), z.email().max(254)]).default(""),
            notes: z.string().max(2000).default(""),
            sendConfirmation: z.boolean().default(true),
          })
          .parse(await req.json());
        if (!(await permissionsOf(me))!.create) return noPermission("create");
        const s = await settings();
        if (!validateSlots(b.date, b.slots, s))
          return reply(
            {
              error:
                "Those times aren't available: check opening hours, closed dates and that the time hasn't passed.",
            },
            400,
          );
        const id = randomUUID(),
          token = randomBytes(32).toString("hex");
        const slots = [...b.slots].sort((x, y) => x.bayId - y.bayId || x.minute - y.minute);
        const total = slots.reduce((sum, x) => sum + slotPrice(x, b.date, s), 0);
        const c = await db().getConnection();
        try {
          await c.beginTransaction();
          await c.query(
            "INSERT INTO bookings(id,token_hash,date,name,email,phone,notes,slots,total,currency,status) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
            [
              id,
              hash(token),
              b.date,
              b.name,
              b.email,
              b.phone,
              b.notes,
              JSON.stringify(slots),
              total,
              s.currency,
              "confirmed",
            ],
          );
          for (const x of slots)
            await c.query(
              "INSERT INTO reservations(date,bay_id,minute,booking_id) VALUES(?,?,?,?)",
              [b.date, x.bayId, x.minute, id],
            );
          if (b.email && b.sendConfirmation)
            await queueMail(
              c,
              id,
              "confirmation",
              b.email,
              `${s.businessName} — Booking confirmed`,
              `Hi ${b.name},\n\nYour booking is confirmed.\nReference: ${id}\nDate: ${b.date} (${s.timezone})\n${slotSummary(s, slots)}\nTotal: ${new Intl.NumberFormat("en", { style: "currency", currency: s.currency }).format(total / 100)} — pay at the venue.\n\nManage your booking:\n${appBase(req)}/manage-booking?token=${token}\n\n${s.address}\n${s.phone}`,
            );
          await c.commit();
        } catch (e) {
          await c.rollback();
          if ((e as { code?: string }).code === "ER_DUP_ENTRY")
            return reply({ error: "One of those times is already booked." }, 409);
          throw e;
        } finally {
          c.release();
        }
        after(() => flushMail().then(() => {}));
        if (b.sendConfirmation)
          after(() =>
            notifyBySms(
              s,
              b.phone,
              `${s.businessName}: your booking is confirmed for ${b.date}, ${slotSummary(s, slots)}. Ref ${id.slice(0, 8)}.`,
            ),
          );
        await logActivity(req, {
          actorType: "admin",
          actor: me.email,
          action: "booking_created_by_staff",
          target: id,
          details: {
            customer: b.name,
            phone: b.phone,
            date: b.date,
            times: slotSummary(s, slots),
            total: total / 100,
          },
        });
        return reply({ id, total }, 201);
      }
      if (path === "admin/bookings/update" && req.method === "POST") {
        const body = z
          .object({
            id: z.uuid(),
            details: z
              .object({
                name: z.string().trim().min(2).max(120),
                email: z.email().max(254),
                phone: z.string().trim().min(5).max(60),
                notes: z.string().max(2000).default(""),
              })
              .optional(),
            schedule: z
              .object({
                date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
                slots: slotSchema,
              })
              .optional(),
          })
          .parse(await req.json());
        const perms = (await permissionsOf(me))!;
        if (body.details && !perms.editDetails) return noPermission("editDetails");
        const s = await settings();
        const c = await db().getConnection();
        let bk: RowDataPacket | undefined;
        let newSlots: Slot[] = [];
        let total = 0;
        let scheduleChanged = false;
        const changes: Record<string, unknown> = {};
        try {
          await c.beginTransaction();
          const [rows] = await c.query<RowDataPacket[]>(
            "SELECT * FROM bookings WHERE id=? FOR UPDATE",
            [body.id],
          );
          bk = rows[0];
          if (!bk || bk.status !== "confirmed") {
            await c.rollback();
            return reply({ error: "Only confirmed bookings can be edited" }, 400);
          }
          if (body.schedule) {
            const oldSlots: Slot[] = parseJSON(bk.slots);
            const key = (x: Slot) => `${x.bayId}:${x.minute}`;
            const oldKeys = new Set(oldSlots.map(key));
            const next = [...body.schedule.slots].sort(
              (a, z2) => a.bayId - z2.bayId || a.minute - z2.minute,
            );
            const newKeys = new Set(next.map(key));
            if (newKeys.size !== next.length)
              return (await c.rollback(), reply({ error: "Duplicate tee times" }, 400));
            const sameDate = body.schedule.date === bk.date;
            const added = sameDate ? next.filter((x) => !oldKeys.has(key(x))) : next;
            const removed = sameDate ? oldSlots.filter((x) => !newKeys.has(key(x))) : oldSlots;
            const oldBays = new Set(oldSlots.map((x) => x.bayId));
            const sameBays = next.every((x) => oldBays.has(x.bayId));
            if (added.length || removed.length) {
              scheduleChanged = true;
              // Which permission does this change need?
              const need: BookingPermission =
                !sameDate || !sameBays || (added.length && removed.length)
                  ? "changeTime"
                  : added.length
                    ? "extend"
                    : "reduce";
              const allowed =
                perms.changeTime ||
                (need === "extend" && perms.extend) ||
                (need === "reduce" && perms.reduce) ||
                (sameDate && sameBays && perms.extend && perms.reduce);
              if (!allowed) {
                await c.rollback();
                return noPermission(need);
              }
              if (
                added.length &&
                !validateSlots(body.schedule.date, added, s)
              ) {
                await c.rollback();
                return reply(
                  {
                    error:
                      "Those times aren't available: check opening hours, closed dates and that the time hasn't passed.",
                  },
                  400,
                );
              }
              await c.query("DELETE FROM reservations WHERE booking_id=?", [bk.id]);
              for (const x of next)
                await c.query(
                  "INSERT INTO reservations(date,bay_id,minute,booking_id) VALUES(?,?,?,?)",
                  [body.schedule.date, x.bayId, x.minute, bk.id],
                );
              newSlots = next;
              total = next.reduce((sum, x) => sum + slotPrice(x, body.schedule!.date, s), 0);
              await c.query("UPDATE bookings SET date=?,slots=?,total=? WHERE id=?", [
                body.schedule.date,
                JSON.stringify(next),
                total,
                bk.id,
              ]);
              changes.from = `${bk.date} ${slotSummary(s, oldSlots)}`;
              changes.to = `${body.schedule.date} ${slotSummary(s, next)}`;
              changes.change = need;
            }
          }
          if (body.details) {
            const d = body.details;
            for (const k of ["name", "email", "phone", "notes"] as const)
              if ((bk[k] || "") !== d[k]) changes[k] = { from: bk[k], to: d[k] };
            await c.query("UPDATE bookings SET name=?,email=?,phone=?,notes=? WHERE id=?", [
              d.name,
              d.email,
              d.phone,
              d.notes,
              bk.id,
            ]);
          }
          if (scheduleChanged) {
            const to = body.details?.email || bk.email;
            const name = body.details?.name || bk.name;
            await queueMail(
              c,
              bk.id,
              "changed",
              to,
              `${s.businessName} — Booking updated`,
              `Hi ${name},\n\nYour booking has been updated by the venue.\nDate: ${body.schedule!.date}\n${slotSummary(s, newSlots)}\nTotal: ${new Intl.NumberFormat("en", { style: "currency", currency: s.currency }).format(total / 100)} — pay at the venue.\nReference: ${bk.id}\n\n${s.address}\n${s.phone}`,
            );
          }
          await c.commit();
        } catch (e) {
          await c.rollback();
          if ((e as { code?: string }).code === "ER_DUP_ENTRY")
            return reply(
              { error: "One of those times is already booked by someone else." },
              409,
            );
          throw e;
        } finally {
          c.release();
        }
        const b0 = bk!;
        if (scheduleChanged) {
          after(() => flushMail().then(() => {}));
          after(() =>
            notifyBySms(
              s,
              body.details?.phone || b0.phone,
              `${s.businessName}: your booking is now ${body.schedule!.date}, ${slotSummary(s, newSlots)}.`,
            ),
          );
        }
        if (Object.keys(changes).length)
          await logActivity(req, {
            actorType: "admin",
            actor: me.email,
            action: "booking_edited",
            target: b0.id,
            details: changes,
          });
        return reply({ ok: true });
      }
      if (path === "admin/cancel" && req.method === "POST") {
        const { id } = z.object({ id: z.uuid() }).parse(await req.json());
        if (!(await permissionsOf(me))!.cancel) return noPermission("cancel");
        const c = await db().getConnection();
        try {
          await c.beginTransaction();
          const [rows] = await c.query<RowDataPacket[]>(
            "SELECT * FROM bookings WHERE id=? FOR UPDATE",
            [id],
          );
          if (!rows[0]) {
            await c.rollback();
            return reply({ error: "Booking not found" }, 404);
          }
          await c.query("DELETE FROM reservations WHERE booking_id=?", [id]);
          await c.query("UPDATE bookings SET status='cancelled' WHERE id=?", [
            id,
          ]);
          if (rows[0].status === "confirmed")
            await queueMail(
              c,
              id,
              "cancelled",
              rows[0].email,
              "Booking cancelled",
              `Your booking ${id} on ${rows[0].date} has been cancelled by the venue. Please contact the venue with any questions.`,
            );
          await c.commit();
          after(() => flushMail().then(() => {}));
          if (rows[0].status === "confirmed") {
            const st = await settings();
            after(() =>
              notifyBySms(
                st,
                rows[0].phone,
                `${st.businessName}: your booking on ${rows[0].date} has been cancelled by the venue. Questions? Call ${st.phone}.`,
              ),
            );
          }
          await logActivity(req, {
            actorType: "admin",
            action: "booking_cancelled_by_admin",
            target: id,
            details: { customer: rows[0].email, date: rows[0].date },
          });
          return reply({ ok: true });
        } catch (e) {
          await c.rollback();
          throw e;
        } finally {
          c.release();
        }
      }
    }
    return reply({ error: "Not found" }, 404);
  } catch (e) {
    if (e instanceof z.ZodError)
      return reply(
        {
          error: e.issues
            .map((i) => `${i.path.join(".")}: ${i.message}`)
            .join("; "),
        },
        400,
      );
    console.error(
      "Request failed",
      e instanceof Error ? e.message : "Unknown error",
    );
    return reply(
      {
        error: hasDatabaseConfiguration()
          ? "The request could not be completed. Please try again."
          : "Booking is not live yet. Configure the database to accept reservations.",
      },
      503,
    );
  }
}
export const GET = handler;
export const POST = handler;
export const PUT = handler;
