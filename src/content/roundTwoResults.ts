/**
 * Ascent 2026 Round 2 result, as measured. Facts only: names, ranks, times,
 * spreads, dates and counts are published figures and change only with a
 * verified correction. Ported from the AMS website's Round 2 results page.
 */

export interface RoundTwoTeam {
  rank: number;
  /** Team name, which is also the constellation it is drawn from. */
  team: string;
  /** Median of 100 timed repetitions of the team's best accepted revision. */
  milliseconds: number;
  /** Interquartile range of the same 100 repetitions, in milliseconds. */
  spread: number;
  members: readonly string[];
  /** Through to the finale. The sixth team is listed but not selected. */
  qualified: boolean;
}

export const ROUND_TWO_RESULTS = {
  metaDescription:
    "Final standings from Ascent 2026 Round 2, the team implementation round held on 6 December 2026. Lynx finished first at 164.05 ms, and five teams go through to the codebase finale.",
  eyebrow: "Ascent 2026 · Round 2",
  title: "Team implementation results",
  lede: "Ascent Round 2 was a team implementation round held on 6 December 2026. Twenty five teams split one C++ project four ways, and a team was ranked only once all four parts passed the shared integration suite on the team's own code.",
  congratulations:
    "Congratulations to every team that put a complete project together under the clock, and to the five teams going through to the codebase finale.",
  standingsTitle: "Final standings",
  method:
    "Each team's best accepted revision was re-measured after the round over 100 timed repetitions on identical hardware, against the same input. The figure shown for each team is the median of those 100 repetitions, and the spread is their interquartile range.",
  qualifiedNote:
    "Five teams qualify directly. Everyone else who finished a part is considered for individual selection, which is announced separately.",
  badges: {
    finale: "Through to the finale",
    qualified: "Qualified",
    individual: "Considered for individual selection",
  },
  teams: [
    {
      rank: 1,
      team: "Lynx",
      milliseconds: 164.05,
      spread: 1.86,
      members: ["Prerak Jain", "Ghruank Kothare", "Saurabh Kumar", "Nidhi Pal"],
      qualified: true,
    },
    {
      rank: 2,
      team: "Virgo",
      milliseconds: 173.9,
      spread: 1.85,
      members: [
        "Vishnupriya",
        "Deepit Gupta",
        "Abhay Upadhyay",
        "Harsh Kumar Sah",
      ],
      qualified: true,
    },
    {
      rank: 3,
      team: "Draco",
      milliseconds: 179.64,
      spread: 0.93,
      members: [
        "Tanmay Gupta",
        "Praval Venkata Shiv Sai Jiddu",
        "Pratyush Kumar Sethy",
        "Rahul Kumar Sahoo",
      ],
      qualified: true,
    },
    {
      rank: 4,
      team: "Perseus",
      milliseconds: 184.55,
      spread: 2.75,
      members: [
        "Samyak Jain",
        "Karyampudi Meghana Sai",
        "Soham Mukherjee",
        "Karyampudi Komal",
      ],
      qualified: true,
    },
    {
      rank: 5,
      team: "Octans",
      milliseconds: 186.79,
      spread: 1.34,
      members: [
        "Akshit Chhabra",
        "Mayank Arya",
        "Heet Panchal",
        "Dhruv Punekar",
      ],
      qualified: true,
    },
    {
      rank: 6,
      team: "Cancer",
      milliseconds: 199.19,
      spread: 3.51,
      members: [
        "Kaustav Bose Chowdhury",
        "Ankan Dey",
        "Prayas Dey",
        "Deeptam Bhar",
      ],
      qualified: false,
    },
  ] as const satisfies readonly RoundTwoTeam[],
} as const;

/**
 * The plate shown beside each team, named for the constellation the team is.
 *
 * Five are hand-coloured cards from Urania's Mirror (Sidney Hall, 1824) and
 * Octans, a southern constellation that set never covered, is Hadley's own
 * engraving of the instrument it is named for. All six are public domain;
 * they are credited anyway, because the page is a record.
 */
export interface Plate {
  src: string;
  width: number;
  height: number;
  alt: string;
}

export const PLATES: Record<string, Plate> = {
  Lynx: {
    src: "/results/round-2/lynx.webp",
    width: 320,
    height: 223,
    alt: "The constellation Lynx drawn as a lynx on a nineteenth century star card",
  },
  Virgo: {
    src: "/results/round-2/virgo.webp",
    width: 320,
    height: 225,
    alt: "The constellation Virgo drawn as a robed maiden on a nineteenth century star card",
  },
  Draco: {
    src: "/results/round-2/draco.webp",
    width: 320,
    height: 455,
    alt: "The constellation Draco drawn as a coiled dragon on a nineteenth century star card",
  },
  Perseus: {
    src: "/results/round-2/perseus.webp",
    width: 320,
    height: 224,
    alt: "The constellation Perseus drawn as an armed figure on a nineteenth century star card",
  },
  Octans: {
    src: "/results/round-2/octans.webp",
    width: 320,
    height: 250,
    alt: "An eighteenth century engraving of the octant, the instrument the constellation Octans is named for",
  },
  Cancer: {
    src: "/results/round-2/cancer.webp",
    width: 320,
    height: 457,
    alt: "The constellation Cancer drawn as a crab on a nineteenth century star card",
  },
};

export const PLATE_CREDIT =
  "Constellation cards from Urania's Mirror, Sidney Hall, 1824. Octant engraving by John Hadley. All public domain.";

/** Social card shared by both Round 2 pages. */
export const ROUND_TWO_OG_IMAGE = {
  url: "/results/round-2/og-results.png",
  width: 1200,
  height: 630,
  alt: "AMS Ascent '26 Round 2: team implementation results",
} as const;
