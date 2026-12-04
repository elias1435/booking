import nodemailer from "nodemailer";
import { randomUUID } from "node:crypto";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { db } from "./db";
const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
export async function queueMail(
  c: PoolConnection,
  bookingId: string,
  kind: string,
  to: string,
  subject: string,
  text: string,
) {
  await c.query(
    "INSERT INTO mail_queue(id,booking_id,kind,payload) VALUES(?,?,?,?)",
    [randomUUID(), bookingId, kind, JSON.stringify({ to, subject, text })],
  );
}
export async function flushMail() {
  if (
    !process.env.SMTP_HOST ||
    !process.env.SMTP_USER ||
    !process.env.SMTP_PASSWORD
  )
    return { configured: false, sent: 0 };
  const c = await db().getConnection();
  let sent = 0;
  try {
    const [lock] = await c.query<RowDataPacket[]>(
      "SELECT GET_LOCK('booking_mail',0) acquired",
    );
    if (!lock[0].acquired) return { configured: true, sent };
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 465),
      secure: Number(process.env.SMTP_PORT || 465) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
      connectionTimeout: 10000,
      socketTimeout: 15000,
    });
    const [rows] = await c.query<RowDataPacket[]>(
      "SELECT * FROM mail_queue WHERE sent_at IS NULL AND attempts<5 ORDER BY created_at LIMIT 10",
    );
    for (const row of rows) {
      try {
        const p =
          typeof row.payload === "string"
            ? JSON.parse(row.payload)
            : row.payload;
        await transport.sendMail({
          from: process.env.SMTP_FROM || process.env.SMTP_USER,
          ...p,
          html: `<div style="font-family:Arial;max-width:600px;line-height:1.7"><h2>${escape(p.subject)}</h2><p style="white-space:pre-line">${escape(p.text)}</p></div>`,
        });
        await c.query(
          "UPDATE mail_queue SET sent_at=NOW(),attempts=attempts+1,last_error=NULL WHERE id=?",
          [row.id],
        );
        sent++;
      } catch {
        await c.query(
          "UPDATE mail_queue SET attempts=attempts+1,last_error=? WHERE id=?",
          ["Delivery failed; check SMTP settings.", row.id],
        );
      }
    }
    return { configured: true, sent };
  } finally {
    await c.query("SELECT RELEASE_LOCK('booking_mail')").catch(() => {});
    c.release();
  }
}
