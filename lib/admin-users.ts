import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import { db } from "./db";

export type AdminRole = "admin" | "staff";
export type AdminUser = {
  id: number;
  email: string;
  name: string;
  role: AdminRole;
  active: boolean;
  last_login: string | null;
  created_at: string;
  /** Own booking permissions; null = use the Management defaults. */
  permissions: Record<string, boolean> | null;
};

let ready: Promise<unknown> | undefined;
export function ensureAdminTable() {
  return (ready ??= db()
    .query(
      `CREATE TABLE IF NOT EXISTS admin_users (
        id INT AUTO_INCREMENT PRIMARY KEY,
        email VARCHAR(254) NOT NULL UNIQUE,
        name VARCHAR(120) NOT NULL DEFAULT '',
        password_hash VARCHAR(255) NOT NULL,
        role VARCHAR(20) NOT NULL DEFAULT 'admin',
        active TINYINT(1) NOT NULL DEFAULT 1,
        last_login TIMESTAMP NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )`,
    )
    .then(() =>
      db()
        .query("ALTER TABLE admin_users ADD COLUMN permissions TEXT NULL")
        .catch((e) => {
          if (e?.code !== "ER_DUP_FIELDNAME") throw e;
        }),
    )
    .catch((e) => {
      ready = undefined;
      throw e;
    }));
}

function scryptAsync(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, (err, key) => (err ? reject(err) : resolve(key))),
  );
}
export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt);
  return `scrypt$${salt.toString("hex")}$${key.toString("hex")}`;
}
async function verifyPassword(password: string, stored: string) {
  const [alg, saltHex, keyHex] = stored.split("$");
  if (alg !== "scrypt" || !saltHex || !keyHex) return false;
  const key = await scryptAsync(password, Buffer.from(saltHex, "hex"));
  const expected = Buffer.from(keyHex, "hex");
  return key.length === expected.length && timingSafeEqual(key, expected);
}

const toUser = (r: RowDataPacket): AdminUser => ({
  id: r.id,
  email: r.email,
  name: r.name,
  role: r.role === "staff" ? "staff" : "admin",
  active: !!r.active,
  last_login: r.last_login,
  created_at: r.created_at,
  permissions: (() => {
    if (!r.permissions) return null;
    try {
      return JSON.parse(r.permissions);
    } catch {
      return null;
    }
  })(),
});

export type CheckResult = {
  found: boolean;
  ok: boolean;
  reason?: "disabled" | "wrong_password";
  user?: AdminUser;
};
/** Returns the user if the email/password match an active account. */
export async function checkAdminUser(
  email: string,
  password: string,
): Promise<CheckResult> {
  await ensureAdminTable();
  const [rows] = await db().query<RowDataPacket[]>(
    "SELECT * FROM admin_users WHERE email=?",
    [email.trim().toLowerCase()],
  );
  const r = rows[0];
  if (!r) return { found: false, ok: false };
  if (!r.active) return { found: true, ok: false, reason: "disabled" };
  if (!(await verifyPassword(password, r.password_hash)))
    return { found: true, ok: false, reason: "wrong_password" };
  await db().query("UPDATE admin_users SET last_login=NOW() WHERE id=?", [r.id]);
  return { found: true, ok: true, user: toUser(r) };
}

export async function listAdminUsers() {
  await ensureAdminTable();
  const [rows] = await db().query<RowDataPacket[]>(
    "SELECT * FROM admin_users ORDER BY created_at",
  );
  return rows.map(toUser);
}

export async function createAdminUser(u: {
  email: string;
  name: string;
  password: string;
  role: AdminRole;
}) {
  await ensureAdminTable();
  await db().query(
    "INSERT INTO admin_users(email,name,password_hash,role,active) VALUES(?,?,?,?,1)",
    [u.email.trim().toLowerCase(), u.name, await hashPassword(u.password), u.role],
  );
}

export async function updateAdminUser(
  id: number,
  u: {
    name?: string;
    role?: AdminRole;
    active?: boolean;
    password?: string;
    permissions?: Record<string, boolean> | null;
  },
) {
  await ensureAdminTable();
  const sets: string[] = [];
  const args: unknown[] = [];
  if (u.name !== undefined) (sets.push("name=?"), args.push(u.name));
  if (u.role !== undefined) (sets.push("role=?"), args.push(u.role));
  if (u.active !== undefined) (sets.push("active=?"), args.push(u.active ? 1 : 0));
  if (u.password) (sets.push("password_hash=?"), args.push(await hashPassword(u.password)));
  if (u.permissions !== undefined)
    (sets.push("permissions=?"),
      args.push(u.permissions === null ? null : JSON.stringify(u.permissions)));
  if (!sets.length) return;
  await db().query(`UPDATE admin_users SET ${sets.join(",")} WHERE id=?`, [...args, id]);
}

export async function deleteAdminUser(id: number) {
  await ensureAdminTable();
  await db().query("DELETE FROM admin_users WHERE id=?", [id]);
}

export async function getAdminUser(id: number) {
  await ensureAdminTable();
  const [rows] = await db().query<RowDataPacket[]>(
    "SELECT * FROM admin_users WHERE id=?",
    [id],
  );
  return rows[0] ? toUser(rows[0]) : null;
}
