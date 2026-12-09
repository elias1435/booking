import type { RowDataPacket } from "mysql2/promise";
import { db } from "./db";
import type { Settings } from "./config";

export type Mode = "sandbox" | "live";
type Keys = { sandbox: Record<string, string>; live: Record<string, string> };
export type PaymentSecrets = { stripe: Keys; paypal: Keys };
const empty = (): PaymentSecrets => ({
  stripe: { sandbox: {}, live: {} },
  paypal: { sandbox: {}, live: {} },
});

/* ---------- storage (kept out of the public settings) ---------- */
let ready: Promise<unknown> | undefined;
export function ensurePaymentTables() {
  return (ready ??= (async () => {
    await db().query(
      "CREATE TABLE IF NOT EXISTS secure_settings (id INT PRIMARY KEY, value JSON NOT NULL)",
    );
    for (const col of [
      "payment_provider VARCHAR(20) NULL",
      "payment_mode VARCHAR(10) NULL",
      "payment_ref VARCHAR(120) NULL",
      "payment_status VARCHAR(20) NULL",
      "paid_at TIMESTAMP NULL",
    ])
      await db()
        .query(`ALTER TABLE bookings ADD COLUMN ${col}`)
        .catch((e) => {
          if (e?.code !== "ER_DUP_FIELDNAME") throw e;
        });
  })().catch((e) => {
    ready = undefined;
    throw e;
  }));
}
export async function getSecrets(): Promise<PaymentSecrets> {
  await ensurePaymentTables();
  const [rows] = await db().query<RowDataPacket[]>(
    "SELECT value FROM secure_settings WHERE id=1",
  );
  if (!rows.length) return empty();
  const v = typeof rows[0].value === "string" ? JSON.parse(rows[0].value) : rows[0].value;
  return {
    stripe: { sandbox: { ...v?.stripe?.sandbox }, live: { ...v?.stripe?.live } },
    paypal: { sandbox: { ...v?.paypal?.sandbox }, live: { ...v?.paypal?.live } },
  };
}
/** Saves keys. Empty strings keep the existing value. */
export async function saveSecrets(update: PaymentSecrets) {
  const cur = await getSecrets();
  for (const p of ["stripe", "paypal"] as const)
    for (const m of ["sandbox", "live"] as const)
      for (const [k, v] of Object.entries(update[p]?.[m] || {}))
        if (typeof v === "string" && v.trim()) cur[p][m][k] = v.trim();
  await db().query(
    "INSERT INTO secure_settings(id,value) VALUES(1,?) ON DUPLICATE KEY UPDATE value=VALUES(value)",
    [JSON.stringify(cur)],
  );
}
/** Masked view for the admin screen: never returns full secrets. */
export async function maskedSecrets() {
  const s = await getSecrets();
  const mask = (v?: string) => (v ? `••••${v.slice(-4)}` : "");
  const out = empty();
  for (const p of ["stripe", "paypal"] as const)
    for (const m of ["sandbox", "live"] as const)
      for (const [k, v] of Object.entries(s[p][m])) out[p][m][k] = mask(v);
  return out;
}

/* ---------- helpers ---------- */
const amountString = (cents: number) => (cents / 100).toFixed(2);
async function keysFor(provider: "stripe" | "paypal", mode: Mode) {
  const k = (await getSecrets())[provider][mode];
  if (provider === "stripe" && !k.secretKey)
    throw new Error(`Stripe ${mode} secret key is not set in Admin > Payments`);
  if (provider === "paypal" && (!k.clientId || !k.secret))
    throw new Error(`PayPal ${mode} client ID / secret is not set in Admin > Payments`);
  return k;
}

/* ---------- Stripe Checkout ---------- */
export async function stripeCheckout(o: {
  mode: Mode;
  bookingId: string;
  amount: number;
  currency: string;
  email: string;
  description: string;
  successUrl: string;
  cancelUrl: string;
}) {
  const { secretKey } = await keysFor("stripe", o.mode);
  const body = new URLSearchParams({
    mode: "payment",
    success_url: o.successUrl,
    cancel_url: o.cancelUrl,
    customer_email: o.email,
    client_reference_id: o.bookingId,
    "metadata[booking_id]": o.bookingId,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": o.currency.toLowerCase(),
    "line_items[0][price_data][unit_amount]": String(o.amount),
    "line_items[0][price_data][product_data][name]": o.description,
    expires_at: String(Math.floor(Date.now() / 1000) + 31 * 60),
  });
  const r = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
  const d = await r.json();
  if (!r.ok) throw new Error(`Stripe: ${d?.error?.message || r.status}`);
  return { ref: d.id as string, url: d.url as string };
}
export async function stripeVerify(mode: Mode, sessionId: string) {
  const { secretKey } = await keysFor("stripe", mode);
  const r = await fetch(
    `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
    { headers: { Authorization: `Bearer ${secretKey}` } },
  );
  const d = await r.json();
  if (!r.ok) throw new Error(`Stripe: ${d?.error?.message || r.status}`);
  return {
    paid: d.payment_status === "paid",
    bookingId: d.metadata?.booking_id as string,
    amount: d.amount_total as number,
    currency: String(d.currency || "").toUpperCase(),
  };
}

/* ---------- PayPal Orders v2 ---------- */
const paypalBase = (mode: Mode) =>
  mode === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";
async function paypalToken(mode: Mode) {
  const { clientId, secret } = await keysFor("paypal", mode);
  const r = await fetch(`${paypalBase(mode)}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${clientId}:${secret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });
  const d = await r.json();
  if (!r.ok) throw new Error(`PayPal: ${d?.error_description || r.status}`);
  return d.access_token as string;
}
export async function paypalCheckout(o: {
  mode: Mode;
  bookingId: string;
  amount: number;
  currency: string;
  description: string;
  brand: string;
  returnUrl: string;
  cancelUrl: string;
}) {
  const token = await paypalToken(o.mode);
  const r = await fetch(`${paypalBase(o.mode)}/v2/checkout/orders`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "PayPal-Request-Id": `create-${o.bookingId}`,
    },
    body: JSON.stringify({
      intent: "CAPTURE",
      purchase_units: [
        {
          reference_id: o.bookingId,
          custom_id: o.bookingId,
          description: o.description.slice(0, 127),
          amount: { currency_code: o.currency, value: amountString(o.amount) },
        },
      ],
      payment_source: {
        paypal: {
          experience_context: {
            brand_name: o.brand.slice(0, 127),
            user_action: "PAY_NOW",
            shipping_preference: "NO_SHIPPING",
            return_url: o.returnUrl,
            cancel_url: o.cancelUrl,
          },
        },
      },
    }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(`PayPal: ${d?.message || r.status}`);
  const link = (d.links as { rel: string; href: string }[]).find(
    (l) => l.rel === "payer-action" || l.rel === "approve",
  );
  if (!link) throw new Error("PayPal: no approval link returned");
  return { ref: d.id as string, url: link.href };
}
export async function paypalCapture(mode: Mode, orderId: string) {
  const token = await paypalToken(mode);
  const r = await fetch(
    `${paypalBase(mode)}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "PayPal-Request-Id": `capture-${orderId}`,
      },
    },
  );
  const d = await r.json();
  // Already captured earlier: read the order instead.
  const order =
    !r.ok && d?.details?.[0]?.issue === "ORDER_ALREADY_CAPTURED"
      ? await (
          await fetch(`${paypalBase(mode)}/v2/checkout/orders/${encodeURIComponent(orderId)}`, {
            headers: { Authorization: `Bearer ${token}` },
          })
        ).json()
      : d;
  if (!r.ok && order === d) throw new Error(`PayPal: ${d?.message || r.status}`);
  const capture = order?.purchase_units?.[0]?.payments?.captures?.[0];
  return {
    paid: order?.status === "COMPLETED" && capture?.status === "COMPLETED",
    bookingId: (capture?.custom_id || order?.purchase_units?.[0]?.custom_id) as string,
    amount: Math.round(Number(capture?.amount?.value || 0) * 100),
    currency: String(capture?.amount?.currency_code || ""),
  };
}

/* ---------- holds for unpaid bookings ---------- */
/** Releases tee times held by bookings that were never paid (35 min). */
export async function releaseExpiredHolds() {
  await ensurePaymentTables();
  await db().query(
    "DELETE r FROM reservations r JOIN bookings b ON b.id=r.booking_id WHERE b.status='pending_payment' AND b.created_at < NOW() - INTERVAL 35 MINUTE",
  );
  await db().query(
    "UPDATE bookings SET status='expired', payment_status='expired' WHERE status='pending_payment' AND created_at < NOW() - INTERVAL 35 MINUTE",
  );
}
/** Online payment is ready but stays off until PAYMENTS_ENABLED=true. */
export const paymentsEnabled = (s: Settings) =>
  process.env.PAYMENTS_ENABLED === "true" &&
  (s.paymentProvider === "stripe" || s.paymentProvider === "paypal");
