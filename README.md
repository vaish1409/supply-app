# Rana Catalogue — bulk & institutional ordering

Buyers state a **headcount**, build a requirement, verify their **mobile by OTP**, get a **quote**, **approve** it and **pay** (Razorpay, COD or advance + balance). You manage everything from a **hidden admin console**.

## How it works
1. **Buyer** adds items (quantities follow each item's per-person rule) and submits the requirement. A one-time code is texted to their mobile first, so every requirement has a verified number. Nothing is charged.
2. **You** open the admin console, adjust quantities or rates, add delivery and GST, and send the quote. Share the tracking link by WhatsApp (one click).
3. **Buyer** opens the link, approves the quote (or asks for changes) and pays: online, an advance now with the balance later, or cash on delivery.
4. **Razorpay** confirms the payment two ways (the browser result and a signed webhook), so an order is never left unpaid if the buyer closes the tab.
5. **You** mark it dispatched / delivered and record any cash or balance received.

Optional customer accounts (registered with an OTP) keep details and order history; guests can order too, with the same OTP check.

## Security at a glance
- Admin console only at `/<ADMIN_PATH>/` (a secret you choose), not in `public/`, not linked, not in `robots.txt`; login rate-limited; optional `ADMIN_IP_ALLOWLIST`.
- OTP: hashed, 5-minute expiry, 5 attempts, resend cooldown, per-number hourly cap, single-use proof bound to the number and purpose.
- A requirement opens only with its secret link; a phone number is never enough (lost link → OTP lookup).
- Razorpay: signature checked in constant time, amounts verified on the server, webhook deduplicated, payments idempotent.
- Prices and totals are always recomputed on the server. CSP and security headers, same-origin API, rate limits, image content check on uploads.
- In production the server **refuses to start** with a weak secret, the example admin path or password, `OTP_PROVIDER=console`, or a non-HTTPS `PUBLIC_URL`.

## Run it locally
```bash
npm install
cp .env.example .env          # defaults work for development
npm start                     # http://localhost:3000
```
- Admin console: `http://localhost:3000/admin-dev/` (username `admin`, password from `.env`).
- OTP codes are printed in the terminal (`[DEV OTP] +91…`) while `OTP_PROVIDER=console`.
- Online payment needs Razorpay **test** keys in `.env`. Without them COD still works.
- `npm test` runs the automated tests (OTP, quote → approve → pay, webhook, hidden admin, accounts).

## Project layout
```
public/            the shop (HTML, css/site.css, js/site.js, js/pages/*.js)  — nothing admin-related lives here
admin/             the admin console (served only at /<ADMIN_PATH>/)
server/            Express API: routes/ (orders, track, pay, otp, customers, products, …), lib/ (quotes, OTP, Razorpay, SMS)
tests/             automated tests
deploy/            AWS Lightsail kit: setup script, systemd service, Caddy (HTTPS), backups
```

## Deploy on AWS
See **[deploy/DEPLOY-AWS.md](deploy/DEPLOY-AWS.md)**: a Mumbai Lightsail server, automatic HTTPS, daily backups, then Razorpay test mode → live.

## Before real customers
- Fill the business details in `/etc/rana.env`, then fill in and review `/policies/*` (Razorpay checks these) and set `POLICIES_REVIEWED=true`.
- Set GST with your CA (per quote in the console, default in `DEFAULT_GST_PERCENT`). Quotes are the tax document; confirm the invoice format with your CA.
- Register for DLT and MSG91 early (SMS approval takes days). Until it is approved you can still test everything on the server in a private test run (`OTP_PROVIDER=console` with `ALLOW_CONSOLE_OTP=true`: codes appear only in `journalctl -u rana -f`). Delete `ALLOW_CONSOLE_OTP` and switch to `msg91` before real customers.
- Test payments end to end in Razorpay test mode, including closing the tab after paying.
