import { settings } from "./db";
import { defaults, type Settings } from "./config";

export const dollars = (n: number) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
export const hourLabel = (h: number) =>
  h === 0 || h === 24 ? "12 AM" : h === 12 ? "12 PM" : h > 12 ? `${h - 12} PM` : `${h} AM`;

/** Settings for server-rendered pages; falls back to defaults without a DB. */
export async function loadSettings(): Promise<Settings> {
  try {
    return await settings();
  } catch {
    return defaults;
  }
}
