import localFont from "next/font/local";

/** The display serif the eligibility and syllabus pages use for headings. */
export const garamond = localFont({
  src: "../../../../node_modules/@fontsource/eb-garamond/files/eb-garamond-latin-600-normal.woff2",
  weight: "600",
  display: "swap",
  variable: "--font-eb-garamond",
  adjustFontFallback: "Times New Roman",
});
