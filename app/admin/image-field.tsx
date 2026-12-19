"use client";
import { useRef, useState } from "react";

/** Image setting: preview + upload button + editable address. */
export default function ImageField({
  label,
  value,
  fallback,
  onChange,
}: {
  label: string;
  value: string;
  fallback?: string;
  onChange: (url: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const shown = value || fallback || "";

  async function upload(file: File) {
    setError("");
    if (file.size > 5 * 1024 * 1024) return setError("Image is too large (max 5 MB)");
    setBusy(true);
    try {
      const body = new FormData();
      body.append("file", file);
      const r = await fetch("/api/admin/media", { method: "POST", body });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Upload failed");
      onChange(d.url);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="image-field">
      <span className="image-field__label">{label}</span>
      <div className="image-field__row">
        <div className="image-field__preview">
          {shown ? <img src={shown} alt="" /> : <span>No image</span>}
        </div>
        <div className="image-field__controls">
          <div className="actions">
            <button type="button" disabled={busy} onClick={() => input.current?.click()}>
              {busy ? "Uploading…" : "Upload image"}
            </button>
            {fallback && value && value !== fallback && (
              <button type="button" className="secondary" onClick={() => onChange(fallback)}>
                Use default
              </button>
            )}
          </div>
          <input
            type="text"
            value={value}
            placeholder="or paste an image address"
            onChange={(e) => onChange(e.target.value)}
            aria-label={`${label} address`}
          />
          <small className="muted">JPG, PNG or WebP, up to 5 MB. Remember to save settings.</small>
          {error && <small className="error-text">{error}</small>}
        </div>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
        hidden
        onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
      />
    </div>
  );
}
