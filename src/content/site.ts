// src/content/site.ts
export type ProofStat = { value: string; label: string };

/** Canonical origin. Used by robots.txt, the sitemap and structured data. */
export const SITE_ORIGIN = "https://ascent.amshq.in";

/** Single source of truth for brand and SEO copy. */
export const site = {
  name: "Ascent",
  tagline:
    "A C++ optimization competition ranked by the measured speedup of correct code.",
  seo: {
    title: "Ascent | C++ Performance Competition",
    description:
      "Ascent is a C++ optimization competition. Finals take place on 20 December 2026 at IIT Bombay, Mumbai. Find results, certificates and finalist travel details.",
  },

  /**
   * Social proof: organization track record attributed to the team
   * behind AMS Derive (NOT claimed as Ascent's own history). These figures are
   * Derive's real, published numbers. No partner logos until a partner is
   * confirmed for Ascent specifically.
   */
  proof: {
    lead: "From the team behind AMS Derive",
    stats: [
      { value: "2,500+", label: "registrants" },
      { value: "20+", label: "institutions" },
      { value: "On-site", label: "finals at an IIT hub" },
    ] satisfies ProofStat[],
  },

  /**
   * Registration window. Set `closeISO` to the REAL close date/time (ISO 8601
   * with timezone offset, e.g. "2026-07-20T18:30:00+05:30") to switch on the
   * countdown. While null, the countdown renders nothing.
   */
  community: {
    whatsappUrl: "https://chat.whatsapp.com/IJGBXxIxFQN5AqtiEx3Jno",
  },

  registration: {
    // Organizer-confirmed milestone; static copy adds no Firestore reads.
    countLabel: "Over 1,000 registrations. Add yours." as string | null,
    // Organizer-confirmed final count, shown once registration is closed.
    closedCount: "1,500+",
    closeISO: null as string | null,
  },
};
