/*
 * No pasting into passwords or one-time codes.
 *
 * A pasted credential is usually a credential copied from somewhere else - a
 * shared note, a chat message, a screenshot someone was sent. Blocking paste on
 * these two field types costs nothing legitimate and removes the easiest way for
 * a code or a password to end up in the wrong place.
 *
 * Installed once at the document, so it covers every form on every page rather
 * than each input having to remember to opt in.
 */
const isProtected = (el) => {
  if (!(el instanceof HTMLInputElement)) return false;
  if (el.type === 'password') return true;
  if (el.inputMode === 'numeric') return true; // the OTP fields
  if (el.autocomplete === 'one-time-code') return true;
  return /otp|password/i.test(el.id || el.name || '');
};

export const installInputGuards = () => {
  if (typeof document === 'undefined') return;

  const block = (event) => {
    if (isProtected(event.target)) event.preventDefault();
  };

  /* Paste, drop and the copy side too - a code you can select and copy is a code
     that ends up in a chat message. */
  document.addEventListener('paste', block, true);
  document.addEventListener('drop', block, true);
  document.addEventListener('copy', block, true);
  document.addEventListener('cut', block, true);
};
