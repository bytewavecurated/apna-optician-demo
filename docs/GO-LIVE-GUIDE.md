**1. Domain.** Buy apnaoptician.in at bigrock.com or namecheap.com (~₹600–900/yr). During checkout: skip extras, enable registrar lock. Sign up at cloudflare.com (free) and move DNS there (Cloudflare tells you which two nameservers to paste into the registrar).

**2. Razorpay (start this first — KYC takes days).** razorpay.com → Sign up → Dashboard → Account → Complete KYC (PAN + bank proof + founder photo). Settings → API Keys: generate TEST keys now, LIVE keys after approval. Developers → Webhooks: add URL `https://apnaoptician.in/api/payment/webhook`, event = `payment.captured`, copy the generated webhook secret.

**3. Server.** Rent a VPS at hetzner.com (CX22 ≈ €4/mo to start, CX32 ≈ €7/mo when busy — Delhi/FSN region) or digitalocean.com (2GB B1 ≈ $12/mo Bangalore, backup toggle +60%). OS: Ubuntu 24.04. You get an IP + root password by email.

**4. First login (SSH).** `ssh root@SERVER_IP` then, as root, once: add your own key (GitHub → Settings → SSH → copy a key, paste into /root/.ssh/authorized_keys), `apt update && apt install -y ufw fail2ban`, `ufw allow 22,80,443 && ufw enable`, `sed -i 's/#PasswordAuthentication yes/PasswordAuthentication no/' /etc/ssh/sshd_config && systemctl restart ssh`. From now on: `ssh -i yourkey root@SERVER_IP`.

**5. Software.** On the server: `curl -fsSL https://get.docker.com | sh && git clone git@github.com:bytewavecurated/optikart-test.git && cd optikart-test` (add the server's SSH key to the GitHub repo under Settings → Deploy keys, read-only).

**6. Database.** Simplest (fits the first tens of thousands): the MongoDB container from this repo's compose file with a named volume + nightly dump to scripts/backup-mongo.sh (cron adds one line; push dumps off-box to a Hetzner Storage Box ≈ €4/mo at b24.hetzner.com or any B2 bucket at backblaze.com ≈ $6/mo). Later: mongodb.com → Atlas free tier → M10, then just change MONGODB_URI.

**7. Email.** resend.com → sign up → API Keys → create `re_...`. Later (once step 1 exists): Domains → add apnaoptician.in → paste the 3 DNS records Cloudflare shows you → change MAIL_FROM to `Apna Optician <hello@apnaoptician.in>`. Until then onboarding@resend.dev works for all OTP/invoice mail.

**8. Error reporting (optional, 5 min).** sentry.io → free Dev plan → create Project (Node) → copy the two DSNs (they differ per platform): `SENTRY_DSN=...` and `REACT_APP_SENTRY_DSN=...`.

**9. The single env file.** On the server: `cp server/.env.example .env.production && chmod 600 .env.production`, then fill:

- `NODE_ENV=production`, `PUBLIC_DOMAIN=apnaoptician.in`, `FRONTEND_URL=https://apnaoptician.in`
- `JWT_SECRET=` run `openssl rand -hex 48`, paste output
- `MONGODB_URI=mongodb://mongo:27017/apnaoptician` (step 6 choice)
- `RAZORPAY_KEY_ID/SECRET` + `RAZORPAY_WEBHOOK_SECRET` (step 2)
- `RESEND_API_KEY` + `MAIL_FROM="Apna Optician <onboarding@resend.dev>"` (step 7)
- `ADMIN_EMAIL=your@real.email`, `BOOTSTRAP_ADMIN_EMAIL/BOOTSTRAP_ADMIN_PASSWORD` (invent a strong pair now, keep it in a password manager)
- `ALLOW_DEMO_SEED=false`, `THREAT_AUTOBLOCK=true`
- optional: `CLOUDINARY_URL` (cloudinary.com → free → copy connection string), `SENTRY_*` (8), `UPSTASH_REDIS_REST_URL/TOKEN + REDIS_URL` (upstash.com → free Redis → copy both REST box + rediss:// box), `REACT_APP_POSTHOG_KEY` (posthog.com → free), `TRIGGER_SECRET=` one more `openssl rand -hex 24` output

**10. DNS.** Cloudflare dashboard → DNS: A record `@` → server IP, A record `www` → same IP, proxy grey (DNS-only) at first (orange/cloud later, once TLS proves out). Wait 5 minutes: `ping apnaoptician.in` returns your server IP.

**11. TLS + web server.** On the server: `apt install -y nginx certbot python3-certbot-nginx`, create `/etc/nginx/sites-enabled/apnaoptician` (copy this repo's `client/nginx.conf` blocks upstreamed to the api container is already handled by compose — for host-nginx, proxy all ports 443 to `127.0.0.1:80`), then `certbot --nginx -d apnaoptician.in -d www.apnaoptician.in`. HTTPS green with auto-renew.

**12. Launch.** In the repo folder on the server: `docker compose --env-file .env.production up -d --build` → `docker compose ps` (both healthy) → `curl -s localhost/api/health` → `{"success":true...}`. If boot prints REFUSE lines about missing env, it's the guard working — fix the named line, up again.

**13. First five minutes inside.** Open https://apnaoptician.in/admin → the BOOTSTRAP admin from step 9 signs in → Admin → Security Desk → enroll Google Authenticator (TOTP) — closes the break-glass door — change any other demo password you touched, run `npm run deprovision:demo` inside server/ if the catalog demo rows aren't wanted, and delete unused seeded consoles.

**14. ₹1 end-to-end dress rehearsal.** Switch app to TEST keys first: place an order as a fresh customer (phone + OTP + DOB prompts should appear), pay with card 4111 1111 1111 1111, verify: order → paid, invoice mail in inbox, seller panel shows it, Threat Watch clean, no browser-console errors. Repeat once with ₹1 of your own money on LIVE keys (Settings → API Keys → activate mode after KYC email), refund it from the Razorpay dashboard, confirm the return flow.

**15. External timers (optional).** After TRIGGER_SECRET is set, any scheduler works: simplest is on the server `crontab -e` → `*/5 * * * * curl -s -X POST -H "x-ops-secret: SECRET" https://apnaoptician.in/api/ops/sweeps > /dev/null`; the premium version is a Trigger.dev (trigger.dev → free Hobby → HTTP task, same URL/header, every 2–5 min).

**16. Announce.** Flip Cloudflare proxy to orange (CDN+DDoS) after 24h of clean HTTPS, submit sitemap to Google Search Console (search.google.com/search-console → add property → the app already serves /sitemap.xml), open uptime.kuma.pet (free) pinging /api/health, and message your first customers.

**Monthly 10-minute ritual.** Restore one backup into a scratch container (the repo's drill script does it), skim Threat Watch (blocks doing their job? legitimate ISP blocked? lift+note), read Sentry for new error signatures, check Razorpay settlements vs dashboard Orders, rotate staff logins that left, `git pull && docker compose up -d --build` when updates land.

**Cost summary (Dec-2026 ballpark; verify at signup).** Launch: domain ₹60–75/mo-equivalent + VPS ₹350–1,100 + backups ₹300–450 + mail/obs/redis free tiers + Razorpay 2%/txn on real sales = ₹750–1,600/month. 10k users: VPS CX32 ₹1,300, Resend pro ₹1,400 if volume demands, Cloudinary ~₹0–2,500 by traffic, Atlas M10 ₹4,800 only if you choose managed DB, PostHog/Sentry/Upstash most-likely still ₹0 → roughly ₹3,000–8,000/month, all sliders, no rewrite.
