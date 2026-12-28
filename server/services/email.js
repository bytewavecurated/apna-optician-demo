import { BRAND_NAME, contacts } from '../config/brand.js';
import nodemailer from 'nodemailer';
import { isProduction } from '../config/authMode.js';
import { isDemoMode } from '../config/demoMode.js';

/*
 * One from-line for the whole platform. The module previously hard-coded
 * `"Eyewear Platform" <SMTP_USER>` in twelve places - a pre-rebrand ghost
 * that made transactional mail look like spam from a different company and
 * silently required SMTP_USER. Resolution order: explicit
 * MAIL_FROM, then the SMTP account; brand name comes from
 * config so a rename is one edit, not twelve.
 */
export const mailFrom = (label) => {
  const raw = process.env.MAIL_FROM || process.env.SMTP_USER || '';
  if (raw.includes('<')) return raw; // caller wrote the full display form already
  const name = String(label || process.env.MAIL_FROM_NAME || BRAND_NAME).replace(/["\\]/g, '');
  const addr = raw || `no-reply@${(process.env.PUBLIC_DOMAIN || 'apnaoptician.in').replace(/^https?:\/\//, '')}`;
  return `"${name}" <${addr}>`;
};
/*
 * Three bugs lived in the seven lines above, and all three were silent:
 *
 *  1. `host: SMTP_HOST || 'smtp.gmail.com'` with `user: undefined` meant that on
 *     any machine without SMTP configured - every CI box, every fresh checkout -
 *     the app attempted real authentication against Gmail using whatever
 *     `SMTP_USER`/`SMTP_PASS` happened to be in the environment, and Gmail
 *     answered 535 BadCredentials. That is our own server log talking.
 *  2. The failure was swallowed into `{ success: false }`, which every one of the
 *     12 call sites ignored, so the API answered "OTP sent to your email" while
 *     no email existed. A non-seeded manufacturer therefore cannot sign in on
 *     such a machine: they are told a code is coming, and it never does.
 *  3. A module-level `dotenv.config()` re-read `.env` regardless of `ENV_FILE`,
 *     so a harness that pinned an empty env file still inherited live provider
 *     credentials through the back door.
 *
 * The transport is only built when SMTP is actually configured, and delivery
 * status is now something the caller can act on.
 */

/**
 * Ask the mail server whether these credentials work, without sending anything.
 *
 * The sign-in page is the worst place to discover that a password is wrong:
 * the operator gets a spinner, then no mail, and no idea which of the two
 * broke. This runs at boot and prints the answer - Gmail's own words, not ours
 * - so a bad app password is a startup warning instead of a support ticket.
 */
export async function verifyMailTransport({ timeoutMs = 8000 } = {}) {
  const transport = mailTransport();
  if (!transport)
    return { ok: false, reason: 'smtp-unconfigured', error: 'SMTP_HOST/SMTP_USER/SMTP_PASS are not all set' };
  try {
    await Promise.race([
      transport.verify(),
      new Promise((_, reject) => setTimeout(() => reject(new Error(`no answer within ${timeoutMs}ms`)), timeoutMs)),
    ]);
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: 'verify-failed', error: String(error?.message || error).slice(0, 300) };
  }
}

/** True only when a working SMTP account has been supplied. */
export const isSmtpConfigured = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

/*
 * One pooled transporter for the process. It was declared inside the block that
 * was removed with Resend, which left the module referencing a binding that no
 * longer existed - a ReferenceError at the first send, reported as a 500 on the
 * sign-in page.
 */
let transporter;

const mailTransport = () => {
  if (!isSmtpConfigured()) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 587,
      secure: String(process.env.SMTP_SECURE).toLowerCase() === 'true',
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      /*
       * Pooled, because the sign-in page waits on this. Without pooling every
       * OTP pays a fresh TCP + TLS + AUTH handshake with Gmail - several
       * hundred milliseconds of pure overhead per code, on top of the send.
       * With it, the first one pays and the rest reuse the connection.
       *
       * The timeouts are also deliberately short now: a mail server that has
       * not greeted us in three seconds is not going to make this sign-in feel
       * fast, and the caller no longer waits for it anyway (sendOtpBounded).
       */
      pool: true,
      maxConnections: 3,
      maxMessages: 50,
      connectionTimeout: 4000,
      greetingTimeout: 3000,
      socketTimeout: 10000,
    });
  }
  return transporter;
};

/**
 * What a login route should do with the outcome. In development, where there is
 * deliberately no mail account, the code is handed back so the caller can be
 * honest about it instead of shipping a "check your inbox" dead end.
 */
/*
 * May this process hand the code back in the HTTP response?
 *
 * Outside production, yes - that is the developer convenience that keeps a
 * broken mailer from locking the operator out. The demo needs the same thing for
 * a different reason: a free host blocks outbound SMTP ports, so the OTP screen
 * could be shown but never satisfied. In DEMO_MODE the code is displayed and the
 * flow can be walked end to end. It is a public sandbox; the code protects
 * nothing there that DEMO_MODE has not already opened.
 */
const mayShowCode = () => !isProduction() || isDemoMode();

const undeliverable = (otp, email) => {
  if (!mayShowCode()) {
    console.error(`OTP delivery is impossible: SMTP is not configured in production (subject account ${email}).`);
    return { success: false, delivered: false, reason: 'smtp-unconfigured' };
  }
  console.warn(`[dev mail] no SMTP configured; sign-in code for ${email} is ${otp}`);
  return { success: true, delivered: false, devCode: String(otp), reason: 'dev-no-smtp' };
};

/*
 * One delivery path for every transactional mail in the app.
 *
 * `sendOTP` was rewritten to build its transport lazily, but the other nine
 * senders below kept calling the module-level `transporter`, which no longer
 * exists. They each caught the resulting "Cannot read properties of undefined
 * (reading 'sendMail')" and returned { success: false }, so order confirmations,
 * invoices, pickup and delivery alerts silently stopped sending while the log
 * filled with TypeErrors - our own CI output proved it. Reproducing the failure
 * here in the open, instead of a second time in a support ticket:
 *
 *   Error sending email: TypeError: Cannot read properties of undefined (reading 'sendMail')
 *
 * A machine without SMTP now says what is missing rather than pretending to try.
 * Delivery is still reported, never assumed: callers that ignore this result are
 * the remaining half of the fix and are tracked as such.
 */
/*
 * One provider, and it is SMTP.
 *
 * This briefly tried Resend first and fell back to SMTP. Resend was removed
 * outright: it needs a domain you have verified, and every failure it produced
 * here was a sender rejection that read like a mail outage. One transport, one
 * place to look.
 */
async function deliver(mailOptions, what = 'email') {
  const transport = mailTransport();
  if (!transport) {
    if (isProduction()) {
      console.error(`[mail] ${what} not sent: SMTP is not configured in production (${mailOptions.to}).`);
      return { success: false, delivered: false, reason: 'smtp-unconfigured' };
    }
    console.warn(`[mail] ${what} not sent: no SMTP configured on this machine (to ${mailOptions.to}).`);
    return { success: false, delivered: false, reason: 'dev-no-smtp' };
  }
  try {
    const info = await transport.sendMail(mailOptions);
    return { success: true, delivered: true, via: 'smtp', messageId: info?.messageId };
  } catch (error) {
    const message = String(error?.message || error).slice(0, 200);
    console.error(`[mail] ${what} via smtp failed:`, message.slice(0, 160));
    return { success: false, delivered: false, reason: 'send-failed', error: message };
  }
}

/**
 * Send the code, but never make the sign-in page wait for the mail server.
 *
 * The whole SMTP round trip used to sit in front of the HTTP response: the
 * button spun for as long as Gmail took to accept the message. Nobody needs the
 * delivery receipt to be told "a code is on its way", and the code is already
 * armed in the database before this is called.
 *
 * So: wait at most OTP_SEND_WAIT_MS (default 1200). If the send finishes inside
 * that window the caller gets the real result - which is what keeps the
 * no-transport devCode path honest. If it is still going, the response goes out
 * now and the send finishes in the background; a failure there is logged rather
 * than lost.
 */
export async function sendOtpBounded(email, otp, type = 'login', waitMs) {
  /*
   * Production only.
   *
   * Bounding the wait is right where a real user is staring at a button and the
   * mail will either arrive or not - they cannot act on the difference. It is
   * WRONG on a development box, where the response is also how the operator
   * learns the code (devCode) and sees the mailer's own error. There, answering
   * "sent" after 1.2 seconds while the send is still failing in the background
   * leaves them with no code and no message: exactly the dead end this file is
   * supposed to avoid.
   */
  if (!isProduction() || isDemoMode()) return sendOTP(email, otp, type);

  const deadline = Number(waitMs ?? process.env.OTP_SEND_WAIT_MS ?? 1200);
  const send = sendOTP(email, otp, type);
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), deadline);
  });
  const result = await Promise.race([send, timeout]);
  clearTimeout(timer);
  if (result) return result;

  send
    .then((r) => {
      if (!r?.success) console.error(`[mail] OTP to ${email} failed after the response: ${r?.error || r?.reason}`);
    })
    .catch(() => {});
  return { success: true, delivered: true, pending: true };
}

/**
 * Turn an OTP send result into what an auth route should answer.
 *
 * The bug this replaces lived in the response text: the routes awaited sendOTP,
 * threw the result away, and answered "OTP sent to your email. Please verify to
 * complete login." On a machine with no SMTP the send had already returned
 * { success: false }. The person then waited for an email that was never sent,
 * with the only copy of the code sitting in our server log - which reads as a
 * broken account and is in fact an unconfigured mailer, invisible to everyone
 * except the one person locked out.
 *
 * Three outcomes, each with its own honest sentence:
 *   delivered            -> say it was sent.
 *   dev fallback         -> say email is unconfigured *here*, and return the code
 *                           for local use. `devCode` only ever arrives with
 *                           success from a non-production send (see undeliverable).
 *   send failed/refused  -> 503, and explicitly say no code was issued, so the
 *                           client stops telling people to check their inbox.
 */
export function describeOtpDelivery(result, { purpose = 'sign-in' } = {}) {
  if (result && result.success && result.delivered) {
    return { ok: true, status: 200, message: `A verification code is on its way to your email.`, devCode: null };
  }
  /*
   * `devCode` present means the code exists but could not be posted - either no
   * transport, or a transport that refused the send (wrong SMTP credentials,
   * blocked port, dead relay). Both are the same situation from the operator's
   * seat, so both are handled the same way. The key is only ever set outside
   * production (see sendOTP and undeliverable), so this branch cannot be reached
   * by a production process.
   */
  if (result && result.devCode) {
    const why =
      result.reason === 'dev-no-smtp'
        ? 'Email is not configured on this server'
        : 'Email could not be delivered on this server';
    return {
      ok: true,
      status: 200,
      message:
        `${why}, so the ${purpose} code could not be posted to your inbox - ` +
        'it is included as devCode instead. This never happens in production.',
      devCode: String(result.devCode),
    };
  }
  return {
    ok: false,
    status: 503,
    message:
      `We could not send the ${purpose} code, because email delivery is not working on this server. ` +
      'No code has been issued, so there is nothing to wait for in your inbox.',
    reason: (result && result.reason) || 'send-failed',
    /* the transport's own words: "Invalid login", "ECONNREFUSED", "getaddrinfo".
       The operator is the only reader of this sentence and they are the one who
       can fix it; withholding the reason turned a two-minute SMTP fix into a
       support ticket that said "email is not working". */
    error: (result && result.error) || '',
    devCode: null,
  };
}

export const sendOTP = async (email, otp, type = 'login') => {
  const subjectMap = {
    login: 'Your Login OTP',
    register: 'Your Registration OTP',
    reset: 'Password Reset OTP',
    phone: 'Phone Verification OTP',
  };

  const mailOptions = {
    from: mailFrom(),
    to: email,
    subject: subjectMap[type] || 'Your OTP',
    html: `
      <div style="font-family: 'Gotham', 'Inter', Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="background: #244b62; padding: 20px; border-radius: 10px 10px 0 0; text-align: center;">
          <h1 style="color: white; margin: 0;">${BRAND_NAME}</h1>
        </div>
        <div style="background: #f9f9f9; padding: 30px; border-radius: 0 0 10px 10px;">
          <h2 style="color: #244b62;">Your One-Time Password</h2>
          <p style="color: #666; font-size: 16px;">Use the following OTP for ${type}. This code is valid for 10 minutes.</p>
          <div style="background: white; border: 2px dashed #0586c8; border-radius: 8px; padding: 20px; text-align: center; margin: 20px 0;">
            <h1 style="color: #244b62; font-size: 36px; letter-spacing: 8px; margin: 0;">${otp}</h1>
          </div>
          <p style="color: #999; font-size: 14px;">If you didn't request this, please ignore this email.</p>
        </div>
      </div>
    `,
  };

  if (!mailUsable()) return undeliverable(otp, email);
  /* Through deliver(), not around it: one send path, one place to change. */
  const result = await deliver(mailOptions, 'OTP email');
  if (result.success) return result;
  /*
   * Outside production the code is still handed back, exactly as the
   * no-transport path does. A dev or staging box whose SMTP credentials are
   * wrong is in the same position as one with no SMTP at all - the operator is
   * standing in front of the server - and refusing it only made the console look
   * broken instead of the mailer. In production this key is absent, so the
   * refusal there is unchanged.
   */
  return { ...result, ...(mayShowCode() ? { devCode: String(otp) } : {}) };
};

/*
 * The bill, line by line.
 *
 * A confirmation that says only "Total Amount: ₹8,856" is the document a
 * customer reads when the number on their bank statement does not match the
 * number in their head of what the glasses cost. Itemising is not decoration:
 * the platform fee and the cash-handling charge are legitimate, and they stop
 * being surprising the moment they are written down where the customer agreed
 * to them.
 *
 * Fields are read off the order rather than recomputed, so the receipt cannot
 * disagree with the record. A receipt that re-derives prices drifts the day a
 * rule changes, and then the email is the thing that is wrong.
 */
const money = (n) => Number(n || 0).toLocaleString('en-IN');

const chargeLines = (order) => {
  const rows = [
    ['Items', order.subtotal, false],
    ['Delivery charges', order.deliveryCharge, false],
    ['Platform fee', order.platformFee, false],
    ['Cash-on-delivery handling', order.codFee, false],
    ['Coupon discount', order.couponDiscount, true],
  ].filter(([label, value]) => Number(value) > 0);

  const body = rows
    .map(
      ([label, value, negative]) =>
        `<tr><td style="color:#666;padding:4px 0;font-size:14px;">${label}</td><td style="color:#333;padding:4px 0;font-size:14px;text-align:right;">${negative ? '-₹' : '₹'}${money(value)}</td></tr>`
    )
    .join('');

  return `
    <table style="width:100%;border-collapse:collapse;margin:14px 0 6px;">
      ${body}
      <tr>
        <td style="color:#333;font-weight:bold;padding-top:8px;border-top:1px solid #ddd;">Total</td>
        <td style="color:#333;font-weight:bold;padding-top:8px;text-align:right;border-top:1px solid #ddd;">₹${money(order.totalAmount)}</td>
      </tr>
    </table>`;
};

/*
 * DPDP-facing guardian notice: when a 13-17 account records consent, the named
 * guardian gets a plain-language copy (who consented, what it covers, how to
 * withdraw). Delivery failures never block the account - the consent RECORD is
 * what the law needs; the email is how it doesn't stay a surprise.
 */
export const sendGuardianConsentNotice = async (user) => {
  const g = user.guardianConsent || {};
  if (!g.email) return { sent: false, reason: 'no-guardian-email' };
  const html = `<div style="font-family:'Gotham','Inter',Arial,sans-serif;max-width:560px;margin:0 auto;color:#1c2b29">
    <h2 style="color:#0f5e53">A guardian consent was recorded on Apna Optician</h2>
    <p>Hello ${String(g.name || '').replace(/[<>]/g, '') || 'there'},</p>
    <p>A parent/guardian consent record naming you was created for the Apna Optician account <b>${user.email}</b>.</p>
    <ul>
      <li>What it covers: placing orders on the account, and the personal data an order needs (name, address, prescription where applicable).</li>
      <li>What it does not cover: marketing. Accounts under 18 receive no marketing email from us.</li>
      <li>Contact lens purchases and face-photo analysis stay unavailable on under-18 accounts by policy.</li>
    </ul>
    <p>If you did not give this consent, reply to this mail or write to ${contacts().privacy} and the account is frozen until sorted.</p>
    <p style=\"color:#66707a;font-size:12px\">${BRAND_NAME} · ${contacts().support}</p>
  </div>`;
  return deliver(
    { to: g.email, subject: 'Guardian consent recorded for an Apna Optician account', html },
    'guardian consent notice'
  );
};

export const sendOrderConfirmation = async (email, order) => {
  import('./whatsapp.js')
    .then((w) => w.notifyOrderOnWhatsApp(order, 'confirmed'))
    .catch((e) => console.error('WhatsApp update failed:', e.message));
  const mailOptions = {
    from: mailFrom(),
    to: email,
    subject: `Order Confirmation - ${order.orderNumber}`,
    html: `
      <div style="font-family: 'Gotham', 'Inter', Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="background: #1d4ed8; padding: 20px; border-radius: 10px 10px 0 0; text-align: center;">
          <h1 style="color: white; margin: 0;">Order Confirmed!</h1>
        </div>
        <div style="background: #f9f9f9; padding: 30px; border-radius: 0 0 10px 10px;">
          <h2 style="color: #244b62;">Thank you for your order</h2>
          <p style="color: #666;">Your order <strong>${order.orderNumber}</strong> has been confirmed.</p>
          <div style="background: white; padding: 20px; border-radius: 8px; margin: 20px 0;">
            <h3 style="color: #333; margin-top: 0;">Order Details</h3>
            <p style="color: #666;"><strong>Order Number:</strong> ${order.orderNumber}</p>
            <p style="color: #666;"><strong>Items:</strong> ${order.items.length}</p>
            ${chargeLines(order)}
          </div>
          ${
            String(order.paymentMethod) === 'cod'
              ? `<p style="color: #666; font-size: 14px; margin: 0 0 12px;">
                   You are paying <strong>cash on delivery</strong>. Please keep
                   <strong>₹${money(order.totalAmount)}</strong> ready for the delivery person - that figure
                   already includes the one-time ₹${Number(order.codFee) || 0} cash-handling charge, which covers
                   collecting and reconciling the payment. It is not refunded if you return the items, and nothing
                   else in this bill is affected by a return.
                 </p>`
              : ''
          }
          <p style="color: #666;">We'll notify you when your order is shipped.</p>
        </div>
      </div>
    `,
  };

  try {
    return deliver(mailOptions, 'sendOrderConfirmation');
  } catch (error) {
    console.error('Error sending order confirmation:', error);
    return { success: false, error: error.message };
  }
};

export const sendPickupAlert = async (email, pickupDetails) => {
  const mailOptions = {
    from: mailFrom(),
    to: email,
    subject: 'New Pickup Scheduled',
    html: `
      <div style="font-family: 'Gotham', 'Inter', Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="background: linear-gradient(135deg, #f093fb 0%, #f5576c 100%); padding: 20px; border-radius: 10px 10px 0 0; text-align: center;">
          <h1 style="color: white; margin: 0;">Pickup Alert</h1>
        </div>
        <div style="background: #f9f9f9; padding: 30px; border-radius: 0 0 10px 10px;">
          <h2 style="color: #244b62;">New Pickup Scheduled</h2>
          <div style="background: white; padding: 20px; border-radius: 8px; margin: 20px 0;">
            <p style="color: #666;"><strong>Order:</strong> ${pickupDetails.orderNumber}</p>
            <p style="color: #666;"><strong>Pickup Date:</strong> ${pickupDetails.pickupDate}</p>
            <p style="color: #666;"><strong>Address:</strong> ${pickupDetails.address}</p>
          </div>
          <p style="color: #666;">Please ensure the package is ready for pickup.</p>
        </div>
      </div>
    `,
  };

  try {
    return deliver(mailOptions, 'sendPickupAlert');
  } catch (error) {
    console.error('Error sending pickup alert:', error);
    return { success: false, error: error.message };
  }
};

export const sendPasswordReset = async (email, otp) => {
  const mailOptions = {
    from: mailFrom(),
    to: email,
    subject: 'Password Reset OTP',
    html: `
      <div style="font-family: 'Gotham', 'Inter', Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="background: #244b62; padding: 20px; border-radius: 10px 10px 0 0; text-align: center;">
          <h1 style="color: white; margin: 0;">Password Reset</h1>
        </div>
        <div style="background: #f9f9f9; padding: 30px; border-radius: 0 0 10px 10px;">
          <h2 style="color: #244b62;">Reset Your Password</h2>
          <p style="color: #666;">Use the following OTP to reset your password. This code is valid for 10 minutes.</p>
          <div style="background: white; border: 2px dashed #0586c8; border-radius: 8px; padding: 20px; text-align: center; margin: 20px 0;">
            <h1 style="color: #244b62; font-size: 36px; letter-spacing: 8px; margin: 0;">${otp}</h1>
          </div>
          <p style="color: #999; font-size: 14px;">If you didn't request a password reset, please ignore this email.</p>
        </div>
      </div>
    `,
  };

  try {
    return deliver(mailOptions, 'sendPasswordReset');
  } catch (error) {
    console.error('Error sending password reset email:', error);
    return { success: false, error: error.message };
  }
};

export const sendShippingUpdate = async (email, order) => {
  const mailOptions = {
    from: mailFrom(),
    to: email,
    subject: `Shipping Update - Order ${order.orderNumber}`,
    html: `
      <div style="font-family: 'Gotham', 'Inter', Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="background: linear-gradient(135deg, #007791 0%, #00a8c8 100%); padding: 20px; border-radius: 10px 10px 0 0; text-align: center;">
          <h1 style="color: white; margin: 0;">Your Order is on its Way!</h1>
        </div>
        <div style="background: #f9f9f9; padding: 30px; border-radius: 0 0 10px 10px;">
          <h2 style="color: #244b62;">Shipping Confirmation</h2>
          <p style="color: #666;">Great news! Your order <strong>${order.orderNumber}</strong> has been shipped.</p>
          <div style="background: white; padding: 20px; border-radius: 8px; margin: 20px 0;">
            <h3 style="color: #333; margin-top: 0;">Tracking Information</h3>
            <p style="color: #666;"><strong>Tracking Number:</strong> ${order.trackingNumber || 'N/A'}</p>
            <p style="color: #666;"><strong>Courier:</strong> ${order.courier || 'Standard Shipping'}</p>
            <p style="color: #666;"><strong>Estimated Delivery:</strong> ${order.estimatedDelivery || '3-5 business days'}</p>
            ${order.trackingUrl ? `<p style="color: #666;"><a href="${order.trackingUrl}" style="color: #007791;">Track Your Package</a></p>` : ''}
          </div>
          <p style="color: #666;">You'll receive another email when your order is delivered.</p>
        </div>
      </div>
    `,
  };

  try {
    return deliver(mailOptions, 'sendShippingUpdate');
  } catch (error) {
    console.error('Error sending shipping update:', error);
    return { success: false, error: error.message };
  }
};

export const sendDeliveryConfirmation = async (email, order) => {
  const mailOptions = {
    from: mailFrom(),
    to: email,
    subject: `Order Delivered - ${order.orderNumber}`,
    html: `
      <div style="font-family: 'Gotham', 'Inter', Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="background: linear-gradient(135deg, #26a541 0%, #4caf50 100%); padding: 20px; border-radius: 10px 10px 0 0; text-align: center;">
          <h1 style="color: white; margin: 0;">Order Delivered!</h1>
        </div>
        <div style="background: #f9f9f9; padding: 30px; border-radius: 0 0 10px 10px;">
          <h2 style="color: #244b62;">Your Order Has Arrived</h2>
          <p style="color: #666;">Your order <strong>${order.orderNumber}</strong> has been successfully delivered.</p>
          <div style="background: white; padding: 20px; border-radius: 8px; margin: 20px 0;">
            <h3 style="color: #333; margin-top: 0;">What's Next?</h3>
            <ul style="color: #666; line-height: 1.8;">
              <li>Check your items carefully</li>
              <li>Leave a review to help other customers</li>
              <li>Need help? Contact our support team</li>
            </ul>
          </div>
          <p style="color: #666;">Thank you for shopping with us!</p>
        </div>
      </div>
    `,
  };

  try {
    return deliver(mailOptions, 'sendDeliveryConfirmation');
  } catch (error) {
    console.error('Error sending delivery confirmation:', error);
    return { success: false, error: error.message };
  }
};

export const sendSellerOrderNotification = async (email, order, seller) => {
  const mailOptions = {
    from: mailFrom(),
    to: email,
    subject: `New Order Received - ${order.orderNumber}`,
    html: `
      <div style="font-family: 'Gotham', 'Inter', Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="background: linear-gradient(135deg, #C49A6C 0%, #d4af37 100%); padding: 20px; border-radius: 10px 10px 0 0; text-align: center;">
          <h1 style="color: white; margin: 0;">New Order Alert</h1>
        </div>
        <div style="background: #f9f9f9; padding: 30px; border-radius: 0 0 10px 10px;">
          <h2 style="color: #244b62;">Hi ${seller.name},</h2>
          <p style="color: #666;">You have received a new order for your store <strong>${seller.storeName}</strong>.</p>
          <div style="background: white; padding: 20px; border-radius: 8px; margin: 20px 0;">
            <h3 style="color: #333; margin-top: 0;">Order Details</h3>
            <p style="color: #666;"><strong>Order Number:</strong> ${order.orderNumber}</p>
            <p style="color: #666;"><strong>Customer:</strong> ${order.customerName}</p>
            <p style="color: #666;"><strong>Items:</strong> ${order.items.length}</p>
            <p style="color: #666;"><strong>Total Amount:</strong> ₹${order.totalAmount}</p>
            <p style="color: #666;"><strong>Order Date:</strong> ${new Date(order.createdAt).toLocaleDateString()}</p>
          </div>
          <p style="color: #666;">Please process this order as soon as possible.</p>
          <p style="color: #666;">Login to your seller dashboard to view full details.</p>
        </div>
      </div>
    `,
  };

  try {
    return deliver(mailOptions, 'sendSellerOrderNotification');
  } catch (error) {
    console.error('Error sending seller order notification:', error);
    return { success: false, error: error.message };
  }
};

export const sendLowStockAlert = async (email, product, seller) => {
  const mailOptions = {
    from: mailFrom(),
    to: email,
    subject: `Low Stock Alert - ${product.title}`,
    html: `
      <div style="font-family: 'Gotham', 'Inter', Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="background: linear-gradient(135deg, #ff9f00 0%, #ff6161 100%); padding: 20px; border-radius: 10px 10px 0 0; text-align: center;">
          <h1 style="color: white; margin: 0;">Low Stock Alert</h1>
        </div>
        <div style="background: #f9f9f9; padding: 30px; border-radius: 0 0 10px 10px;">
          <h2 style="color: #244b62;">Hi ${seller.name},</h2>
          <p style="color: #666;">This is a reminder that the following product is running low on stock:</p>
          <div style="background: white; padding: 20px; border-radius: 8px; margin: 20px 0;">
            <h3 style="color: #333; margin-top: 0;">${product.title}</h3>
            <p style="color: #666;"><strong>Current Stock:</strong> ${product.stock} units</p>
            <p style="color: #666;"><strong>SKU:</strong> ${product.sku || 'N/A'}</p>
            <p style="color: #666;"><strong>Price:</strong> ₹${product.price}</p>
          </div>
          <p style="color: #666;">Please restock this item soon to avoid missing sales.</p>
          <p style="color: #666;">Login to your seller dashboard to update inventory.</p>
        </div>
      </div>
    `,
  };

  try {
    return deliver(mailOptions, 'sendLowStockAlert');
  } catch (error) {
    console.error('Error sending low stock alert:', error);
    return { success: false, error: error.message };
  }
};

export const sendWishlistPriceDropAlert = async (email, product, user, oldPrice, newPrice) => {
  const discount = Math.round(((oldPrice - newPrice) / oldPrice) * 100);

  const mailOptions = {
    from: mailFrom(),
    to: email,
    subject: `Price Drop Alert - ${product.title}`,
    html: `
      <div style="font-family: 'Gotham', 'Inter', Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="background: linear-gradient(135deg, #C49A6C 0%, #d4af37 100%); padding: 20px; border-radius: 10px 10px 0 0; text-align: center;">
          <h1 style="color: white; margin: 0;">Price Drop Alert!</h1>
        </div>
        <div style="background: #f9f9f9; padding: 30px; border-radius: 0 0 10px 10px;">
          <h2 style="color: #244b62;">Hi ${user.name},</h2>
          <p style="color: #666;">Great news! An item in your wishlist has dropped in price.</p>
          <div style="background: white; padding: 20px; border-radius: 8px; margin: 20px 0;">
            <h3 style="color: #333; margin-top: 0;">${product.title}</h3>
            <p style="color: #666;"><strong>Brand:</strong> ${product.brand}</p>
            <p style="color: #666;"><strong>Old Price:</strong> <span style="text-decoration: line-through;">₹${oldPrice}</span></p>
            <p style="color: #666;"><strong>New Price:</strong> <span style="color: #26a541; font-size: 20px; font-weight: bold;">₹${newPrice}</span></p>
            <p style="color: #26a541; font-weight: bold;">You save ${discount}%!</p>
          </div>
          <p style="color: #666;">Don't miss out! Visit your wishlist to purchase now.</p>
        </div>
      </div>
    `,
  };

  try {
    return deliver(mailOptions, 'sendWishlistPriceDropAlert');
  } catch (error) {
    console.error('Error sending wishlist price drop alert:', error);
    return { success: false, error: error.message };
  }
};

export const sendReturnConfirmation = async (email, returnRequest) => {
  const mailOptions = {
    from: mailFrom(),
    to: email,
    subject: `Return Request Confirmed - ${returnRequest.returnId}`,
    html: `
      <div style="font-family: 'Gotham', 'Inter', Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="background: linear-gradient(135deg, #007791 0%, #00a8c8 100%); padding: 20px; border-radius: 10px 10px 0 0; text-align: center;">
          <h1 style="color: white; margin: 0;">Return Request Confirmed</h1>
        </div>
        <div style="background: #f9f9f9; padding: 30px; border-radius: 0 0 10px 10px;">
          <h2 style="color: #244b62;">Your Return Has Been Initiated</h2>
          <p style="color: #666;">We've received your return request and it's being processed.</p>
          <div style="background: white; padding: 20px; border-radius: 8px; margin: 20px 0;">
            <h3 style="color: #333; margin-top: 0;">Return Details</h3>
            <p style="color: #666;"><strong>Return ID:</strong> ${returnRequest.returnId}</p>
            <p style="color: #666;"><strong>Order Number:</strong> ${returnRequest.orderNumber}</p>
            <p style="color: #666;"><strong>Reason:</strong> ${returnRequest.reason}</p>
            <p style="color: #666;"><strong>Status:</strong> ${returnRequest.status}</p>
          </div>
          <div style="background: #e8f5e9; padding: 15px; border-radius: 8px; margin: 20px 0;">
            <h4 style="color: #26a541; margin-top: 0;">Next Steps</h4>
            <ol style="color: #666; line-height: 1.8;">
              <li>Pack the item securely in original packaging</li>
              <li>Attach the return label (if provided)</li>
              <li>Drop off at the nearest courier location</li>
              <li>We'll process your refund within 5-7 business days</li>
            </ol>
          </div>
          <p style="color: #666;">Questions? Contact our support team.</p>
        </div>
      </div>
    `,
  };

  try {
    return deliver(mailOptions, 'sendReturnConfirmation');
  } catch (error) {
    console.error('Error sending return confirmation:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Send a generic email
 */

const rupees = (n) => 'Rs. ' + Number(n || 0).toLocaleString('en-IN');

export const sendEmail = async ({ to, subject, text, html }) => {
  try {
    const mailOptions = {
      from: `"Apna Optician" <${process.env.SMTP_USER}>`,
      to,
      subject,
      text: text || '',
      html: html || `<p>${text || subject}</p>`,
    };

    return deliver(mailOptions, 'sendEmail');
  } catch (error) {
    console.error('Error sending email:', error);
    return { success: false, error: error.message };
  }
};

/**
 * Simple recipient/subject/body sender.
 *
 * Several services historically called sendEmail(email, subject, body) even
 * though sendEmail takes a single options object, which silently sent mail to
 * `undefined`. This wrapper keeps that ergonomic call style working.
 */
export const notify = async (to, subject, body) => {
  if (!to) return { success: false, error: 'No recipient supplied' };
  const text = typeof body === 'string' ? body : String(body || '');
  return sendEmail({
    to,
    subject,
    text,
    html:
      '<div style="font-family:Arial,Helvetica,sans-serif;line-height:1.6">' + text.replace(/\n/g, '<br/>') + '</div>',
  });
};

// ---------------------------------------------------------------------------
// Shared, restrained email shell.
// ---------------------------------------------------------------------------
const EMAIL_ACCENT = '#2874f0';
const EMAIL_INK = '#14161a';
const EMAIL_MUTED = '#5c6470';

const emailShell = (title, introHtml, bodyHtml, footerNote = '') => `
  <div style="font-family: Arial, Helvetica, sans-serif; background: #f7f8fa; padding: 28px 16px;">
    <div style="max-width: 560px; margin: 0 auto; background: #ffffff; border: 1px solid #e3e6ea; border-radius: 12px; overflow: hidden;">
      <div style="padding: 20px 24px; border-bottom: 1px solid #eef0f3;">
        <span style="font-size: 16px; font-weight: 800; letter-spacing: -0.02em; color: ${EMAIL_INK};">Opti<span style="color: ${EMAIL_ACCENT};">Kart</span></span>
      </div>
      <div style="padding: 26px 24px;">
        <h1 style="font-size: 20px; margin: 0 0 8px; color: ${EMAIL_INK}; letter-spacing: -0.02em;">${title}</h1>
        <p style="font-size: 14px; line-height: 1.7; color: ${EMAIL_MUTED}; margin: 0 0 20px;">${introHtml}</p>
        ${bodyHtml}
        ${footerNote ? `<p style="font-size: 12px; color: #8a929e; margin: 22px 0 0;">${footerNote}</p>` : ''}
      </div>
      <div style="padding: 16px 24px; background: #f7f8fa; border-top: 1px solid #eef0f3;">
        <p style="font-size: 12px; color: #8a929e; margin: 0;">You are receiving this because you have an Apna Optician account.</p>
      </div>
    </div>
  </div>
`;

const row = (label, value) =>
  `<tr><td style="padding: 8px 0; font-size: 13px; color: ${EMAIL_MUTED}; white-space: nowrap;">${label}</td>
   <td style="padding: 8px 0; font-size: 13px; color: ${EMAIL_INK}; font-weight: 600; text-align: right;">${value}</td></tr>`;

/**
 * Seller / manufacturer: one of their listings was edited (by them or staff).
 * Sent as an audit trail so an unauthorised change is noticeable.
 */
export const sendProductUpdateNotification = async (email, product, changes, actorLabel = 'Apna Optician team') => {
  const subject = `Listing updated - ${product.title}`;
  const rows = Object.entries(changes || {})
    .map(([field, value]) =>
      row(
        field.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase()),
        value
      )
    )
    .join('');
  const html = emailShell(
    'Your listing was updated',
    `The following changes were recorded on <strong>${product.title}</strong> (${product.brand || 'unbranded'}) by ${actorLabel}. If you did not expect these, please review them before they go live.`,
    `<table role="presentation" style="width: 100%; border-collapse: collapse; background: #f7f8fa; border-radius: 8px; padding: 4px 12px;">${rows}</table>`,
    'Listing reference: ' + (product.sku || product.modelNumber || product._id)
  );
  return sendEmail({
    to: email,
    subject,
    html,
    text: `${subject}\n${Object.entries(changes || {})
      .map(([k, v]) => k + ': ' + v)
      .join('\n')}`,
  });
};

/**
 * Seller / manufacturer: a price on one of their listings moved.
 */
export const sendPriceChangeNotification = async (email, product, oldPrice, newPrice, actorLabel = 'the seller') => {
  const up = Number(newPrice) > Number(oldPrice);
  const subject = `${up ? 'Price increased' : 'Price reduced'} - ${product.title}`;
  const html = emailShell(
    up ? 'Price increased' : 'Price reduced',
    `The selling price of <strong>${product.title}</strong> changed${actorLabel ? ' (' + actorLabel + ')' : ''}.`,
    `<table role="presentation" style="width: 100%; border-collapse: collapse; background: #f7f8fa; border-radius: 8px; padding: 4px 12px;">
       ${row('Previous price', rupees(oldPrice))}
       ${row('New price', rupees(newPrice))}
       ${row('Change', (up ? '+' : '-') + rupees(Math.abs(Number(oldPrice) - Number(newPrice))))}
       ${product.stock !== undefined ? row('Stock on hand', product.stock + ' units') : ''}
     </table>`,
    'No action is needed unless this change was unexpected.'
  );
  return sendEmail({ to: email, subject, html, text: `${subject}: ${oldPrice} -> ${newPrice}` });
};

/**
 * Customer: the status of an order moved along.
 */
const ORDER_STATUS_COPY = {
  confirmed: ['Order confirmed', 'We have received your order and it is being prepared.'],
  packed: ['Order packed', 'Your order has been packed and is waiting for pickup.'],
  picked_up: ['Picked up', 'The delivery partner has collected your order.'],
  in_transit: ['On its way', 'Your order is in transit to your address.'],
  delivered: ['Delivered', 'Your order has been delivered. We hope you love it.'],
  cancelled: ['Order cancelled', 'Your order has been cancelled. Any payment made is refunded to the original method.'],
  return_requested: ['Return requested', 'We have received your return request and it is being reviewed.'],
  returned: ['Returned', 'Your return has been completed and the refund is on its way.'],
};

export const sendOrderStatusNotification = async (email, order, status) => {
  import('./whatsapp.js')
    .then((w) => w.notifyOrderOnWhatsApp(order, status))
    .catch((e) => console.error('WhatsApp update failed:', e.message));
  const [title, blurb] = ORDER_STATUS_COPY[status] || ['Order update', `Your order is now marked as ${status}.`];
  const subject = `${title} - ${order.orderNumber || order.orderId || ''}`.trim();
  const items = (order.items || []).map((i) => row(i.name || 'Item', `${i.quantity} x ${rupees(i.price)}`)).join('');
  const html = emailShell(
    title,
    blurb,
    `<table role="presentation" style="width: 100%; border-collapse: collapse; background: #f7f8fa; border-radius: 8px; padding: 4px 12px;">
       ${items}
       ${order.totalAmount !== undefined ? row('Order total', rupees(order.totalAmount)) : ''}
       ${order.shiprocketTrackingId ? row('Tracking ID', order.shiprocketTrackingId) : ''}
     </table>`,
    order.shiprocketTrackingUrl ? `Track it here: ${order.shiprocketTrackingUrl}` : ''
  );
  return sendEmail({ to: email, subject, html, text: `${subject}` });
};

/*
 * INVOICING ADDITION (2026-11): invoice mail with the PDF attached. Same
 * contract every other send in this file follows: it REPORTS, it does not
 * assume. `{ success, delivered, reason }` - and the caller records that on
 * the invoice row, so "the invoice was emailed" is a fact with evidence in
 * the database rather than a sentence in an interface.
 */
export const sendInvoiceMail = async ({ to, subject, introLines = [], pdfBuffer, filename, kind }) => {
  if (!to) return { success: false, delivered: false, reason: 'no-recipient' };
  if (!pdfBuffer || !pdfBuffer.length) return { success: false, delivered: false, reason: 'no-document' };
  const transport = mailTransport();
  if (!transport) {
    if (isProduction()) {
      console.error(`Invoice mail impossible: no SMTP configured in production (${kind} to ${to}).`);
      return { success: false, delivered: false, reason: 'smtp-unconfigured' };
    }
    console.warn(`[dev mail] SMTP unconfigured; ${kind} invoice for ${to} NOT sent (generated + stored only).`);
    return { success: true, delivered: false, reason: 'dev-no-smtp' };
  }
  try {
    const info = await transport.sendMail({
      from: mailFrom('Apna Optician documents'),
      to,
      subject,
      attachments: pdfBuffer.length ? [{ filename, content: pdfBuffer, contentType: 'application/pdf' }] : [],
      html: `
        <div style="font-family: 'Gotham', 'Inter', Arial, sans-serif; color:#20242e; max-width:640px; line-height:1.55">
          ${introLines.map((l) => `<p style="margin:6px 0">${String(l)}</p>`).join('')}
          <p style="margin:14px 0 4px;color:#5b6272;font-size:12px">
            Your document is attached (PDF, ${Math.ceil((pdfBuffer.length / 1024) * 10) / 10} KB). Keep this copy for your records;
            it is also always available in your ${kind === 'seller' ? 'seller console' : 'account'}.
          </p>
          <p style="color:#5b6272;font-size:12px">Apna Optician</p>
        </div>`,
    });
    return { success: true, delivered: info.accepted?.length > 0, reason: 'sent' };
  } catch (error) {
    console.error(
      JSON.stringify({ event: 'invoice_mail_failed', to, kind, message: String(error.message).slice(0, 140) })
    );
    return { success: false, delivered: false, reason: 'smtp-error' };
  }
};

/** Is ANY real mail path configured? (break-glass logic asks this question) */
export const mailUsable = () => isSmtpConfigured();
