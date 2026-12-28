# Setup guide

Copy `server/.env.example` to `server/.env` locally, or add the same names in your host's environment settings.
Restart the server after any change. Never commit real keys.

## 1. Needed to start
- `MONGODB_URI`: a MongoDB Atlas connection string.
- `JWT_SECRET`: a long random value (`openssl rand -hex 48`).
- `NODE_ENV=production`, `FRONTEND_URL` and `APP_URL`: your https address.
- `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD`: the first admin. Use a new, strong password.

## 2. Email codes (SMTP)
Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`. Test: sign in and check the code arrives.

## 3. Phone codes (Twilio SMS)
1. Create a Twilio account. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_FROM_NUMBER` or `TWILIO_MESSAGING_SERVICE_SID`.
2. For Indian numbers, complete DLT registration (sender ID and templates) first, or messages may be blocked.
3. Read `STEPUP_CHANNEL` in `.env.example`. Email stays as the fallback.

## 4. WhatsApp order updates
1. In Twilio, enable a WhatsApp sender (the sandbox works for testing) and set `TWILIO_WHATSAPP_FROM`.
2. Create one template per order status with `{{1}}` as the order number, and wait for approval.
3. Admin panel, Operations: paste each template ID, choose statuses, switch on, Save, then Send test.
4. Customers must tick "Send my order updates on WhatsApp" on their orders page.

## 5. Payments (Razorpay)
1. Start with test keys: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`.
2. Add a webhook in Razorpay pointing to your site's payment webhook route and set `RAZORPAY_WEBHOOK_SECRET`.
3. Place a test order, pay, check the order shows as paid, then refund it. Only then use live keys.
4. Seller payouts need the `RAZORPAYX_*` values.

## 6. Delivery (Shiprocket)
Set `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`, `SHIPROCKET_WEBHOOK_SECRET`, `SHIPROCKET_PICKUP_PINCODE`.

## 7. Images (Cloudinary)
Set `CLOUDINARY_URL` and `STORAGE_BACKEND` as described in `.env.example`.

## 8. Final checks
- `OTP_BYPASS_EMAILS`, `AUTH_OTP_BYPASS`, `ALLOW_DEMO_SEED`, `SEED_ON_BOOT` are unset on the live site.
- `/api/health` answers, and one full order works from a phone.
