/**
 * Text notifications through Flowroute (https://developer.flowroute.com).
 * Credentials come from Hostinger environment variables so they are never
 * shown in the admin panel:
 *   FLOWROUTE_ACCESS_KEY, FLOWROUTE_SECRET_KEY, FLOWROUTE_FROM (e.g. +14035550100)
 * Sending is switched on with "Text (SMS) notifications" in Admin > Settings.
 */
import type { Settings } from "./config";
import { logActivity } from "./activity";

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

export type SmsResult = { ok: boolean; error?: string; status?: number; detail?: string };

/** Sends one text and records the outcome in Admin > Activity. */
export async function sendSms(
  s: Settings,
  to: string,
  body: string,
  purpose = "notification",
): Promise<SmsResult> {
  const result = await deliver(s, to, body);
  const digits = (to || "").replace(/\D/g, "");
  await logActivity(null, {
    actorType: "system",
    action: result.ok ? "sms_sent" : "sms_failed",
    target: digits ? `…${digits.slice(-4)}` : "(no number)",
    details: {
      purpose,
      ...(result.ok ? {} : { error: result.error }),
      ...(result.status ? { status: result.status } : {}),
      ...(result.detail ? { response: result.detail } : {}),
    },
  });
  return result;
}

async function deliver(s: Settings, to: string, body: string): Promise<SmsResult> {
  if (!s.smsEnabled)
    return { ok: false, error: "Text notifications are switched off in Settings" };
  const missing = ["FLOWROUTE_ACCESS_KEY", "FLOWROUTE_SECRET_KEY", "FLOWROUTE_FROM"].filter(
    (k) => !process.env[k],
  );
  if (missing.length)
    return { ok: false, error: `Missing in Hostinger: ${missing.join(", ")}` };
  const number = toE164(to);
  if (!number) return { ok: false, error: `Phone number not valid: "${to}"` };
  const from = toE164(process.env.FLOWROUTE_FROM || "");
  if (!from)
    return {
      ok: false,
      error: `FLOWROUTE_FROM is not a valid number: "${process.env.FLOWROUTE_FROM}"`,
    };
  const base = process.env.APP_URL?.replace(/\/+$/, "");
  try {
    const r = await fetch("https://api.flowroute.com/v2.2/messages", {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(
          `${(process.env.FLOWROUTE_ACCESS_KEY || "").trim()}:${(process.env.FLOWROUTE_SECRET_KEY || "").trim()}`,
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
    const text = (await r.text()).slice(0, 500);
    if (!r.ok) {
      console.error("[sms] Flowroute error", r.status, text);
      const hint =
        r.status === 401
          ? "Flowroute rejected the access key / secret key"
          : r.status === 403
            ? "Flowroute refused the request (is the From number SMS-enabled on your account?)"
            : r.status === 422 || r.status === 400
              ? "Flowroute rejected the message (check the From/To numbers)"
              : `Flowroute error ${r.status}`;
      return { ok: false, error: hint, status: r.status, detail: text };
    }
    return { ok: true, status: r.status };
  } catch (e) {
    console.error("[sms] failed", e);
    return { ok: false, error: `Could not reach Flowroute: ${(e as Error).message}` };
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
  await sendSms(s, customerPhone, customerText, "customer");
  if (adminText && s.smsAdminPhone)
    await sendSms(s, s.smsAdminPhone, adminText, "admin");
}
