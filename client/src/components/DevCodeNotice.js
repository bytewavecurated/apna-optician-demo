import React from 'react';

/**
 * The verification code, on the page, when the server could not email it.
 *
 * The API returns `devCode` whenever it knows the message did not leave the
 * building - no mail transport at all, or a transport that refused the send -
 * and the demo clone gets it too, because a free host blocks outbound SMTP and
 * has no HTTP mail provider. Without this the OTP screen asks for a code that
 * nobody can receive, which is the dead end this file exists to remove.
 *
 * It renders nothing when there is no code, so a real deployment that emails
 * properly sees no difference at all.
 */
export default function DevCodeNotice({ code, message, style }) {
  if (!code) return null;
  return (
    <div
      role="status"
      style={{
        background: 'var(--warning-light)',
        color: 'var(--warning)',
        border: '1px solid rgba(176, 110, 0, 0.25)',
        borderRadius: 'var(--radius-md)',
        padding: '10px 12px',
        fontSize: '12.5px',
        lineHeight: 1.5,
        marginBottom: '14px',
        ...style,
      }}
    >
      <div style={{ marginBottom: 6 }}>
        {message || 'Email delivery is not configured on this server, so the code is shown here instead.'}
      </div>
      <div>
        Code: <strong style={{ letterSpacing: 2, fontFamily: 'var(--font-mono)' }}>{code}</strong>
      </div>
    </div>
  );
}
