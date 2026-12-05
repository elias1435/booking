"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import type { Settings } from "@/lib/config";

type Keys = Record<"stripe" | "paypal", Record<"sandbox" | "live", Record<string, string>>>;
const blank = (): Keys => ({
  stripe: { sandbox: {}, live: {} },
  paypal: { sandbox: {}, live: {} },
});

export default function PaymentsPanel({
  s,
  onSaved,
}: {
  s: Settings;
  onSaved: (provider: Settings["paymentProvider"], mode: Settings["paymentMode"]) => void;
}) {
  const [provider, setProvider] = useState(s.paymentProvider);
  const [mode, setMode] = useState(s.paymentMode);
  const [saved, setSaved] = useState<Keys>(blank());
  const [keys, setKeys] = useState<Keys>(blank());
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setProvider(s.paymentProvider);
    setMode(s.paymentMode);
  }, [s.paymentProvider, s.paymentMode]);
  useEffect(() => {
    api("admin/payments")
      .then((d) => setSaved(d.keys))
      .catch((e) => setError(e.message));
  }, []);

  const set = (p: "stripe" | "paypal", m: "sandbox" | "live", k: string, v: string) =>
    setKeys({ ...keys, [p]: { ...keys[p], [m]: { ...keys[p][m], [k]: v } } });

  const field = (p: "stripe" | "paypal", m: "sandbox" | "live", k: string, label: string) => (
    <label key={`${p}-${m}-${k}`}>
      {label}
      <input
        type="password"
        autoComplete="off"
        placeholder={saved[p][m][k] ? `Saved ${saved[p][m][k]} — leave empty to keep` : "Not set"}
        value={keys[p][m][k] || ""}
        onChange={(e) => set(p, m, k, e.target.value)}
      />
    </label>
  );

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const d = await api("admin/payments", "PUT", {
        provider,
        mode,
        stripe: { sandbox: keys.stripe.sandbox, live: keys.stripe.live },
        paypal: { sandbox: keys.paypal.sandbox, live: keys.paypal.live },
      });
      setSaved(d.keys);
      setKeys(blank());
      onSaved(provider, mode);
      setMessage(
        provider === "none"
          ? "Saved. Customers pay at the venue."
          : `Saved. Customers now pay with ${provider === "stripe" ? "Stripe" : "PayPal"} (${mode}).`,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const missing =
    provider === "stripe"
      ? !saved.stripe[mode].secretKey && !keys.stripe[mode].secretKey
      : provider === "paypal"
        ? !(saved.paypal[mode].clientId || keys.paypal[mode].clientId) ||
          !(saved.paypal[mode].secret || keys.paypal[mode].secret)
        : false;

  return (
    <form className="settings-form" onSubmit={save}>
      {error && <p className="error" role="alert">{error}</p>}
      {message && <p className="success" role="status">{message}</p>}
      <section className="admin-panel">
        <h2>Payment method</h2>
        <div className="form-grid">
          <label>
            Customers pay with
            <select value={provider} onChange={(e) => setProvider(e.target.value as never)}>
              <option value="none">Pay at the venue (no online payment)</option>
              <option value="stripe">Stripe (card)</option>
              <option value="paypal">PayPal</option>
            </select>
          </label>
          <label>
            Mode
            <select value={mode} onChange={(e) => setMode(e.target.value as never)}>
              <option value="sandbox">Sandbox (test payments)</option>
              <option value="live">Live (real payments)</option>
            </select>
          </label>
        </div>
        {provider !== "none" && missing && (
          <p className="error" style={{ marginTop: 16 }}>
            Add the {provider === "stripe" ? "Stripe" : "PayPal"} {mode} keys below
            before saving, or bookings will fail at checkout.
          </p>
        )}
        <p className="muted" style={{ marginTop: 16 }}>
          After filling in the booking form, customers go to the{" "}
          {provider === "paypal" ? "PayPal" : "Stripe"} payment page. The booking is
          confirmed and emailed only after payment succeeds. Tee times are held
          for 35 minutes while the customer pays. Refunds are made in your
          Stripe or PayPal dashboard.
        </p>
      </section>
      <section className="admin-panel">
        <h2>Stripe keys</h2>
        <p className="muted">
          Stripe Dashboard → Developers → API keys. Use the <strong>secret key</strong>{" "}
          (sk_test_… for sandbox, sk_live_… for live).
        </p>
        <div className="form-grid">
          {field("stripe", "sandbox", "secretKey", "Sandbox secret key (sk_test_…)")}
          {field("stripe", "live", "secretKey", "Live secret key (sk_live_…)")}
        </div>
      </section>
      <section className="admin-panel">
        <h2>PayPal keys</h2>
        <p className="muted">
          developer.paypal.com → Apps &amp; Credentials. Create an app in Sandbox
          and in Live, then copy its Client ID and Secret.
        </p>
        <div className="form-grid">
          {field("paypal", "sandbox", "clientId", "Sandbox client ID")}
          {field("paypal", "sandbox", "secret", "Sandbox secret")}
          {field("paypal", "live", "clientId", "Live client ID")}
          {field("paypal", "live", "secret", "Live secret")}
        </div>
      </section>
      <button disabled={busy}>{busy ? "Saving…" : "Save payment settings"}</button>
    </form>
  );
}
