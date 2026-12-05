import type { NextRequest } from "next/server";
import { db } from "./db";
import { hasDatabaseConfiguration } from "./database-config.mjs";

export type ActorType = "admin" | "customer" | "system";

let ready: Promise<unknown> | undefined;
function ensureTable() {
  return (ready ??= db()
    .query(
      `CREATE TABLE IF NOT EXISTS activity_log (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        actor_type VARCHAR(20) NOT NULL,
        actor VARCHAR(254) NOT NULL DEFAULT '',
        action VARCHAR(60) NOT NULL,
        target VARCHAR(80) NOT NULL DEFAULT '',
        details TEXT,
        ip VARCHAR(64) NOT NULL DEFAULT '',
        user_agent VARCHAR(255) NOT NULL DEFAULT '',
        INDEX(created_at), INDEX(actor_type), INDEX(action), INDEX(target)
      )`,
    )
    .catch((e) => {
      ready = undefined;
      throw e;
    }));
}

export function clientInfo(req: NextRequest) {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    req.headers.get("x-real-ip") ||
    "";
  return {
    ip: ip.slice(0, 64),
    userAgent: (req.headers.get("user-agent") || "").slice(0, 255),
  };
}

/** Records an activity. Never throws: logging must not break a request. */
export async function logActivity(
  req: NextRequest | null,
  entry: {
    actorType: ActorType;
    actor?: string;
    action: string;
    target?: string;
    details?: Record<string, unknown> | string;
  },
) {
  if (!hasDatabaseConfiguration()) return;
  try {
    await ensureTable();
    const info = req ? clientInfo(req) : { ip: "", userAgent: "" };
    await db().query(
      "INSERT INTO activity_log(actor_type,actor,action,target,details,ip,user_agent) VALUES(?,?,?,?,?,?,?)",
      [
        entry.actorType,
        (
          entry.actor ||
          (entry.actorType === "admin" ? process.env.ADMIN_EMAIL || "admin" : "")
        )
          .trim()
          .slice(0, 254),
        entry.action.slice(0, 60),
        (entry.target || "").slice(0, 80),
        entry.details === undefined
          ? null
          : typeof entry.details === "string"
            ? entry.details
            : JSON.stringify(entry.details),
        info.ip,
        info.userAgent,
      ],
    );
  } catch (e) {
    console.error("[activity] failed to log", entry.action, e);
  }
}

export async function listActivity(f: {
  actorType?: string;
  q?: string;
  from?: string;
  to?: string;
  limit?: number;
}) {
  await ensureTable();
  const where: string[] = [];
  const args: unknown[] = [];
  if (f.actorType && ["admin", "customer", "system"].includes(f.actorType)) {
    where.push("actor_type=?");
    args.push(f.actorType);
  }
  if (f.q) {
    where.push("(actor LIKE ? OR action LIKE ? OR target LIKE ? OR details LIKE ? OR ip LIKE ?)");
    const like = `%${f.q}%`;
    args.push(like, like, like, like, like);
  }
  if (f.from && /^\d{4}-\d{2}-\d{2}$/.test(f.from)) {
    where.push("created_at>=?");
    args.push(`${f.from} 00:00:00`);
  }
  if (f.to && /^\d{4}-\d{2}-\d{2}$/.test(f.to)) {
    where.push("created_at<=?");
    args.push(`${f.to} 23:59:59`);
  }
  const lim = Math.min(Math.max(f.limit || 200, 1), 1000);
  const [rows] = await db().query<import("mysql2").RowDataPacket[]>(
    `SELECT id,created_at,actor_type,actor,action,target,details,ip,user_agent FROM activity_log ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY id DESC LIMIT ${lim}`,
    args,
  );
  return rows;
}
