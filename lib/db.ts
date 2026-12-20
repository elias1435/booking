import mysql from "mysql2/promise";
import { defaults, settingsSchema, type Settings } from "./config";
import {
  databaseOptions,
  hasDatabaseConfiguration,
} from "./database-config.mjs";
let pool: mysql.Pool | undefined;
export function db() {
  return (pool ??= mysql.createPool({
    ...databaseOptions(),
    connectionLimit: 8,
    dateStrings: true,
    timezone: "Z",
  }));
}
export async function closeDatabase() {
  if (pool) {
    const existing = pool;
    pool = undefined;
    await existing.end();
  }
}
export async function settings(): Promise<Settings> {
  if (!hasDatabaseConfiguration()) return defaults;
  const [rows] = await db().query<mysql.RowDataPacket[]>(
    "SELECT value FROM settings WHERE id=1",
  );
  if (!rows.length) return defaults;
  const stored =
    typeof rows[0].value === "string"
      ? JSON.parse(rows[0].value)
      : rows[0].value;
  // Values that came from the original placeholder defaults are replaced
  // with the current business details.
  // An old personal address saved as the public contact email keeps
  // receiving booking notifications (editable in Admin → Settings) but is
  // no longer shown on the website.
  if (
    stored.contactEmail === "elias1435@gmail.com" &&
    !stored.notificationEmail
  )
    stored.notificationEmail = stored.contactEmail;
  const legacy: Record<string, unknown[]> = {
    contactEmail: ["elias1435@gmail.com", "bookings@example.com"],
    phone: [""],
    address: [""],
    logoUrl: [""],
    heroUrl: [
      "",
      "https://udrgolf.com/wp-content/uploads/2026/08/udr-gallery2-4.png",
    ],
    posterUrl: [
      "",
      "https://luxegolflethbridge.ca/img/Luxe_4th_anniversary_poster.png",
    ],
    closeHour: [23],
    // Opening moved from 10 AM to 9 AM.
    openHour: [10],
    hours: [
      "",
      "Sunday – Thursday: 10 AM – 10 PM\nFriday – Saturday: 10 AM – 12 AM",
    ],
  };
  for (const [key, old] of Object.entries(legacy))
    if (key in stored && old.includes(stored[key])) delete stored[key];
  // Old pricing defaults ($45 / $30 happy hour 10–14) → new Luxe pricing.
  if (stored.hourlyRate === 45 && stored.happyHourlyRate === 30) {
    delete stored.hourlyRate;
    delete stored.happyHourlyRate;
    delete stored.happyStart;
    delete stored.happyEnd;
  }
  // Old 6-bay template → Luxe layout (bays 1–3 private, 4–5 open space).
  // Matches the template's first six bays (private, open, open, private,
  // private, open + Bay 6 right-handed), even if extra bays were added.
  const template = ["private", "open", "open", "private", "private", "open"];
  if (
    Array.isArray(stored.bays) &&
    stored.bays.length >= 6 &&
    template.every((t, i) => stored.bays[i]?.type === t) &&
    stored.bays[5]?.rightHandOnly === true
  )
    delete stored.bays;
  if (Array.isArray(stored.policies))
    stored.policies = stored.policies.filter(
      (p: { title?: string }) => p?.title !== "Bay 6",
    );
  return settingsSchema.parse({
    ...defaults,
    ...stored,
    labels: { ...defaults.labels, ...stored.labels },
    colors: { ...defaults.colors, ...stored.colors },
  });
}
export async function initialize() {
  await db().query(
    `CREATE TABLE IF NOT EXISTS settings (id INT PRIMARY KEY,value JSON NOT NULL)`,
  );
  await db().query(
    `CREATE TABLE IF NOT EXISTS bookings (id VARCHAR(36) PRIMARY KEY, token_hash CHAR(64) NOT NULL, date CHAR(10) NOT NULL, name VARCHAR(120) NOT NULL,email VARCHAR(254) NOT NULL,phone VARCHAR(60) NOT NULL,notes TEXT,slots JSON NOT NULL,total INT NOT NULL,currency CHAR(3) NOT NULL,status VARCHAR(20) NOT NULL DEFAULT 'confirmed',created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, INDEX(date),INDEX(email))`,
  );
  await db().query(
    `CREATE TABLE IF NOT EXISTS reservations (date CHAR(10) NOT NULL,bay_id INT NOT NULL,minute INT NOT NULL,booking_id VARCHAR(36) NOT NULL,PRIMARY KEY(date,bay_id,minute),FOREIGN KEY(booking_id) REFERENCES bookings(id))`,
  );
  await db().query(
    `CREATE TABLE IF NOT EXISTS mail_queue (id VARCHAR(36) PRIMARY KEY,booking_id VARCHAR(36) NOT NULL,kind VARCHAR(30) NOT NULL,payload JSON NOT NULL,attempts INT DEFAULT 0,sent_at TIMESTAMP NULL,last_error TEXT,created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)`,
  );
  await db().query(
    `CREATE TABLE IF NOT EXISTS rate_limits (id CHAR(64) PRIMARY KEY,hits INT NOT NULL,expires_at BIGINT NOT NULL)`,
  );
  await db().query("INSERT IGNORE INTO settings (id,value) VALUES(1,?)", [
    JSON.stringify(defaults),
  ]);
}
