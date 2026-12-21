import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { createHash, timingSafeEqual } from "node:crypto";
import { db } from "./db";
import { checkAdminUser, getAdminUser } from "./admin-users";
function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32)
    throw new Error("Set SESSION_SECRET to at least 32 characters");
  return new TextEncoder().encode(s);
}
export type AdminSession = {
  email: string;
  role: "admin" | "staff";
  uid: number; // 0 = backup login from Hostinger environment variables
  /** The user's own booking permissions (null = Management defaults). */
  ownPermissions?: Record<string, boolean> | null;
};
export async function currentAdmin(): Promise<AdminSession | null> {
  try {
    const t = (await cookies()).get("admin_session")?.value;
    if (!t) return null;
    const { payload } = await jwtVerify(t, secret(), {
      issuer: "golf-booking",
      audience: "admin",
    });
    if (payload.role !== "admin" && payload.role !== "staff") return null;
    const uid = Number(payload.uid || 0);
    // Database users: re-check they still exist and are active.
    if (uid) {
      const u = await getAdminUser(uid);
      if (!u || !u.active) return null;
      return { email: u.email, role: u.role, uid, ownPermissions: u.permissions };
    }
    return { email: String(payload.sub || ""), role: "admin", uid: 0 };
  } catch {
    return null;
  }
}
export async function isAdmin() {
  return !!(await currentAdmin());
}
/** Trims whitespace and one pair of surrounding quotes pasted into a panel. */
function envValue(name: string) {
  let v = (process.env[name] || "").trim();
  if (v.length >= 2 && /^(["']).*\1$/.test(v)) v = v.slice(1, -1);
  return v;
}
export type SignInResult =
  | { ok: true; session: AdminSession; via: "database" | "environment" }
  | {
      ok: false;
      reason: "not_configured" | "wrong_email" | "wrong_password" | "disabled";
      via?: "database" | "environment";
    };
export async function signIn(
  email: string,
  password: string,
): Promise<SignInResult> {
  const compare = (a: string, b: string) =>
    timingSafeEqual(
      createHash("sha256").update(a).digest(),
      createHash("sha256").update(b).digest(),
    );
  let result: SignInResult | null = null;
  // 1) Admin users managed in Admin > Users.
  const dbUser = await checkAdminUser(email, password).catch(() => null);
  if (dbUser?.found && dbUser.ok && dbUser.user)
    result = {
      ok: true,
      via: "database",
      session: { email: dbUser.user.email, role: dbUser.user.role, uid: dbUser.user.id },
    };
  // 2) Backup login from the ADMIN_EMAIL / ADMIN_PASSWORD variables.
  if (!result) {
    const adminEmail = envValue("ADMIN_EMAIL").toLowerCase();
    const adminPassword = envValue("ADMIN_PASSWORD");
    const emailOk = !!adminEmail && compare(email.trim().toLowerCase(), adminEmail);
    const passwordOk =
      !!adminPassword &&
      (compare(password, adminPassword) || compare(password.trim(), adminPassword));
    if (emailOk && passwordOk)
      result = {
        ok: true,
        via: "environment",
        session: { email: adminEmail, role: "admin", uid: 0 },
      };
    else if (dbUser?.found)
      result = {
        ok: false,
        via: "database",
        reason: dbUser.reason === "disabled" ? "disabled" : "wrong_password",
      };
    else if (!adminEmail || !adminPassword)
      result = { ok: false, reason: "not_configured" };
    else
      result = {
        ok: false,
        via: "environment",
        reason: emailOk ? "wrong_password" : "wrong_email",
      };
  }
  if (!result) return { ok: false, reason: "not_configured" };
  if (!result.ok) return result;
  const token = await new SignJWT({ role: result.session.role, uid: result.session.uid })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(result.session.email)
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
  return result;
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
