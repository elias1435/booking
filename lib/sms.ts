/**
 * Text notifications through Flowroute (https://developer.flowroute.com).
 * Credentials come from Hostinger environment variables so they are never
 * shown in the admin panel:
 *   FLOWROUTE_ACCESS_KEY, FLOWROUTE_SECRET_KEY, FLOWROUTE_FROM (e.g. +14035550100)
 * Sending is switched on with "Text (SMS) notifications" in Admin > Settings.
 */
import type { Settings } from "./config";

export function smsConfigured() {
  return !!(
    process.env.FLOWROUTE_ACCESS_KEY &&
    process.env.FLOWROUTE_SECRET_KEY &&
    process.env.FLOWROUTE_FROM
  );
}

/** Converts a North American or international number to E.164 (+1…). */
export function toE164(phone: string) {
  const raw = (phone || "").trim();
  const digits = raw.replace(/\D/g, "");
  if (raw.startsWith("+") && digits.length >= 8) return `+${digits}`;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return null;
}

export async function sendSms(
  s: Settings,
  to: string,
  body: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!s.smsEnabled) return { ok: false, error: "disabled" };
  if (!smsConfigured()) return { ok: false, error: "not configured" };
  const number = toE164(to);
  const from = toE164(process.env.FLOWROUTE_FROM || "");
  if (!number || !from) return { ok: false, error: "invalid number" };
  const base = process.env.APP_URL?.replace(/\/+$/, "");
  try {
    const r = await fetch("https://api.flowroute.com/v2.2/messages", {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(
          `${process.env.FLOWROUTE_ACCESS_KEY}:${process.env.FLOWROUTE_SECRET_KEY}`,
        ).toString("base64")}`,
        "Content-Type": "application/vnd.api+json",
      },
      body: JSON.stringify({
        data: {
          type: "message",
          attributes: {
            to: number,
            from,
            body: body.slice(0, 1500),
            ...(base ? { dlr_callback: `${base}/api/sms/dlr` } : {}),
          },
        },
      }),
    });
    if (!r.ok) {
      const t = await r.text();
      console.error("[sms] Flowroute error", r.status, t.slice(0, 300));
      return { ok: false, error: `HTTP ${r.status}` };
    }
    return { ok: true };
  } catch (e) {
    console.error("[sms] failed", e);
    return { ok: false, error: (e as Error).message };
  }
}

/** Sends the customer text and (if set) the admin text. Never throws. */
export async function notifyBySms(
  s: Settings,
  customerPhone: string,
  customerText: string,
  adminText?: string,
) {
  if (!s.smsEnabled) return;
  await sendSms(s, customerPhone, customerText);
  if (adminText && s.smsAdminPhone) await sendSms(s, s.smsAdminPhone, adminText);
}
