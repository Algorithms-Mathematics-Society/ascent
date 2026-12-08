// Shared by server routes and client components: no server-only imports here.

export const CERTIFICATE_COOKIE = "ascent_certificate_session";
export const CERTIFICATE_ISSUED_ON = "11 November 2026";
export const CERTIFICATE_CODE_ACCEPTED =
  "If this email has Round 2 results or a certificate from either round, a 6-digit code is on its way. Check spam too.";

export type CertificateSummary = {
  name: string;
  rank: number;
  verificationCode: string;
  verifyUrl: string;
  filename: string;
  issuedOn: string;
  tier?: "finalist" | "round2";
  team?: string;
  finalistCard?: { filename: string };
};

export const ROUND2_OUTCOMES = [
  "accepted",
  "partial",
  "no_submission",
  "tried",
] as const;
export type Round2Outcome = (typeof ROUND2_OUTCOMES)[number];
export type Round2Standing = "finalist" | "reserve" | "participant";

/** Ranks 1 to 30 are finalists, 31 to 40 the reserve list, everyone else a participant. */
export function round2Standing(rank: number): Round2Standing {
  if (rank <= 30) return "finalist";
  if (rank <= 40) return "reserve";
  return "participant";
}

/**
 * A Round 2 result as the portal shows it. Coaching feedback and staff notes
 * are never stored, so they can never appear here. `name` is present only
 * when there is no certificate (the certificate summary already carries it).
 */
export type Round2Summary = {
  rank: number;
  total: number;
  team: string;
  part: number;
  outcome: Round2Outcome;
  checksPassed: number | null;
  checksTotal: number | null;
  score: number;
  standing: Round2Standing;
  name?: string;
};

export type OrganizerSummary = { name: string };
export type CertificatePreviewAsset = {
  id: string; name: string; rank: number; tier: "finalist" | "round2";
  kind: "certificate" | "finalist_card"; filename: string; team: string;
};
