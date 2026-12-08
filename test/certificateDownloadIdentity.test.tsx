import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import CertificateReady from "@/components/certificates/CertificateReady";
import { certificateDownloadUrl, type CertificateSummary } from "@/components/certificates/certificateRequest";
import { startCertificateImage } from "@/components/certificates/certificateImage";

const summary: CertificateSummary = {
  name: "First Participant", rank: 12, verificationCode: "ABCD-EFGH",
  verifyUrl: "/verify/ABCD-EFGH", filename: "first.png", issuedOn: "9 December 2026",
};

describe("participant download identity", () => {
  it.each([
    [undefined, false, null], ["round2", false, "round2"], ["finalist", false, "round2"],
    ["finalist", true, "finalist-card"],
  ] as const)("pins %s / card=%s to the displayed verification identity", (tier, finalistCard, cert) => {
    for (const inline of [false, true]) {
      const url = new URL(certificateDownloadUrl({ ...summary, tier }, { inline, finalistCard }), "https://example.test");
      expect(url.pathname).toBe("/api/certificates/download");
      expect(url.searchParams.get("expected")).toBe(summary.verificationCode);
      expect(url.searchParams.get("cert")).toBe(cert);
      expect(url.searchParams.get("disposition")).toBe(inline ? "inline" : null);
    }
  });

  it("binds both native fallback actions without forcing redirect HTML to download", () => {
    const html = renderToStaticMarkup(<CertificateReady summary={{ ...summary, tier: "finalist", finalistCard: { filename: "card.png" } }} image={null} onAnnounce={() => {}} />);
    expect(html).toContain('href="/api/certificates/download?cert=round2&amp;expected=ABCD-EFGH"');
    expect(html).toContain('href="/api/certificates/download?cert=finalist-card&amp;expected=ABCD-EFGH"');
    expect(html).not.toContain('download="');
  });

  it("never produces a blob when the current session no longer matches the displayed identity", async () => {
    const createUrl = vi.fn();
    const fetchImpl = vi.fn(async () => Response.json({ error: "session_changed" }, { status: 409 }));
    const url = certificateDownloadUrl(summary, { inline: true });
    const job = startCertificateImage({ url, fetchImpl, createUrl });
    await new Promise<void>((resolve) => { job.subscribe(() => { if (job.getState().status !== "loading") resolve(); }); });
    expect(fetchImpl).toHaveBeenCalledWith(url, expect.objectContaining({ cache: "no-store" }));
    expect(job.getState()).toEqual({ status: "failed" });
    expect(createUrl).not.toHaveBeenCalled();
    job.dispose();
  });
});
