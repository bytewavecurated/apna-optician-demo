# Apna Optician — DEMO

A demonstration copy of the Apna Optician storefront: the same storefront, the
same consoles, the same API — with **no second factor anywhere** and a full set
of seeded demo data, so every screen can be walked end to end without a mailbox,
an authenticator app or a payment account.

It is a clone of the production repository. Design, functionality, routes and
behaviour are identical; the differences are listed under
[What is different](#what-is-different).

---

## 1. What you need

- Node.js 20+
- A MongoDB it can reach — local (`mongodb://127.0.0.1:27017/apna-optician-demo`)
  or a free MongoDB Atlas cluster
- Nothing else. No SMTP, no Razorpay keys, no Cloudinary account.

## 2. First run

```bash
# 1 — the API
cd server
npm install
cp .env.example .env          # then fill the four blank secrets (see below)
npm run demo                  # seeds an empty database, then serves on :5000

# 2 — the storefront (second terminal)
cd client
npm install
npm start                     # http://localhost:3000
```

`npm run demo` seeds **only if the database is empty**, so it is safe to run
every time. To rebuild a database that already has data, use `npm run demo:seed`
— that one clears the collections it owns first, which is what makes it safe to
re-run. Both refuse to run without `MONGODB_URI`.

### The four values `.env.example` leaves blank

This repository is public, so the template carries no live credentials. Fill
these into `server/.env` (gitignored) — never into the committed template:

| Value                      | Where it comes from                                          |
| -------------------------- | ------------------------------------------------------------ |
| `MONGODB_URI`              | the password inside your Atlas connection string             |
| `JWT_SECRET`               | `openssl rand -hex 32`                                       |
| `BOOTSTRAP_ADMIN_PASSWORD` | your choice — 12+ characters recommended                     |
| `SMTP_PASS`                | Gmail **App Password** (16 chars), not your account password |

Gmail rejects an ordinary account password over SMTP (`535 Username and
Password not accepted`), so mail only works with an App Password from
`myaccount.google.com/apppasswords`. Nothing is emailed while `DEMO_MODE=true`.

## 3. Demo accounts

Every one of these signs in with the password alone — no OTP is sent, none is
asked for.

| Role                | Where                        | Email                                 | Password                   |
| ------------------- | ---------------------------- | ------------------------------------- | -------------------------- |
| Customer            | `/login`                     | `testuser@apnaoptician.in`            | `Test123@`                 |
| Customer            | `/login`                     | `demo@apnaoptician.in`                | `Demo123@`                 |
| Admin               | `/admin/login`               | `samedayopticians@gmail.com`          | `Sameday123@`              |
| Admin (yours)       | `/admin/login`               | `BOOTSTRAP_ADMIN_EMAIL`               | `BOOTSTRAP_ADMIN_PASSWORD` |
| Seller              | `/seller/login`              | `opticalworld@gmail.com`              | `Seller123@`               |
| Seller              | `/seller/login`              | `visioncare@gmail.com`                | `Seller123@`               |
| Seller              | `/seller/login`              | `lensstudio@gmail.com`                | `Seller123@`               |
| Seller              | `/seller/login`              | `eyefashion@gmail.com`                | `Seller123@`               |
| Staff               | `/staff/login`               | `priya.staff@apnaoptician.in`         | `Staff123@`                |
| Staff               | `/staff/login`               | `meera.staff@apnaoptician.in`         | `Staff123@`                |
| Executive           | `/executive/login`           | `executive.delivery@apnaoptician.in`  | `Executive123@`            |
| Delivery partner    | `/delivery-partner/login`    | `anjali.partner@apnaoptician.in`      | `Partner123@`              |
| Delivery partner    | `/delivery-partner/login`    | `suresh.partner@apnaoptician.in`      | `Partner123@`              |
| Delivery partner    | `/delivery-partner/login`    | `settlements.partner@apnaoptician.in` | `Partner123@`              |
| Manufacturer        | `/manufacturer/login`        | `rayban.manufacturer@apnaoptician.in` | `Manufacturer123@`         |
| Manufacturer seller | `/manufacturer-seller/login` | `rayban.retailer1@apnaoptician.in`    | `Retailer123@`             |

**Your own administrator** is created by the seed from `BOOTSTRAP_ADMIN_EMAIL` /
`BOOTSTRAP_ADMIN_PASSWORD`, alongside the seeded one. This matters: the boot-time
bootstrap only fires when _no_ admin exists, and the seed has just created one —
so an operator who seeded first and then signed in with their own address got
"invalid email or password" for an account that was never created. It is also
why the seed does not apply the bootstrap's 12-character minimum: this is the
demo clone, and refusing a short password would strand the owner the same way.
Use 12+ characters anywhere real.

### Forgot the administrator password?

Free hosts give you no shell, so `scripts/reset_operator.mjs` cannot run on one.
Set these two on the host and redeploy:

```dotenv
DEMO_ADMIN_RESET_PASSWORD=<the new password>
BOOTSTRAP_ADMIN_EMAIL=<the account to reset>
```

The boot log confirms it, and you should remove `DEMO_ADMIN_RESET_PASSWORD`
straight afterwards — it is a one-off, not a place to keep a password.

### Want the OTP screen in the demo?

The clone normally skips every second factor. To demonstrate the real flow:

```dotenv
DEMO_REQUIRE_OTP=true
```

Sign-in then goes password → OTP screen, exactly as in production. Because a
free host blocks outbound SMTP (Render blocks ports 25/465/587) and this clone
has no HTTP mail provider, **the code is shown on the page** instead of being
emailed. The flow is real; the delivery is not.

## 4. What the demo data contains

- 4 sellers with published stock of every eyewear product they can fulfil
- 2 shoppers, 2 staff, 1 executive, 3 delivery partners
- 1 manufacturer with its catalogue and one retailer account
- The eyewear catalogue (sunglasses, eyeglasses, reading glasses, contact
  lenses, solutions, accessories) with brands, variants and prices
- Coupons, sale events, help articles, blog posts and banners
- Orders spread across the status flow, so the consoles have something to show

Re-run `npm run demo:seed` at any time to get back to a clean, fully populated
state.

## 5. What is different

`DEMO_MODE=true` — the value that ships in `server/.env.example` — changes exactly four things:

1. **No second factor.** Every sign-in — customer, admin, seller, staff,
   executive, manufacturer, delivery partner — returns a session on a correct
   password. No OTP is generated, sent or asked for, and an enrolled
   authenticator is not demanded.
2. **Demo console identities are not refused.** The production build rejects the
   public demo logins on a real deployment; the demo clone does not.
3. **Where an OTP screen still exists** (password reset), any code is accepted,
   because nothing is emailed.
4. **The seeded accounts can be applied without ceremony** — `ALLOW_DEMO_SEED=true`.

Role authorization is **not** removed. Admin pages still require the admin role,
seller pages a seller, and every mutating route keeps its gate — a demo where
anyone could reach anything would stop being a copy of the product.

Set `DEMO_MODE=false` (or remove it) to make this clone behave exactly like the
production repository — OTP, step-up and demo-login refusal — with the same
seeded data. That is also what CI and `scripts/verify.mjs` run against, so the
real second-factor contracts keep being exercised.

## 6. Layout

```
client/   React storefront + all consoles (CRA, react-app-rewired)
server/   Express API, Mongoose models, routes, services
  fixtures/   the demo dataset and the only supported way to write it
scripts/      operational and verification tooling
docs/         go-live and launch-testing guides
SYSTEM.md     the full behavioural reference
```

## 7. Notes

- Payments: with no Razorpay keys configured, checkout falls back to cash on
  delivery and the card path says so honestly. Add test keys to `.env` to
  exercise the gateway flow.
- Prescriptions: `STORAGE_BACKEND=local` keeps uploads on disk so the flow works
  with no Cloudinary account.
- This repository is for demonstration and testing. Do not point it at real
  customer data, and do not deploy it publicly as-is: it has no second factor.
