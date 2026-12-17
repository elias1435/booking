"use client";
import { useEffect, useState } from "react";
import type { Settings } from "@/lib/config";

type NavLink = { href: string; label: string; children?: NavLink[] };
export const navLinks: NavLink[] = [
  { href: "/", label: "Home" },
  { href: "/book", label: "Book a Bay" },
  { href: "/#contact", label: "Contact" },
  {
    href: "/pricing",
    label: "Pricing",
    children: [
      { href: "/golf", label: "Golf" },
      { href: "/menu", label: "Food" },
    ],
  },
];
/** Flat list (footer etc.). */
export const allNavLinks = navLinks.flatMap((l) => [l, ...(l.children || [])]);

/** Fixed header: transparent over the hero, solid after scrolling. */
export function SiteNav({
  s,
  active,
  alwaysSolid,
}: {
  s: Settings;
  active?: string;
  alwaysSolid?: boolean;
}) {
  const [solid, setSolid] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = () => setSolid(window.scrollY > 60);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  useEffect(() => {
    document.body.classList.toggle("menu-open", open);
  }, [open]);
  return (
    <header className={`site-nav${solid || open || alwaysSolid ? " is-solid" : ""}`}>
      <a className="site-nav__brand" href="/" aria-label={s.businessName}>
        {s.logoUrl ? (
          <img src={s.logoUrl} alt={s.businessName} />
        ) : (
          <span>{s.businessName}</span>
        )}
      </a>
      <nav
        id="site-menu"
        className={`site-nav__links${open ? " is-open" : ""}`}
        aria-label="Main"
      >
        {navLinks.map((l) =>
          l.children ? (
            <div key={l.href} className="site-nav__group">
              <a
                href={l.href}
                aria-haspopup="true"
                className={
                  [l.href, ...l.children.map((c) => c.href)].includes(active || "")
                    ? "is-active"
                    : undefined
                }
                onClick={() => setOpen(false)}
              >
                {l.label}
                <span className="site-nav__caret" aria-hidden="true">
                  ▾
                </span>
              </a>
              <div className="site-nav__sub">
                {l.children.map((c) => (
                  <a
                    key={c.href}
                    href={c.href}
                    className={active === c.href ? "is-active" : undefined}
                    onClick={() => setOpen(false)}
                  >
                    {c.label}
                  </a>
                ))}
              </div>
            </div>
          ) : (
            <a
              key={l.href}
              href={l.href}
              className={active === l.href ? "is-active" : undefined}
              onClick={() => setOpen(false)}
            >
              {l.label}
            </a>
          ),
        )}
        <a className="button site-nav__cta" href="/book#book" onClick={() => setOpen(false)}>
          {s.labels.bookButton}
        </a>
      </nav>
      <button
        type="button"
        className="site-nav__toggle"
        aria-expanded={open}
        aria-controls="site-menu"
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen(!open)}
      >
        <span />
        <span />
        <span />
      </button>
    </header>
  );
}

/**
 * Scroll animations:
 *  - [data-reveal] fades up when it enters the viewport (data-reveal-delay in ms)
 *  - [data-zoom] images settle from a slight zoom to normal as they enter
 *  - [data-parallax="0.15"] moves slower than the page while scrolling
 * Respects "reduce motion".
 */
export function Motion() {
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const els = [...document.querySelectorAll<HTMLElement>("[data-reveal],[data-zoom]")];
    if (reduce || !("IntersectionObserver" in window)) {
      els.forEach((e) => e.classList.add("is-in"));
      return;
    }
    els.forEach((e) => {
      const d = e.dataset.revealDelay;
      if (d) e.style.transitionDelay = `${d}ms`;
    });
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((en) => {
          if (en.isIntersecting) {
            en.target.classList.add("is-in");
            io.unobserve(en.target);
          }
        }),
      { threshold: 0.15, rootMargin: "0px 0px -40px 0px" },
    );
    els.forEach((e) => io.observe(e));
    const para = [...document.querySelectorAll<HTMLElement>("[data-parallax]")];
    let raf = 0;
    const tick = () => {
      raf = 0;
      const vh = window.innerHeight;
      for (const el of para) {
        const r = el.getBoundingClientRect();
        if (r.bottom < 0 || r.top > vh) continue;
        const speed = Number(el.dataset.parallax) || 0.12;
        const offset = (r.top + r.height / 2 - vh / 2) * -speed;
        el.style.setProperty("--parallax", `${offset.toFixed(1)}px`);
      }
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };
    tick();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      io.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
  return null;
}
