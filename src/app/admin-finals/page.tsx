import type { Metadata } from "next";
import localFont from "next/font/local";
import { cookies } from "next/headers";
import FinalistCheckin from "@/components/admin/FinalistCheckin";
import { getFinalistCheckins } from "@/lib/finalistCheckinData";
import { getFinalsActor } from "@/lib/finalsAccess";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Finalist check-in · Ascent",
  robots: { index: false, follow: false },
};

const garamond = localFont({
  src: [
    { path: "../../../node_modules/@fontsource/eb-garamond/files/eb-garamond-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "../../../node_modules/@fontsource/eb-garamond/files/eb-garamond-latin-400-italic.woff2", weight: "400", style: "italic" },
    { path: "../../../node_modules/@fontsource/eb-garamond/files/eb-garamond-latin-500-normal.woff2", weight: "500", style: "normal" },
    { path: "../../../node_modules/@fontsource/eb-garamond/files/eb-garamond-latin-600-normal.woff2", weight: "600", style: "normal" },
  ],
  display: "swap",
  variable: "--font-eb-garamond",
});

/** Outside the /admin layout: this page has its own login (see src/lib/finalsGate.ts). */
export default async function AdminFinalsPage() {
  const jar = cookies();
  const actor = await getFinalsActor((name) => jar.get(name)?.value);
  const roster = actor
    ? {
        people: await getFinalistCheckins(),
        viewer: { email: actor.email, via: actor.via },
        loadedAt: new Date().toISOString(),
      }
    : null;

  return (
    <div className={garamond.variable}>
      <FinalistCheckin initial={roster} />
    </div>
  );
}
