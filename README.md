# Luxe Golf Lethbridge — Booking

Next.js 16 / React 19 booking application for Hostinger Node.js hosting, with MySQL persistence and SMTP email notifications. The booking UI follows the inspected UDR Golf booking page: hero, policy cards, six-bay 30-minute timetable, private/open filters, happy-hour pricing, multi-slot selection, booking summary and contact form.

## Pages

- `/` and `/book`: public booking flow.
- `/manage-booking`: email a secure management link, view, cancel or reschedule a booking.
- `/admin`: protected administration, booking search/date filters, CSV export, cancellation, settings and email status.

Default business: **Luxe Golf Lethbridge**. Contact/admin booking notifications: **elias1435@gmail.com**. Currency: **CAD**. Venue timezone: **America/Edmonton** (Lethbridge, Alberta). The admin sign-in email is independently configured through `ADMIN_EMAIL`.

Settings include business name/contact, IANA timezone, currency, logo and hero URLs, accent and page/slot/status colours, customer-facing navigation/form/button/message labels, heading/introduction, policy cards, bay names/types/availability, opening/closing hours, happy-hour pricing, cancellation notice, advance booking window and closed dates. The reference hero image URL is temporary and editable. Replace it with your own hosted image before launch. The logo defaults to a text brand rather than the reference business's logo.

**Current checkout: pay at the venue.** Online card payments are not implemented. All amounts are computed on the server in integer cents. Booked times are real database reservations; there are no fabricated sample bookings.

Admin > Settings includes searchable **Website text & labels** and **Website colours** controls. Settings are stored in MySQL and take effect without changing source or redeploying. Existing saved settings are preserved; newly introduced fields receive defaults. System validation errors and email templates remain maintained in source code.

## Local development

Requires Node.js 22+ and a MySQL 8 / compatible MariaDB database.

```sh
npm ci
cp .env.example .env
# Edit .env with your local database and credentials.
npm run db:setup
npm run dev
```

`npm run db:setup` creates tables if absent and inserts initial settings only when no settings exist. It preserves bookings and settings. It requires CREATE TABLE permission during setup. Future schema changes need explicit migrations; it does not rewrite existing tables.

Without database connection variables, the public page runs in clearly labelled preview mode and will not accept bookings. Admin access requires the database.

## Hostinger deployment from GitHub

Use Hostinger's **Node.js Web App** deployment, with repository `elias1435/booking`, branch `main`, project root `/`, and Node 22 or newer. This application needs a Node server; static-only PHP hosting cannot execute its booking API.

| Setting | Value |
| --- | --- |
| Package manager | npm |
| Install | `npm ci` (including development dependencies for the build) |
| Build command | `npm run build` |
| Output / server directory | `.next/standalone` |
| Entry file, relative to project root | `.next/standalone/server.js` |
| Start command, when Hostinger exposes it | `npm start` |
| Network interface | `HOSTNAME=0.0.0.0` |
| Port | Use the platform-provided `PORT` |

The tracked `.npmrc` includes development dependencies during installation, including the TypeScript tools required by the build. Keep `NODE_ENV=production`.

The build copies `public` and `.next/static` into the standalone output. With `DEPLOY_ENV=production`, the build also initializes the MySQL schema before compiling and fails early if the database is unreachable.

Add the following in **Hostinger environment variables**, never in GitHub:

| Variable | Purpose |
| --- | --- |
| `DEPLOY_ENV=production` | Initialize schema during deployment |
| `DB_HOST` | MySQL hostname, such as srv447.hstgr.io |
| `DB_PORT` | MySQL port, normally 3306 |
| `DB_USER` | MySQL username |
| `DB_PASSWORD` | Raw MySQL password; no URL encoding in Hostinger's value field |
| `DB_NAME` | MySQL database name |
| `DATABASE_URL` | Optional legacy alternative; remove DB_HOST/DB_USER/DB_PASSWORD/DB_NAME to use it and URL-encode credentials |
| `APP_URL` | Your canonical HTTPS site URL, with no trailing slash |
| `HOSTNAME=0.0.0.0` | Bind the standalone server to the expected interface |
| `SESSION_SECRET` | Random secret, minimum 32 characters |
| `ADMIN_EMAIL` | Administrator login email |
| `ADMIN_PASSWORD` | Strong administrator password |
| `SMTP_HOST` | SMTP hostname, such as smtp.hostinger.com |
| `SMTP_PORT` | Usually 465 for implicit TLS or 587 for STARTTLS |
| `SMTP_USER` | SMTP account username |
| `SMTP_PASSWORD` | SMTP password |
| `SMTP_FROM` | Verified sender, e.g. `Golf Booking <bookings@your-domain.com>` |
| `CRON_SECRET` | Separate random secret for the email retry endpoint |

Separate DB_* fields take precedence over DATABASE_URL. Configure all four required fields together; DB_PORT defaults to 3306. Remove the old DATABASE_URL from Hostinger when switching to separate fields. Keep raw passwords unchanged in Hostinger; if using a local .env file, wrap passwords containing # or spaces in quotes. Configuration errors are reported without printing connection strings or passwords.

Generate each secret independently using `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` on your computer. Keep these values private. If MySQL is hosted separately, allow the Node app server's outbound IP in the database's Remote MySQL settings. Configure sender-domain SPF/DKIM as instructed by your mail provider.

After deployment:

1. Sign in at `/admin` with your configured credentials.
2. Save your business name, contact email, timezone, currency, branding, prices and hours in Settings.
3. Replace the temporary reference hero image URL.
4. Make a test reservation with an email address you control, check the admin record and email delivery, then test cancellation and rescheduling.
5. Confirm your Hostinger GitHub integration deploys on pushes to `main`.

The connected GitHub plugin can read and commit updates requested in ChatGPT. Hostinger deployment is managed by your Hostinger GitHub integration; the application itself does not have access to your Hostinger account or GitHub tokens.

## Email delivery and retries

Booking changes and their email queue records commit in the same database transaction. SMTP runs after the HTTP response. A temporary SMTP failure does not roll back a valid reservation. Failed email stays in `mail_queue` and retries up to five attempts. Admin Email shows SMTP configuration and unsent message count.

Configure a server cron every five minutes to POST to `/api/cron/mail`, passing `Authorization: Bearer YOUR_CRON_SECRET`. Keep the secret in the cron's private environment. Example command (environment must provide APP_URL and CRON_SECRET):

```sh
curl --fail --silent --show-error -X POST -H "Authorization: Bearer $CRON_SECRET" "$APP_URL/api/cron/mail"
```

The admin Email screen can also trigger delivery. No email delivery is claimed until you configure SMTP and verify a message reaches your inbox. Queue delivery is at-least-once: rare SMTP/provider timeouts can cause a duplicate email on retry.

## Reservation guarantees and access

- Database unique key on `(date, bay_id, minute)` prevents concurrent double bookings.
- Booking creation and rescheduling use transactions; a conflict rolls back the whole selection.
- Only future times inside venue hours and booking window are accepted.
- Customer management uses random 256-bit tokens, stored as hashes in booking records. Anyone with a link can manage that booking; keep it private. Requesting a fresh link by email rotates the previous link.
- Cancellation/rescheduling cutoff uses the earliest tee time in the venue timezone. Customer changes apply to the whole booking. Admin can cancel at any time.
- Admin authentication uses signed, expiring HttpOnly cookies, secure cookies in production, and server-side authorization on every admin API.
- Rate limits persist in MySQL; customer PII is not exposed by the public availability endpoint.
- Changing hours/closing dates/disabled bays affects new reservations and does not cancel existing ones. Contact existing customers separately if needed.
- Back up MySQL using your hosting provider; bookings are not stored in Git or ephemeral server files.

## Verification

```sh
npm test
npm run typecheck
npm run build
```

The GitHub Actions workflow also provisions MySQL and runs integration checks for concurrent booking conflicts, availability, unauthenticated admin rejection, invalid slot rejection, cross-origin rejection, secure management, rescheduling, cancellation and admin login. `npm run test:integration` requires a running app and an isolated database with no reservations on its test day (five days ahead). Never run integration tests against production customer data.

Production email delivery, visual comparison on your deployed domain, Hostinger's build/start configuration, and database connectivity require verification in your Hostinger environment.

## Deployment references

- https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/
- https://www.hostinger.com/support/how-to-edit-or-add-environment-variables-after-deployment/
- https://nextjs.org/docs/app/api-reference/config/next-config-js/output
