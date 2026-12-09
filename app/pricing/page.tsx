import { siteTheme } from "@/lib/customization";
import { SiteFooter } from "../booking";
import { SiteNav, Motion } from "../site";
import { dollars, hourLabel, loadSettings } from "@/lib/site-data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pricing — Golf & Food | Luxe Golf Lethbridge" };


/** "# Heading", "Item | $9" and plain text lines → menu blocks. */
function parseMenu(text: string) {
  const sections: { title: string; lines: { name: string; price?: string }[] }[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("#")) {
      sections.push({ title: line.replace(/^#+\s*/, ""), lines: [] });
      continue;
    }
    if (!sections.length) sections.push({ title: "", lines: [] });
    const [name, price] = line.split("|").map((x) => x.trim());
    sections[sections.length - 1].lines.push({ name, price: price || undefined });
  }
  return sections;
}

export default async function Pricing() {
  const s = await loadSettings();
  const privateBays = s.bays.filter((b) => b.active && b.type === "private");
  const openBays = s.bays.filter((b) => b.active && b.type === "open");
  const names = (b: typeof s.bays) => b.map((x) => x.name.replace(/^Bay\s*0?/i, "")).join(", ");
  const menu = parseMenu(s.foodMenu);
  const special =
    `Mon–Thu ${hourLabel(s.happyStart)}–${hourLabel(s.happyEnd)}` +
    (s.happyWeekendEnd > s.happyStart
      ? ` · Fri–Sun ${hourLabel(s.happyStart)}–${hourLabel(s.happyWeekendEnd)}`
      : "");
  return (
    <div className="public-site home" style={siteTheme(s)}>
      <SiteNav s={s} active="/pricing" />
      <Motion />
      <section className="page-hero">
        <div className="page-hero__bg" data-parallax="0.12">
          <img src="/images/simulator.webp" alt="" aria-hidden="true" />
        </div>
        <div className="page-hero__copy" data-reveal>
          <p className="eyebrow">Pricing</p>
          <h1>Golf &amp; food</h1>
        </div>
      </section>

      <section className="pricing" id="golf">
        <div className="home-section-head" data-reveal>
          <p className="eyebrow">Golf</p>
          <h2>Simulator rates</h2>
          <p>Prices are per bay, per hour — share the bay with your group. Book in 30-minute tee times.</p>
        </div>
        <div className="price-grid">
          <article className="price-card" data-reveal>
            <p className="eyebrow">Private room</p>
            <h3>Bays {names(privateBays)}</h3>
            <strong>{dollars(s.privateHourlyRate)}<small>/hr</small></strong>
            <p>Your own room for your group.</p>
          </article>
          <article className="price-card" data-reveal data-reveal-delay="100">
            <p className="eyebrow">Open space</p>
            <h3>Bays {names(openBays)}</h3>
            <strong>{dollars(s.hourlyRate)}<small>/hr</small></strong>
            <p>Lively open area for casual play.</p>
          </article>
          <article className="price-card price-card--accent" data-reveal data-reveal-delay="200">
            <p className="eyebrow">Special pricing</p>
            <h3>All bays</h3>
            <strong>{dollars(s.happyHourlyRate)}<small>/hr</small></strong>
            <p>{special}</p>
          </article>
        </div>
        <p className="muted pricing-note" data-reveal>
          Regular prices apply at all other times. Club rentals available — ask our team.
        </p>
        <div className="pricing-cta" data-reveal>
          <a className="button" href="/book#book">{s.labels.bookButton}</a>
        </div>
      </section>

      <section className="pricing pricing--food" id="food">
        <div className="home-section-head" data-reveal>
          <p className="eyebrow">Food &amp; drinks</p>
          <h2>Menu</h2>
        </div>
        <div className="menu-grid">
          {menu.map((sec, i) => (
            <article key={i} className="menu-section" data-reveal data-reveal-delay={i * 80}>
              {sec.title && <h3>{sec.title}</h3>}
              <ul>
                {sec.lines.map((l, j) => (
                  <li key={j} className={l.price ? "has-price" : ""}>
                    <span>{l.name}</span>
                    {l.price && <strong>{l.price}</strong>}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>
      <SiteFooter s={s} />
    </div>
  );
}
