import type { Settings } from "@/lib/config";
import { siteTheme } from "@/lib/customization";
import { SiteFooter } from "./booking";
import { SiteNav, Motion } from "./site";

type Img = { src: string; alt: string; width: number; height: number };

/** Page with a hero and large images (menus, brochures) that open full size. */
export function ImagePage({
  s,
  active,
  eyebrow,
  title,
  intro,
  heroImage,
  images,
  layout,
  cta,
}: {
  s: Settings;
  active: string;
  eyebrow: string;
  title: string;
  intro: string;
  heroImage: string;
  images: Img[];
  layout: "stack" | "pair";
  cta: { href: string; label: string };
}) {
  return (
    <div className="public-site home" style={siteTheme(s)}>
      <SiteNav s={s} active={active} />
      <Motion />
      <section className="page-hero">
        <div className="page-hero__bg" data-parallax="0.12">
          <img src={heroImage} alt="" aria-hidden="true" />
        </div>
        <div className="page-hero__copy" data-reveal>
          <p className="eyebrow">{eyebrow}</p>
          <h1>{title}</h1>
        </div>
      </section>
      <section className="pricing image-page">
        <div className="home-section-head" data-reveal>
          <p>{intro}</p>
        </div>
        <div className={`image-page__grid image-page__grid--${layout}`}>
          {images.map((img, i) => (
            <figure key={img.src} className="image-page__item" data-reveal data-reveal-delay={i * 100}>
              <a href={img.src} target="_blank" rel="noreferrer" aria-label={`Open ${img.alt} full size`}>
                <img
                  src={img.src}
                  alt={img.alt}
                  width={img.width}
                  height={img.height}
                  loading={i === 0 ? "eager" : "lazy"}
                />
              </a>
              <figcaption>Tap to view full size</figcaption>
            </figure>
          ))}
        </div>
        <div className="pricing-cta" data-reveal>
          <a className="button" href={cta.href}>
            {cta.label}
          </a>
        </div>
      </section>
      <SiteFooter s={s} />
    </div>
  );
}
