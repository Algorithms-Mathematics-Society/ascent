/**
 * The code a ticket's QR carries, and the only thing the scanner sends back.
 *
 * Shape: `A26-<id>-<signature>`, for example `A26-07-K3M7QX2BRT`.
 *
 * Deliberately uppercase letters, digits and hyphens only. That is QR's
 * alphanumeric mode, which encodes in 5.5 bits a character instead of 8, so the
 * printed code stays a low-density grid that a phone reads quickly from paper
 * held at an angle in bad light. Lowercase or a URL would force byte mode and a
 * denser grid for no gain -- the scanner is our own page, so the code never
 * needs to be something a browser can open.
 *
 * The signature is not what authorises a check-in: the staff session does. It
 * is there so a ticket that was never issued -- a guessed number, a neighbour's
 * code with a digit changed -- is refused rather than silently marking whoever
 * owns that number.
 *
 * Safe on the client: this file holds the shape, never the secret.
 */

export const TICKET_PREFIX = "A26";

/** Signature length in base32 characters: 10 -> 50 bits. */
export const TICKET_SIGNATURE_LENGTH = 10;

/** Crockford-free RFC 4648 base32, which is what the signer emits. */
const SIGNATURE = `[A-Z2-7]{${TICKET_SIGNATURE_LENGTH}}`;

const CODE = new RegExp(`^${TICKET_PREFIX}-(\\d{2})-(${SIGNATURE})$`);

export type TicketCode = { id: string; signature: string };

/**
 * Pulls a code apart without checking the signature, which needs the secret.
 * Trims and uppercases first: a scan is machine-read, but the same field is
 * typed by hand when a QR is too damaged to read.
 */
export function parseTicketCode(value: unknown): TicketCode | null {
  if (typeof value !== "string" || value.length > 64) return null;
  const match = CODE.exec(value.trim().toUpperCase());
  return match && match[1] !== "00" ? { id: match[1], signature: match[2] } : null;
}

export function formatTicketCode(id: string, signature: string): string {
  return `${TICKET_PREFIX}-${id}-${signature}`;
}
