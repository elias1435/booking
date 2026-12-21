import { z } from "zod";
import { textDefaults, colorDefaults } from "./customization";
export const settingsSchema = z
  .object({
    businessName: z.string().min(1).max(80),
    timezone: z.string().refine((v) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: v });
        return true;
      } catch {
        return false;
      }
    }, "Invalid timezone"),
    currency: z.string().regex(/^[A-Z]{3}$/),
    contactEmail: z.email(),
    notificationEmail: z.union([z.literal(""), z.email()]).default(""),
    paymentProvider: z.enum(["none", "stripe", "paypal"]).default("none"),
    paymentMode: z.enum(["sandbox", "live"]).default("sandbox"),
    phone: z.string().max(60),
    address: z.string().max(300),
    primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    labels: z.record(z.string(), z.string().max(2000)).default(textDefaults),
    colors: z
      .record(z.string(), z.string().regex(/^#[0-9a-fA-F]{6}$/))
      .default(colorDefaults),
    logoUrl: z.union([z.literal(""), z.url(), z.string().regex(/^\/\S*$/)]),
    heroUrl: z.union([z.literal(""), z.url(), z.string().regex(/^\/\S*$/)]),
    hours: z.string().max(300).default(""),
    heading: z.string().min(1).max(150),
    intro: z.string().max(500),
    cancellationHours: z.number().int().min(0).max(168),
    advanceDays: z.number().int().min(1).max(365),
    openHour: z.number().int().min(0).max(23),
    closeHour: z.number().int().min(1).max(24),
    weekendCloseHour: z.number().int().min(1).max(24).default(24),
    happyStart: z.number().int().min(0).max(23),
    happyEnd: z.number().int().min(0).max(24),
    hourlyRate: z.number().min(0).max(10000),
    privateHourlyRate: z.number().min(0).max(10000).default(50),
    happyHourlyRate: z.number().min(0).max(10000),
    happyWeekendEnd: z.number().int().min(0).max(24).default(11),
    posterUrl: z
      .union([z.literal(""), z.url(), z.string().regex(/^\/\S*$/)])
      .default(""),
    foodMenu: z.string().max(10000).default(""),
    whyImage: z.union([z.literal(""), z.url(), z.string().regex(/^\/\S*$/)]).default("/images/why-luxe.webp"),
    privateRoomImage: z.union([z.literal(""), z.url(), z.string().regex(/^\/\S*$/)]).default("/images/private-rooms.webp"),
    openSpaceImage: z.union([z.literal(""), z.url(), z.string().regex(/^\/\S*$/)]).default("/images/open-space.webp"),
    ctaImage: z.union([z.literal(""), z.url(), z.string().regex(/^\/\S*$/)]).default("/images/footer-bg.webp"),
    promoEnabled: z.boolean().default(true),
    promoRibbon: z.string().max(120).default(""),
    promoTitle: z.string().max(80).default(""),
    promoSubtitle: z.string().max(80).default(""),
    promoThanks: z.string().max(160).default(""),
    customerCancelEnabled: z.boolean().default(false),
    managementPermissions: z
      .object({
        create: z.boolean().default(false),
        editDetails: z.boolean().default(false),
        changeTime: z.boolean().default(false),
        extend: z.boolean().default(false),
        reduce: z.boolean().default(false),
        cancel: z.boolean().default(false),
      })
      .default({
        create: false,
        editDetails: false,
        changeTime: false,
        extend: false,
        reduce: false,
        cancel: false,
      }),
    smsEnabled: z.boolean().default(false),
    smsAdminPhone: z.string().max(30).default(""),
    closedDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(366),
    bays: z
      .array(
        z.object({
          id: z.number().int().positive(),
          name: z.string().min(1).max(40),
          type: z.enum(["private", "open"]),
          rightHandOnly: z.boolean(),
          active: z.boolean(),
        }),
      )
      .min(1)
      .max(30),
    policies: z
      .array(z.object({ title: z.string().max(80), body: z.string().max(500) }))
      .max(8),
  })
  .refine(
    (v) => v.closeHour > v.openHour,
    "Closing time must follow opening time",
  )
  .refine(
    (v) => v.weekendCloseHour > v.openHour,
    "Friday/Saturday closing time must follow opening time",
  )
  .refine(
    (v) => new Set(v.bays.map((b) => b.id)).size === v.bays.length,
    "Bay IDs must be unique",
  );
export type Settings = z.infer<typeof settingsSchema>;
export const defaults: Settings = {
  businessName: "Luxe Golf Lethbridge",
  timezone: "America/Edmonton",
  currency: "CAD",
  contactEmail: "contact@luxegolflethbridge.ca",
  notificationEmail: "",
  paymentProvider: "none",
  paymentMode: "sandbox",
  phone: "403-317-7740",
  address: "220 12a St North, Lethbridge, AB",
  hours: "Sunday – Thursday: 9 AM – 10 PM\nFriday – Saturday: 9 AM – 12 AM",
  primaryColor: "#de042c",
  labels: textDefaults,
  colors: colorDefaults,
  logoUrl: "/images/logo-white.png",
  heroUrl: "/images/hero.jpg",
  heading: "Choose a date, pick tee times, then book.",
  intro:
    "Rates are per bay. Tee times are 30 minutes, at half the hourly rate. Multiple tee times can be selected.",
  cancellationHours: 4,
  advanceDays: 60,
  openHour: 9,
  closeHour: 22,
  weekendCloseHour: 24,
  happyStart: 9,
  happyEnd: 17,
  happyWeekendEnd: 11,
  hourlyRate: 40,
  privateHourlyRate: 50,
  happyHourlyRate: 35,
  posterUrl: "/images/poster.webp",
  foodMenu:
    "# Food\nBites and comfort food served right to your bay — ask our team for today's menu.\n# Drinks\nLocal craft beers, wine, cocktails and soft drinks.",
  whyImage: "/images/why-luxe.webp",
  privateRoomImage: "/images/private-rooms.webp",
  openSpaceImage: "/images/open-space.webp",
  ctaImage: "/images/footer-bg.webp",
  promoEnabled: true,
  promoRibbon: "4th Anniversary Opening Special Price Discount!",
  promoTitle: "4th Anniversary",
  promoSubtitle: "Super Special Price!",
  promoThanks: "Thank you for being with us for 4 years!",
  customerCancelEnabled: false,
  managementPermissions: {
    create: false,
    editDetails: false,
    changeTime: false,
    extend: false,
    reduce: false,
    cancel: false,
  },
  smsEnabled: false,
  smsAdminPhone: "",
  closedDates: [],
  // Private room: bays 1–3. Open space: bays 4–5.
  bays: Array.from({ length: 5 }, (_, i) => ({
    id: i + 1,
    name: `Bay ${String(i + 1).padStart(2, "0")}`,
    type: i < 3 ? "private" : "open",
    rightHandOnly: false,
    active: true,
  })),
  policies: [
    {
      title: "Cancellation policy",
      body: "To avoid any cancellation penalties, please cancel or reschedule your booking at least {cancellationHours} hours in advance.",
    },
    {
      title: "Bring your clubs",
      body: "We recommend bringing your own golf clubs whenever possible. A limited number of rental clubs are available.",
    },
    {
      title: "Play responsibly",
      body: "Guests are responsible for safe use of the facility.",
    },
  ],
};
