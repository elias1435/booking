# Luxe Golf Lethbridge — Website & Booking

Website and online booking system for **Luxe Golf Lethbridge**, 220 12a St North, Lethbridge, AB.

Built with Next.js and MySQL. Runs as a Node.js app on Hostinger.

## Pages

| Page | What it does |
| --- | --- |
| `/` | Home page |
| `/book` | Book a bay — pick a date, bays and 30-minute tee times |
| `/pricing` | Golf rates and food & drinks menu |
| `/manage-booking` | Customers view, extend, reschedule or cancel their booking |
| `/admin` | Bookings, activity log, users & access, settings, email status |

## Bays & pricing (editable in Admin → Settings)

- **Private room:** Bays 1, 2, 3 — $50/hr
- **Open space:** Bays 4, 5 — $40/hr
- **Special price:** $35/hr all bays, Mon–Thu 9 AM–5 PM and Fri–Sun until 11 AM
- **Hours:** Sun–Thu 10 AM–10 PM, Fri–Sat 10 AM–12 AM
- Customers pay at the venue.

## Emails

Booking confirmations are sent from **sarhaan.tech@gmail.com**. Booking notifications go to the address set in Admin → Settings → *Booking notification email*.

## Hosting setup (Hostinger)

**Node.js Web App** settings:

| Setting | Value |
| --- | --- |
| Node version | 22 or newer |
| Install | `npm ci` |
| Build | `npm run build` |
| Start | `npm start` |
| Entry file | `.next/standalone/server.js` |

**Environment variables** (add in Hostinger, never in the code):

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `DEPLOY_ENV` | `production` |
| `HOSTNAME` | `0.0.0.0` |
| `APP_URL` | Website address, e.g. `https://luxegolflethbridge.ca` (no trailing slash) |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | MySQL database details |
| `SESSION_SECRET` | Random text, at least 32 characters |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Backup admin login |
| `SMTP_HOST` | `smtp.gmail.com` |
| `SMTP_PORT` | `465` |
| `SMTP_USER` | `sarhaan.tech@gmail.com` |
| `SMTP_PASSWORD` | Gmail app password for that account |
| `SMTP_FROM` | `Luxe Golf Lethbridge <sarhaan.tech@gmail.com>` |
| `CRON_SECRET` | Random text, for the email retry job |

Tip: avoid `$` and `#` in passwords set in Hostinger.

## First steps after deploying

1. Sign in at `/admin` with `ADMIN_EMAIL` / `ADMIN_PASSWORD`.
2. Go to **Users** and add your own admin account (and Management users if needed).
3. Check **Settings**: contact details, hours, prices, bays and the food menu.
4. Make a test booking with your own email and check the confirmation arrives.

## Local development

```sh
npm ci
cp .env.example .env   # then fill in your database details
npm run db:setup
npm run dev
```

Checks: `npm test` and `npm run build`.
