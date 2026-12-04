import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { createHash, timingSafeEqual } from "node:crypto";
import { db } from "./db";
function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32)
    throw new Error("Set SESSION_SECRET to at least 32 characters");
  return new TextEncoder().encode(s);
}
export async function isAdmin() {
  try {
    const t = (await cookies()).get("admin_session")?.value;
    if (!t) return false;
    const { payload } = await jwtVerify(t, secret(), {
      issuer: "golf-booking",
      audience: "admin",
    });
    return payload.role === "admin";
  } catch {
    return false;
  }
}
export async function signIn(email: string, password: string) {
  const compare = (a: string, b: string) =>
    timingSafeEqual(
      createHash("sha256").update(a).digest(),
      createHash("sha256").update(b).digest(),
    );
  if (
    !process.env.ADMIN_PASSWORD ||
    !process.env.ADMIN_EMAIL ||
    !compare(email, process.env.ADMIN_EMAIL) ||
    !compare(password, process.env.ADMIN_PASSWORD)
  )
    return false;
  const token = await new SignJWT({ role: "admin" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer("golf-booking")
    .setAudience("admin")
    .setIssuedAt()
    .setExpirationTime("8h")
    .sign(secret());
  (await cookies()).set("admin_session", token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 28800,
  });
  return true;
}
export async function limit(key: string, max = 10) {
  const id = createHash("sha256").update(key).digest("hex");
  const now = Date.now();
  await db().query(
    "INSERT INTO rate_limits(id,hits,expires_at) VALUES(?,1,?) ON DUPLICATE KEY UPDATE hits=IF(expires_at<?,1,hits+1), expires_at=IF(expires_at<?,?,expires_at)",
    [id, now + 900000, now, now, now + 900000],
  );
  const [rows] = await db().query<import("mysql2").RowDataPacket[]>(
    "SELECT hits FROM rate_limits WHERE id=?",
    [id],
  );
  return rows[0].hits <= max;
}
