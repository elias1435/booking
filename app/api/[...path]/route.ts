import { NextRequest, NextResponse, after } from "next/server";
import { cookies } from "next/headers";
import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";
import type { RowDataPacket } from "mysql2/promise";
import { db, settings } from "@/lib/db";
import { hasDatabaseConfiguration } from "@/lib/database-config.mjs";
import { settingsSchema } from "@/lib/config";
import { isAdmin, limit, signIn } from "@/lib/auth";
import { queueMail, flushMail } from "@/lib/mail";
import { logActivity, listActivity } from "@/lib/activity";
import {
  validateDate,
  validateSlots,
  slotPrice,
  slotStart,
  timeLabel,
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
async function handler(
  req: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  try {
    const path = (await params).path.join("/");
    const admin = await isAdmin();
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
        settings: await settings(),
        databaseReady: hasDatabaseConfiguration(),
      });
    if (path === "availability" && req.method === "GET") {
      const s = await settings();
      const date = req.nextUrl.searchParams.get("date") || "";
      if (!validateDate(date, s)) return reply({ reserved: [], closed: true });
      if (!hasDatabaseConfiguration())
        return reply({ reserved: [], preview: true });
      const [reserved] = await db().query<RowDataPacket[]>(
        "SELECT bay_id AS bayId,minute FROM reservations WHERE date=?",
        [date],
      );
      return reply({ reserved });
    }
    if (path === "session" && req.method === "GET") return reply({ admin });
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
          ? undefined
          : {
              reason: result.reason,
              // Length only (never the password) to help spot .env issues.
              configuredPasswordLength: (process.env.ADMIN_PASSWORD || "")
                .length,
              enteredPasswordLength: b.password.length,
            },
      });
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
      const c = await db().getConnection();
      const id = randomUUID(),
        token = randomBytes(32).toString("hex");
      const total = b.slots.reduce((sum, x) => sum + slotPrice(x.minute, s), 0);
      try {
        await c.beginTransaction();
        await c.query(
          "INSERT INTO bookings(id,token_hash,date,name,email,phone,notes,slots,total,currency) VALUES(?,?,?,?,?,?,?,?,?,?)",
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
          ],
        );
        for (const slot of [...b.slots].sort(
          (a, b) => a.bayId - b.bayId || a.minute - b.minute,
        ))
          await c.query(
            "INSERT INTO reservations(date,bay_id,minute,booking_id) VALUES(?,?,?,?)",
            [b.date, slot.bayId, slot.minute, id],
          );
        const url = `${process.env.APP_URL || req.nextUrl.origin}/manage-booking?token=${token}`;
        const detail = b.slots
          .map(
            (x) =>
              `${s.bays.find((y) => y.id === x.bayId)?.name}: ${timeLabel(x.minute)} – ${timeLabel(x.minute + 30)}`,
          )
          .join("\n");
        await queueMail(
          c,
          id,
          "confirmation",
          b.email,
          `${s.businessName} — Booking confirmed`,
          `Hi ${b.name},\n\nYour booking is confirmed.\nReference: ${id}\nDate: ${b.date} (${s.timezone})\n${detail}\nTotal: ${new Intl.NumberFormat("en", { style: "currency", currency: s.currency }).format(total / 100)} — pay at the venue.\n\nManage or cancel your booking:\n${url}\n\n${s.address}\n${s.phone}\n${s.contactEmail}`,
        );
        const notifyTo = s.notificationEmail || s.contactEmail;
        if (notifyTo && notifyTo !== "bookings@example.com")
          await queueMail(
            c,
            id,
            "admin",
            notifyTo,
            `${s.businessName} — New booking`,
            `${b.name}\n${b.email}\n${b.phone}\n${b.date}\n${detail}\nNotes: ${b.notes}\nReference: ${id}`,
          );
        await c.commit();
        after(() => flushMail().then(() => {}));
        await logActivity(req, {
          actorType: "customer",
          actor: b.email,
          action: "booking_created",
          target: id,
          details: {
            name: b.name,
            phone: b.phone,
            date: b.date,
            slots: b.slots.length,
            total: total / 100,
            currency: s.currency,
          },
        });
        return reply(
          { id, token, total, currency: s.currency, emailQueued: true },
          201,
        );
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
        ? reply({ booking: safeBooking(rows[0]), settings: await settings() })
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
            (sum, x) => sum + slotPrice(x.minute, s),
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
      if (!admin) return reply({ error: "Please sign in" }, 401);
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
      if (path === "admin/cancel" && req.method === "POST") {
        const { id } = z.object({ id: z.uuid() }).parse(await req.json());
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
