import type { RowDataPacket, ResultSetHeader } from "mysql2/promise";
import { db } from "./db";

/**
 * Images uploaded in Admin are stored in the database (not on disk), so they
 * survive redeploys on Hostinger. They are served from /api/media/<id>.
 */
let ready: Promise<unknown> | undefined;
function ensureTable() {
  return (ready ??= db()
    .query(
      `CREATE TABLE IF NOT EXISTS media (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(200) NOT NULL DEFAULT '',
        mime VARCHAR(60) NOT NULL,
        bytes INT NOT NULL,
        data MEDIUMBLOB NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )`,
    )
    .catch((e) => {
      ready = undefined;
      throw e;
    }));
}

export const MEDIA_MAX_BYTES = 5 * 1024 * 1024;
export const MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"];

export async function saveMedia(name: string, mime: string, data: Buffer) {
  await ensureTable();
  const [r] = await db().query<ResultSetHeader>(
    "INSERT INTO media(name,mime,bytes,data) VALUES(?,?,?,?)",
    [name.slice(0, 200), mime, data.length, data],
  );
  return r.insertId;
}

export async function getMedia(id: number) {
  await ensureTable();
  const [rows] = await db().query<RowDataPacket[]>(
    "SELECT mime,data FROM media WHERE id=?",
    [id],
  );
  return rows[0] ? { mime: rows[0].mime as string, data: rows[0].data as Buffer } : null;
}
