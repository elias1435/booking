import { loadSettings } from "@/lib/site-data";
import { ImagePage } from "../image-page";

export const dynamic = "force-dynamic";
export const metadata = { title: "Food Menu | Luxe Golf Lethbridge" };

export default async function MenuPage() {
  const s = await loadSettings();
  return (
    <ImagePage
      s={s}
      active="/menu"
      eyebrow="Pricing · Food"
      title="Food menu"
      intro="Pizza and more, served right to your bay. Ask our team about today's drinks and specials."
      heroImage="/images/why-luxe.webp"
      layout="pair"
      images={[
        { src: "/images/menu-1.webp", alt: "Luxe Golf food menu, page 1", width: 1294, height: 2000 },
        { src: "/images/menu-2.webp", alt: "Luxe Golf food menu, page 2", width: 1294, height: 2000 },
      ]}
      cta={{ href: "/book#book", label: s.labels.bookButton }}
    />
  );
}
