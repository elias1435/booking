/**
 * What a Management (staff) user may do with an existing booking.
 * Admins can always do everything. Management users use the defaults set in
 * Admin > Users unless the admin gave that person their own permissions.
 */
export const BOOKING_PERMISSIONS = {
  create: "Create bookings (phone / walk-in)",
  editDetails: "Edit customer details (name, phone, email, notes)",
  changeTime: "Change time, bay or date",
  extend: "Extend time (add tee times)",
  reduce: "Reduce time (remove tee times)",
  cancel: "Cancel booking",
} as const;

export type BookingPermission = keyof typeof BOOKING_PERMISSIONS;
export type Permissions = Record<BookingPermission, boolean>;

export const PERMISSION_KEYS = Object.keys(BOOKING_PERMISSIONS) as BookingPermission[];

export const NO_PERMISSIONS: Permissions = {
  create: false,
  editDetails: false,
  changeTime: false,
  extend: false,
  reduce: false,
  cancel: false,
};
export const ALL_PERMISSIONS: Permissions = {
  create: true,
  editDetails: true,
  changeTime: true,
  extend: true,
  reduce: true,
  cancel: true,
};

/** Fills in missing keys so stored values from older versions still work. */
export function normalizePermissions(v: unknown): Permissions {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  return Object.fromEntries(PERMISSION_KEYS.map((k) => [k, o[k] === true])) as Permissions;
}

export function resolvePermissions(
  role: "admin" | "staff",
  defaults: unknown,
  own: unknown,
): Permissions {
  if (role === "admin") return ALL_PERMISSIONS;
  return normalizePermissions(own ?? defaults);
}
