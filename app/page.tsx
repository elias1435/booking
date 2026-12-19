import { dollars, hourLabel, loadSettings } from "@/lib/site-data";
import { siteTheme } from "@/lib/customization";
import { SiteFooter } from "./booking";
import { SiteNav, Motion } from "./site";

export const dynamic = "force-dynamic";

export default async function Home() {
  const s = await loadSettings();
  const privateBays = s.bays.filter((b) => b.active && b.type === "private");
  const openBays = s.bays.filter((b) => b.active && b.type === "open");
  const bayList = (bays: typeof s.bays) =>
    bays.map((b) => b.name.replace(/^Bay\s*0?/i, "")).join(", ");
  const mapQuery = encodeURIComponent(`${s.businessName}, ${s.address}`);
  const facts = [
    {
      label: "Rates",
      value: `From ${dollars(s.happyHourlyRate)}/hr`,
      note: "Per bay, not per player",
    },
    {
      label: "Special pricing",
      value: `${dollars(s.happyHourlyRate)}/hr all bays`,
      note: `Mon–Thu ${hourLabel(s.happyStart)}–${hourLabel(s.happyEnd)}${
        s.happyWeekendEnd > s.happyStart
          ? ` · Fri–Sun until ${hourLabel(s.happyWeekendEnd)}`
          : ""
      }`,
    },
    {
      label: "Open daily",
      value: `${hourLabel(s.openHour)} – ${hourLabel(s.weekendCloseHour)}`,
      note: `Sun–Thu until ${hourLabel(s.closeHour)} · Fri–Sat until ${hourLabel(s.weekendCloseHour)}`,
    },
    {
      label: "Location",
      value: "North Lethbridge",
      note: s.address,
    },
  ];
  const features = [
    {
      title: "Private rooms",
      body: "Your own room for your group — perfect for friends, families, team nights and celebrations.",
    },
    {
      title: "Book online in seconds",
      body: "Pick a bay and a time that suits you. No account needed, and you can change or extend your booking online.",
    },
    {
      title: "Real course data",
      body: "Our simulators read ball speed, launch and club-head data, so every swing gives you something to work on.",
    },
    {
      title: "Food & local beer",
      body: "Grab a bite and a local craft beer between shots, served right to your bay.",
    },
  ];
  return (
    <div className="public-site home" style={siteTheme(s)}>
      <SiteNav s={s} active="/" />
      <Motion />

      {/* ---------- Hero ---------- */}
      <section
        className={`home-hero${!s.promoEnabled && !s.posterUrl ? " home-hero--single" : ""}`}
      >
        {s.promoEnabled ? (
          <aside className="promo" aria-label="Special offer">
            <div className="promo__inner" data-reveal>
              {s.promoRibbon && <p className="promo__ribbon">{s.promoRibbon}</p>}
              {s.promoTitle && <h2 className="promo__title">{s.promoTitle}</h2>}
              {s.promoSubtitle && <p className="promo__subtitle">{s.promoSubtitle}</p>}
              <div className="promo__cols">
                <div className="promo__deal">
                  <p className="promo__label">Special discount</p>
                  <p className="promo__when">
                    Mon–Thu {hourLabel(s.happyStart)} – {hourLabel(s.happyEnd)}
                    {s.happyWeekendEnd > s.happyStart && (
                      <>
                        <br />
                        Fri–Sun {hourLabel(s.happyStart)} – {hourLabel(s.happyWeekendEnd)}
                      </>
                    )}
                  </p>
                  <div className="promo__gold">
                    <p>
                      All bays
                      <br />
                      {s.bays
                        .filter((b) => b.active)
                        .map((b) => b.name.replace(/^Bay\s*0?/i, ""))
                        .join(", ")}
                    </p>
                    <p className="promo__was">
                      <s>
                        {dollars(s.privateHourlyRate)}/{dollars(s.hourlyRate)}
                      </s>
                    </p>
                    <p className="promo__now">
                      {dollars(s.happyHourlyRate)}
                      <small>/hr</small>
                    </p>
                  </div>
                </div>
                <div className="promo__regular">
                  <p className="promo__label">Regular price</p>
                  <p className="promo__when">
                    Mon–Thu {hourLabel(s.happyEnd)} – close
                    <br />
                    Fri–Sun all day{s.happyWeekendEnd > s.happyStart ? " (after the special)" : ""}
                    <br />
                    All holidays: all day
                  </p>
                  {privateBays.length > 0 && (
                    <div className="promo__rate">
                      <span>
                        {privateBays.length} bays
                        <br />
                        {bayList(privateBays)}
                      </span>
                      <strong>
                        {dollars(s.privateHourlyRate)}
                        <small>/hr</small>
                      </strong>
                    </div>
                  )}
                  {openBays.length > 0 && (
                    <div className="promo__rate">
                      <span>
                        {openBays.length} bays
                        <br />
                        {bayList(openBays)}
                      </span>
                      <strong>
                        {dollars(s.hourlyRate)}
                        <small>/hr</small>
                      </strong>
                    </div>
                  )}
                </div>
              </div>
              {s.promoThanks && <p className="promo__thanks">{s.promoThanks}</p>}
              <a className="button promo__cta" href="/book#book">
                {s.labels.bookButton}
              </a>
            </div>
          </aside>
        ) : s.posterUrl ? (
          <div className="home-hero__poster" data-reveal>
            <figure>
              <img src={s.posterUrl} alt={`${s.businessName} special offer`} loading="eager" />
            </figure>
          </div>
        ) : null}
        <div className="home-hero__main">
          <div className="home-hero__img" data-parallax="0.08">
            <img src="/images/simulator.webp" alt="Golfer swinging in a Luxe Golf simulator bay" />
          </div>
          <div className="home-hero__copy">
            <p className="eyebrow" data-reveal>
              Indoor golf · Lethbridge, AB
            </p>
            <h1 data-reveal data-reveal-delay="80">
              Never stop
              <br />
              swinging.
            </h1>
            <p className="home-hero__lead" data-reveal data-reveal-delay="160">
              Premium indoor golf simulators, private rooms, food and local beer
              — open year-round, whatever the weather.
            </p>
            <div className="home-hero__actions" data-reveal data-reveal-delay="240">
              <a className="button" href="/book#book">
                {s.labels.bookButton}
              </a>
              <a className="button button--ghost" href="/pricing">
                See pricing
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- Key facts ---------- */}
      <section className="home-facts" id="rates">
        {facts.map((f, i) => (
          <div key={f.label} className="home-fact" data-reveal data-reveal-delay={i * 80}>
            <p className="eyebrow">{f.label}</p>
            <strong>{f.value}</strong>
            <span>{f.note}</span>
          </div>
        ))}
      </section>

      {/* ---------- Why Luxe ---------- */}
      <section className="home-why">
        <div className="home-why__head" data-reveal>
          <p className="eyebrow">Why Luxe Golf</p>
          <h2>Golf season never ends here</h2>
        </div>
        <div className="home-why__media" data-zoom>
          <img src={s.whyImage || "/images/why-luxe.webp"} alt="Luxe Golf simulator bay" data-parallax="0.1" />
        </div>
        <div className="home-why__grid">
          {features.map((f, i) => (
            <article key={f.title} data-reveal data-reveal-delay={i * 90}>
              <span className="home-why__num">0{i + 1}</span>
              <h3>{f.title}</h3>
              <p>{f.body}</p>
            </article>
          ))}
        </div>
      </section>

      {/* ---------- Our bays ---------- */}
      <section className="home-bays" id="bays">
        <div className="home-section-head" data-reveal>
          <p className="eyebrow">Our bays</p>
          <h2>Choose your space</h2>
          <p>
            Rates are per bay per hour. Book 30-minute tee times and as many as you
            like. Special pricing of {dollars(s.happyHourlyRate)}/hr applies to every
            bay Monday–Thursday {hourLabel(s.happyStart)}–{hourLabel(s.happyEnd)}
            {s.happyWeekendEnd > s.happyStart
              ? ` and Friday–Sunday until ${hourLabel(s.happyWeekendEnd)}`
              : ""}
            .
          </p>
        </div>
        <div className="home-bays__grid">
          <article className="home-bay" data-reveal>
            <div className="home-bay__img" data-zoom>
              <img src={s.privateRoomImage || "/images/private-rooms.webp"} alt="Private simulator room" />
            </div>
            <div className="home-bay__body">
              <p className="eyebrow">Private room</p>
              <h3>Bays {bayList(privateBays)}</h3>
              <p>
                A room to yourselves — ideal for groups, birthdays and corporate
                outings.
              </p>
              <div className="home-bay__foot">
                <strong>{dollars(s.privateHourlyRate)}/hr</strong>
                <a className="button" href="/book#book">
                  Book a private room
                </a>
              </div>
            </div>
          </article>
          <article className="home-bay" data-reveal data-reveal-delay="120">
            <div className="home-bay__img" data-zoom>
              <img src={s.openSpaceImage || "/images/open-space.webp"} alt="Open space simulator bays" />
            </div>
            <div className="home-bay__body">
              <p className="eyebrow">Open space</p>
              <h3>Bays {bayList(openBays)}</h3>
              <p>
                Play in the lively open area — great for a quick round, practice
                session or a casual game with friends.
              </p>
              <div className="home-bay__foot">
                <strong>{dollars(s.hourlyRate)}/hr</strong>
                <a className="button" href="/book#book">
                  Book open space
                </a>
              </div>
            </div>
          </article>
        </div>
      </section>

      {/* ---------- Food band ---------- */}
      <section className="home-band" data-zoom>
        <div className="home-band__bg" data-parallax="0.15">
          <img src="/images/hero.jpg" alt="" aria-hidden="true" />
        </div>
        <div className="home-band__copy" data-reveal>
          <p className="eyebrow">Food &amp; drinks</p>
          <h2>Great shots taste better with a cold one</h2>
          <p>
            Local craft beers, drinks and food served bay-side. Club rentals are
            available too — just show up and swing.
          </p>
          <a className="button" href="/pricing#food">
            View the menu
          </a>
        </div>
      </section>

      {/* ---------- Find us ---------- */}
      <section className="home-find" id="contact">
        <div className="home-find__info" data-reveal>
          <p className="eyebrow">Find us</p>
          <h2>Visit Luxe Golf</h2>
          <dl>
            <dt>Address</dt>
            <dd>
              <a
                href={`https://maps.google.com/?q=${mapQuery}`}
                target="_blank"
                rel="noreferrer"
              >
                {s.address}
              </a>
            </dd>
            {s.phone && (
              <>
                <dt>Phone</dt>
                <dd>
                  <a href={`tel:${s.phone.replace(/[^\d+]/g, "")}`}>{s.phone}</a>
                </dd>
              </>
            )}
            {s.contactEmail && (
              <>
                <dt>Email</dt>
                <dd>
                  <a href={`mailto:${s.contactEmail}`}>{s.contactEmail}</a>
                </dd>
              </>
            )}
            {s.hours && (
              <>
                <dt>Hours</dt>
                <dd className="pre">{s.hours}</dd>
              </>
            )}
          </dl>
        </div>
        <div className="home-find__map" data-reveal data-reveal-delay="120">
          <iframe
            title={`Map to ${s.businessName}`}
            src={`https://maps.google.com/maps?q=${mapQuery}&z=15&output=embed`}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
          />
        </div>
      </section>

      {/* ---------- Closing CTA ---------- */}
      <section className="home-cta">
        <div className="home-cta__bg" data-parallax="0.12">
          <img src={s.ctaImage || "/images/footer-bg.webp"} alt="" aria-hidden="true" />
        </div>
        <div className="home-cta__copy" data-reveal>
          <h2>Your bay is waiting</h2>
          <p>Book online in under a minute — or give us a call.</p>
          <div className="home-hero__actions">
            <a className="button" href="/book#book">
              {s.labels.bookButton}
            </a>
            {s.phone && (
              <a
                className="button button--ghost"
                href={`tel:${s.phone.replace(/[^\d+]/g, "")}`}
              >
                Call {s.phone}
              </a>
            )}
          </div>
        </div>
      </section>

      <SiteFooter s={s} />
    </div>
  );
}
