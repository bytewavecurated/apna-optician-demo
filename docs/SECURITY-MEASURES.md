**Password hashing (bcrypt)** — every account's password is stored only as a salted bcrypt hash; the server never holds or logs the plaintext.

**Password composition screen** — obvious and breached passwords (a blocklist including known leak strings, plus length/class rules) are refused at sign-up and change; behaviour is env-switchable between advisory and enforcing.

**Breach-credential check** — optional screen against leaked-password references before accepting a new password (BREACH_SCREEN env).

**Login lockout** — three wrong passwords lock that account for two minutes across all seven consoles (customer, seller, manufacturer, executive, staff, delivery partner, admin) — one shared policy constant, not seven copies.

**Rate limits on sign-in, OTP and reset** — named limiters wrap auth attempts, OTP requests and probes, login-IP storms, payments and paid features; counters can share a Redis (works with Upstash over TLS) so replicas behave as one machine.

**Step-up verification (email OTP)** — after a set number of successful password logins (default 3), the next sign-in must clear a fresh one-time code sent by email; verification restarts the counter. A stolen password is therefore not a permanent key.

**Authenticator app factor (TOTP)** — RFC 6238 time-based codes, self-hosted secret storage encrypted AES-256-GCM under a server-derived key. Enrolled accounts answer the authenticator every login, replacing email OTP.

**Phone OTP channel** — step-up can switch from email to SMS by configuration, with honest refusal when no SMS provider is wired.

**Login tickets** — every second-factor challenge binds to a short-lived single-use ticket, so a verified step-up cannot be replayed into a second session and a captured ticket dies in minutes.

**Recovery desk (admin Security Desk page)** — changing someone's sign-in email/phone or resetting access requires the acting admin to re-prove their own password first; temp passwords show exactly once; email moves verify the new address by OTP before committing; every action writes an audit row.

**Security audit ledger** — a dedicated collection (SecurityAudit) records recovery actions, blocks/unblocks and break-glass uses, with actor, target and reason.

**Bootstrap break-glass + CLI escape** — if a production machine's mail transport is entirely down, the two documented owner accounts may pass step-up by password alone, each use logged and audited, and TOTP enrolment retires the path; scripts/reset_operator.mjs (needs server-shell access, typed confirmation in production) is the last resort.

**Console session timeouts** — consoles expire after 15 idle minutes; customer sessions last 30 days but carry no console power; leaving a console area ends the console session in the browser immediately, so a stolen storefront cookie is not an admin key.

**Role-based access control** — distinct verification middlewares guard every privileged route; tokens carry role and expiry, algorithm pinned to HS256 (no alg-confusion attacks).

**Signed-in users see only their own data** — object-level ownership checks on orders, returns, invoices, prescriptions and console scopes; an authorization-coverage CI audit fails if any data-changing route lacks a gate; the attack suite probes every ID pattern for cross-account reads.

**Server-side money truth** — order totals, coupon discounts and payment amounts compute on the server from its own catalog; the browser's numbers are display hints. A payment order whose amount disagrees with the server is refused; webhook-settled amounts reconcile against the stored order, never against the request.

**NoSQL injection guard** — inbound middleware strips operator keys ($ne, $where, …) from bodies, queries and params before the database sees them, and records each attempt with source address into the threat pipeline.

**Query discipline** — all access is through Mongoose schemas (no concatenated queries); bodies never reach find() raw, verified structurally in CI.

**Form validation on the server** — every write route type-checks and range-checks its inputs (lengths, enums, ids, counts, prices re-read from the catalog) before persisting; client-side field rules are for feel, never for trust.

**Stored-XSS sanitisation** — free text that renders back to others (bios, shop descriptions, blog content) passes through a tag-allowlist sanitizer before storage.

**Content-Security-Policy** — scripts pinned to the site plus the Razorpay checkout origin, no inline/eval, object/embed forbidden, forms to self+gateway, with a violation-report endpoint so miscreants' blocked payloads reach the operator.

**Security headers** — frame Deny, nosniff, referrer and permissions policy tight (camera/mic only where the lens try-on needs them), HSTS once TLS is up.

**Upload caps and type truths** — size-capped multer, magic-byte content verification (file must be what it claims), regenerated filenames, image/SVG policy guards, and no request-shaped paths ever reach file APIs; a route can never be tricked into serving or writing outside the intended roots.

**No web exposure of secret files** — the app serves only its built front-end directory and the uploads folder; env files, keys and source live outside any served root; the web server explicitly denies all dotted paths (/.env, /.git) and never lists directories.

**JWT and secret hygiene** — boot refuses a missing or short signing secret in production; secrets never enter git (pre-commit audit + CI scan); no browser variable ever receives an API secret (the bundle holds only origin-scoped public keys by design).

**Secrets stay server-side** — payment key secrets, mail keys, SMS keys, Redis URLs and AI providers live in server env files; the browser receives only the values that are safe by nature (the Razorpay publishable id, the Sentry public DSN, the PostHog project key), each also allowlisted on its provider side.

**Demo accounts refused on real production** — the seeded console identities, whose passwords are public in this repository by design, are refused by all seven login routes once a box is production-mode, unless the env file states loudly it is a staging machine (ALLOW_DEMO_SEED); a deprovision script strips demo rows; CI proves the app cannot seed anything at boot.

**Debug conveniences are development-scoped** — OTP bypass, dev codes in responses, fixture shortcuts, verbose errors: each is proven inert in production by dedicated suite scenarios; production error answers are scrubbed sentences with a traceable request id while the full cause goes to logs and (when configured) Sentry — stack traces never reach a browser.

**Transport: HTTPS everywhere** — TLS terminates at the reverse proxy (Let's Encrypt), HTTP redirects to HTTPS, HSTS applies, cookies carry Secure/HttpOnly, CSP blocks mixed content; the socket layer rides the same TLS (wss).

**Threat correlation and auto-block** — every address-carrying security event feeds a per-IP severity window; machine-scale probing (recon path storms, injection payloads, forged webhook signatures, honeypot triggers) past threshold blocks the source at the application edge (default 25 high marks / 5 minutes, env-tunable). Valid admin bearers always pass — recorded as bypasses, never silently.

**Threat Watch desk** — the admin page showing attempts per address with counts, kinds and sample paths; manual block/lift with audit trails; blocks mirror to shared Redis when configured, surviving restarts and replicas.

**Webhook signature verification** — payment webhooks authenticate by HMAC over the EXACT raw request bytes (captured before parsing), compared in constant time; mismatches 401 and count as high attack marks.

**Coupon misuse ledger** — per-account and per-code usage, including revocation accounting for cancelled orders, closes redemption loops.

**Unpaid-order expiry** — unpaid orders expire on a timer, returning stock and rolling back coupons; an optional secret-gated ops endpoint lets an external scheduler kick the same sweep (route is a silent 404 until configured; constant-time secret; the in-process timer keeps running regardless).

**Checkout integrity gates** — orders require date-of-birth on file and a verified contact number; incomplete profiles get guided top-up (428 shapes), not silence.

**Minor governance** — under-13 accounts cannot sign up or order; 13–17 requires yearly guardian consent, a ₹5,000 daily spend cap, no contact lenses, no face uploads, no marketing; the admin governance page mirrors live policy with the affected account list.

**Biometric guardrails** — face uploads are refused at the route unless the account is an adult; try-on works without storing faces; the raw image is processed for the session and is not turned into a searchable biometric record.

**Injection-class postures the code refuses to create** — no shell calls in any request path (RCE), no request-shaped outbound URLs (SSRF, plus metadata-IP checks), no XML parsers in the graph and buffer-only sheet imports (XXE), no server-side templates over request data (SSTI), no sendFile from params (LFI), no legacy protocol stacks (kerberos/ldap/snmp) — all of it enforced by CI grep gates, not memory.

**Enumeration resistance** — uniform answers on login/register/reset; alias-folded emails; per-target reset flood caps; a honeypot field that only bots fill.

**Error surface scrubbing + request ids** — production never shows internals; logs are volume-capped so they cannot fill the disk; every request carries an id linking the user's sentence to the server's story.

**Skeleton screens, lazy loading, bounded lists** — product grids preview layout with shimmer placeholders while data arrives (reduced-motion honored), images load lazily with async decoding, Cloudinary serves modern formats with auto quality, and every list route caps its rows (orders, invoices, commissions, catalogues) so growth cannot turn a page into a timeout; slow work (expiry sweeps, settlements, notifications) runs on timers outside request threads, and the schedulers can be externalised without trusting them.

**Upstream timeouts everywhere** — every outbound call has a hard deadline (axios default for shipping/vision/speech, SMTP connect/greeting/socket timers, abort-signal clocks on Resend and Upstash); a hung vendor degrades one feature instead of holding sockets open.

**Health endpoint discipline** — liveness without leaking versions, connection strings or dependency shapes.

**Dependency security gate** — CI installs from lockfiles and fails on known advisories in the HTTP/socket stack (engine.io, ws pinned); npm audit runs are part of the pipeline.

**Backup and restore drill** — dumps (database + uploads) run on schedule and CI repeatedly RESTORES one into a scratch instance and boots the app against it, so "we have backups" means "restored successfully, recently".

**Container posture** — pinned base images, declared volumes only, database unreachable from outside the compose network, healthchecks, log caps; compose plan validated in CI.

**Email authenticity** — transactional mail sends from the domain itself (SPF/DKIM/DMARC on Resend or SMTP), so OTPs and invoices arrive as verifiable mail, not spoofable-looking noise.

**Consent and privacy doors** — marketing consent is opt-in per user; analytics never loads without explicit visitor permission (opt-out resets identifiers); Sentry telemetry runs with PII export off; noindex protects non-public deploys.

**61-group verification harness** — every measure above is exercised end-to-end in CI on a booted API plus a jsdom render layer for component crashes: injection suite, auth/lockout/MFA lifecycle, IDOR sweeps, money binding, webhook forgery, upload abuse, age gates, coupon ledger, threat lifecycle (storm → block → admin bypass → lift), banner contract, render contracts, CSP modes, limiter stores, restore drill, and the structural audits (secrets, authorization, attack surface, golive assertions).
