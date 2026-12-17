import { loadSettings } from "@/lib/site-data";
import { ImagePage } from "../image-page";

export const dynamic = "force-dynamic";
export const metadata = { title: "Golf Rates | Luxe Golf Lethbridge" };

export default async function GolfPage() {
  const s = await loadSettings();
  return (
    <ImagePage
      s={s}
      active="/golf"
      eyebrow="Pricing · Golf"
      title="Golf"
      intro="Our simulator bays, rates and packages. Prices are per bay, per hour — share the bay with your group."
      heroImage="/images/private-rooms.webp"
      layout="stack"
      images={[
        { src: "/images/golf-brochure.webp", alt: "Luxe Golf brochure", width: 2200, height: 1700 },
        { src: "/images/golf-rates.webp", alt: "Luxe Golf rates", width: 2000, height: 1545 },
      ]}
      cta={{ href: "/book#book", label: s.labels.bookButton }}
    />
  );
}
