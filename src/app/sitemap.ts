import type { MetadataRoute } from "next";
import { SITE_ORIGIN } from "@/content/site";
import { PRIVACY_VERSION, TERMS_VERSION } from "@/content/legal";

/** Indexable pages only. Registration, entry status and admin are noindex. */
export default function sitemap(): MetadataRoute.Sitemap {
  const updated = new Date("2026-09-24T06:00:00+05:30");
  return [
    { url: `${SITE_ORIGIN}/`, lastModified: updated, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE_ORIGIN}/results`, lastModified: new Date("2026-11-08T00:00:00+05:30"), changeFrequency: "monthly", priority: 0.9 },
    { url: `${SITE_ORIGIN}/results/round-2`, lastModified: new Date("2026-12-06T00:00:00+05:30"), changeFrequency: "monthly", priority: 0.9 },
    { url: `${SITE_ORIGIN}/results/round-2/performance`, lastModified: new Date("2026-12-06T00:00:00+05:30"), changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_ORIGIN}/eligibility`, lastModified: new Date("2026-10-11T00:00:00+05:30"), changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_ORIGIN}/syllabus`, lastModified: new Date("2026-11-10T16:08:12+05:30"), changeFrequency: "monthly", priority: 0.9 },
    { url: `${SITE_ORIGIN}/syllabus/round-1`, lastModified: new Date("2026-11-10T16:08:12+05:30"), changeFrequency: "monthly", priority: 0.8 },
    { url: `${SITE_ORIGIN}/privacy`, lastModified: updated, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE_ORIGIN}/privacy/${PRIVACY_VERSION}`, lastModified: updated, changeFrequency: "yearly", priority: 0.2 },
    { url: `${SITE_ORIGIN}/terms`, lastModified: updated, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE_ORIGIN}/terms/${TERMS_VERSION}`, lastModified: updated, changeFrequency: "yearly", priority: 0.2 },
  ];
}
