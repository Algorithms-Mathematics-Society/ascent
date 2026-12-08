export const CERTIFICATE_REQUEST_TIMEOUT_MS = 20_000;

import {
  ROUND2_OUTCOMES,
  type CertificateSummary,
  type Round2Summary,
} from "@/lib/certificates/shared";

export type { CertificateSummary, Round2Summary };

export type CertificateResponse = {
  ok?: boolean;
  error?: string;
  message?: string;
  certificate?: CertificateSummary | null;
  round2?: Round2Summary | null;
  round2Certificate?: CertificateSummary | null;
  organizer?: { name: string };
};

export type PortalResults = {
  certificate: CertificateSummary | null;
  round2: Round2Summary | null;
  round2Certificate?: CertificateSummary | null;
  organizer?: { name: string };
};

const TIMEOUT_MESSAGE = "This is taking longer than expected. Check your connection and try again.";
const OFFLINE_MESSAGE = "We couldn’t connect. Check your connection and try again.";

/** Only a finalist with valid optional card metadata receives a card action. */
export function finalistCardFilename(summary: { tier?: unknown; finalistCard?: unknown }): string | null {
  const card = summary.finalistCard;
  if (summary.tier !== "finalist" || !card || typeof card !== "object") return null;
  const filename = (card as Record<string, unknown>).filename;
  return typeof filename === "string" && filename.trim().length > 0 ? filename : null;
}

/** Pin a displayed participant identity even if another tab changes the session cookie. */
export function certificateDownloadUrl(summary: CertificateSummary, options: { inline?: boolean; finalistCard?: boolean } = {}) {
  const query = new URLSearchParams();
  if (options.inline) query.set("disposition", "inline");
  if (options.finalistCard) query.set("cert", "finalist-card");
  else if (summary.tier) query.set("cert", "round2");
  query.set("expected", summary.verificationCode);
  return `/api/certificates/download?${query}`;
}

export function isCertificateSummary(value: unknown): value is CertificateSummary {
  if (!value || typeof value !== "object") return false;
  const summary = value as Record<string, unknown>;
  return typeof summary.name === "string" && typeof summary.rank === "number"
    && typeof summary.verificationCode === "string" && typeof summary.verifyUrl === "string"
    && typeof summary.filename === "string" && typeof summary.issuedOn === "string";
}

/** A broken optional card must never prevent access to the certificate. */
function certificateSummary(value: unknown): CertificateSummary | null {
  if (!isCertificateSummary(value)) return null;
  if (value.finalistCard === undefined || finalistCardFilename(value) !== null) return value;
  const clean = { ...value };
  delete clean.finalistCard;
  return clean;
}

const ROUND2_STANDINGS = ["finalist", "reserve", "participant"];

function isCount(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function isRound2Summary(value: unknown): value is Round2Summary {
  if (!value || typeof value !== "object") return false;
  const summary = value as Record<string, unknown>;
  const checks =
    (summary.checksPassed === null && summary.checksTotal === null) ||
    (isCount(summary.checksPassed) && isCount(summary.checksTotal));
  return isCount(summary.rank) && isCount(summary.total)
    && typeof summary.team === "string" && isCount(summary.part)
    && (ROUND2_OUTCOMES as readonly unknown[]).includes(summary.outcome)
    && checks && typeof summary.score === "number" && Number.isFinite(summary.score)
    && ROUND2_STANDINGS.includes(summary.standing as string)
    && (summary.name === undefined || typeof summary.name === "string");
}

/**
 * Accepts a /verify or /me body that carries a valid certificate, a valid
 * Round 2 result, or both. Anything malformed counts as absent; null when
 * neither is left.
 */
export function portalResults(data: CertificateResponse): PortalResults | null {
  const organizer = data.organizer && typeof data.organizer.name === "string" && data.organizer.name.trim() && data.organizer.name.length <= 200 ? { name: data.organizer.name.trim() } : null;
  const certificate = certificateSummary(data.certificate);
  const round2 = isRound2Summary(data.round2) ? data.round2 : null;
  const round2Candidate = certificateSummary(data.round2Certificate);
  const round2Certificate = round2Candidate && ["finalist", "round2"].includes(round2Candidate.tier ?? "") ? round2Candidate : null;
  return certificate || round2 || round2Certificate || organizer ? { certificate, round2, ...(round2Certificate ? { round2Certificate } : {}), ...(organizer ? { organizer } : {}) } : null;
}

/** Keeps the timer running while the body is read too, since either part can stall. */
export async function requestCertificate(url: string, options: RequestInit = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CERTIFICATE_REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, { cache: "no-store", ...options, signal: controller.signal });
    const data = await response.json().catch(() => ({})) as CertificateResponse;
    if (controller.signal.aborted) throw new Error(TIMEOUT_MESSAGE);
    return { response, data };
  } catch (caught) {
    if (controller.signal.aborted) throw new Error(TIMEOUT_MESSAGE);
    if (caught instanceof TypeError) throw new Error(OFFLINE_MESSAGE);
    throw caught;
  } finally {
    clearTimeout(timeout);
  }
}

export function postJson(url: string, body: unknown) {
  return requestCertificate(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function errorMessage(caught: unknown, fallback: string) {
  return caught instanceof Error && caught.message ? caught.message : fallback;
}
