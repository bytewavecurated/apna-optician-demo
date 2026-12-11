# Putting the demo online

Free, no card, with Razorpay in **test mode** so anyone can walk the whole flow
and no money moves. Fifteen minutes end to end.

The demo is the storefront clone with `DEMO_MODE` on: no OTP anywhere, public
logins, and a seeded catalogue. It is meant to be poked at, not trusted.

---

## 1. Razorpay test keys

Test mode is a full sandbox of your account. It needs no KYC and no activation.

1. Log in at [dashboard.razorpay.com](https://dashboard.razorpay.com).
2. Flip the **Test Mode** toggle at the top of the dashboard. The header turns
   orange — you are now in the sandbox, not your real account.
3. **Account & Settings → API Keys** (under _Website and app settings_).
4. **Generate Test Key**. You get a Key ID and a Key Secret.
   - Key ID starts with `rzp_test_` — if it starts with `rzp_live_` you are in
     the wrong mode.
   - **The secret is shown once.** Copy it now.
5. Test-mode webhooks are separate from live ones and do not carry over:
   **Account & Settings → Webhooks → Add New Webhook**,
   URL `https://<your-demo-url>/api/payment/webhook`,
   secret: any random string you choose (this becomes `RAZORPAY_WEBHOOK_SECRET`),
   events: `payment.captured`, `payment.failed`, `order.paid`.

### Paying with a test card

Any future expiry, any CVV, any 4–10 digit OTP on the mock bank page approves.

| Card                        | Number                |
| --------------------------- | --------------------- |
| Visa credit (success)       | `4072 0000 0000 1003` |
| Visa debit (success)        | `4100 2800 0000 1007` |
| Mastercard credit (success) | `5320 0000 0000 1000` |
| RuPay credit (success)      | `6527 6589 0000 1005` |

For a failure, pay with a success card and choose **Failure** on the mock bank
page. Test-mode UPI works too: use any test VPA, and `success@razorpay` /
`failure@razorpay` to force the outcome.

No real money is involved. If you ever see "card issuer is invalid", you are
using live keys with a test card.

---

## 2. Database

Reuse the Atlas cluster from the storefront — **different database name**, so
demo data never mixes with real data:

```
mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/apnaoptician-demo?retryWrites=true&w=majority
```

Atlas creates it on first write. Nothing to create in the UI.

If you make a fresh cluster instead, add your **host's** IP under Network
Access. Render's egress IPs are not fixed, so either use their static-IP add-on
or allow `0.0.0.0/0` — acceptable for a database that holds only demo data.

---

## 3. Deploy on Render (free)

Render's free web service is the least friction: 512 MB, no card, HTTPS and a
`*.onrender.com` URL included. Region **Singapore** for Indian latency.

1. Push this repository to GitHub (already done).
2. [render.com](https://render.com) → **New → Blueprint** → pick the repo.
   `render.yaml` in the root supplies the build and start commands.

   > If the blueprint ever fails to sync, create the service by hand instead —
   > **New → Web Service** — with these two commands:
   >
   > ```
   > build: npm install --include=dev --prefix server
   > start: cd server && npm run demo
   > ```
   >
   > The client is already built and committed (`client/build`, 3.5 MB), so the
   > host never runs a React build. That is deliberate: a CRA build of this app
   > needs 1–2 GB and Render's free instance has 512 MB, which ends in
   > `Reached heap limit` rather than a deploy.
   >
   > **After changing anything in `client/src`**, rebuild and commit it:
   >
   > ```bash
   > cd client && npm run build && cd .. && git add client/build && git commit -m "Rebuild client"
   > ```

3. It prompts for the secrets marked `sync: false`. Fill in:

| Variable                                             | Value                                    |
| ---------------------------------------------------- | ---------------------------------------- |
| `MONGODB_URI`                                        | the `/apnaoptician-demo` URI from step 2 |
| `BOOTSTRAP_ADMIN_EMAIL`                              | your address                             |
| `BOOTSTRAP_ADMIN_PASSWORD`                           | 12+ characters                           |
| `ADMIN_EMAIL`                                        | same as the bootstrap email              |
| `CLOUDINARY_CLOUD_NAME` / `_API_KEY` / `_API_SECRET` | from cloudinary.com → Dashboard          |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET`            | the `rzp_test_…` pair from step 1        |
| `RAZORPAY_WEBHOOK_SECRET`                            | the string you chose in step 1           |

4. **Create Web Service**. First build takes 5–10 minutes (the React build is
   the slow part).
5. Once it is live, add one more variable and redeploy:

```dotenv
FRONTEND_URL=https://your-app.onrender.com
APP_URL=https://your-app.onrender.com
PUBLIC_DOMAIN=your-app.onrender.com
```

`FRONTEND_URL` is the CORS origin. Without it the site loads but every API call
is refused.

---

## 4. What the free plan does and does not do

|               | Reality                             | What it means for the demo                                                                                |
| ------------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Idle sleep    | sleeps after 15 min, ~1 min to wake | the first visit after a quiet spell shows a loading page — normal, not broken                             |
| Filesystem    | ephemeral                           | uploads must go to Cloudinary (`STORAGE_BACKEND=cloudinary`); anything written to disk is lost on restart |
| Outbound SMTP | ports **25/465/587 blocked**        | no sign-in codes (DEMO_MODE needs none) and invoice mail will not send; both are reported, not silent     |
| Hours         | 750 instance-hours/month            | one service, all month — enough                                                                           |
| Restarts      | can happen any time                 | the seed skips a non-empty database, so a restart does not wipe your demo data                            |
| WebSockets    | supported                           | live order and notification updates work                                                                  |

---

## 5. Before you share the link

`DEMO_MODE=true` means **anyone who finds the URL can sign in as the
administrator**. That is the point of a demo, and it is fine because:

- the database holds only seeded demo data;
- Razorpay is in test mode, so no money can move;
- `NOINDEX=true` keeps it out of search results.

Keep it that way. Do not point this at a database with anything real in it, and
do not put live Razorpay keys on it.

If you want it private anyway, put a shared password in front at the host level
(Render does not offer one on the free plan; Cloudflare Access does, free).

---

## 6. Everyday commands

```bash
npm run demo          # seed an empty database, then serve  (what Render runs)
npm run demo:seed     # wipe the demo dataset and rebuild it
npm run deprovision:demo   # remove demo rows, keep anything you created
```

Re-seeding is how you get back to a clean catalogue after people have clicked
around — the seed clears the collections it owns and leaves the rest.
