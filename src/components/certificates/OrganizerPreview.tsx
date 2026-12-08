"use client";
import { forwardRef, useEffect, useState } from "react";
import { Button } from "@/components/ui";
import { CERTIFICATE_REQUEST_TIMEOUT_MS } from "./certificateRequest";

export type OrganizerAsset = {
  id: string; name: string; rank: number; tier: "finalist" | "round2";
  kind: "certificate" | "finalist_card"; filename: string; team: string;
};

export function parseOrganizerAssets(value: unknown): OrganizerAsset[] | null {
  if (!Array.isArray(value) || value.length > 500) return null;
  const ids = new Set<string>();
  for (const asset of value) {
    if (!asset || typeof asset !== "object") return null;
    const match = typeof asset.id === "string" ? /^ascent-2026-(r2|card)-(\d{3})-[a-f0-9]{12}$/.exec(asset.id) : null;
    if (!match || ids.has(asset.id) || !Number.isSafeInteger(asset.rank) || asset.rank < 1 || asset.rank !== Number(match[2])) return null;
    if (!["finalist", "round2"].includes(asset.tier) || !["certificate", "finalist_card"].includes(asset.kind)) return null;
    if ((asset.kind === "finalist_card") !== (match[1] === "card") || (asset.kind === "finalist_card" && asset.tier !== "finalist")) return null;
    if ([asset.name, asset.filename, asset.team].some(text => typeof text !== "string" || !text.trim() || text.length > 200)) return null;
    ids.add(asset.id);
  }
  return value as OrganizerAsset[];
}

const OrganizerPreview = forwardRef<HTMLHeadingElement, { name: string; onAccessRevoked: (status: 401 | 403) => void }>(
  function OrganizerPreview({ name, onAccessRevoked }, heading) {
    const [assets, setAssets] = useState<OrganizerAsset[]>([]);
    const [query, setQuery] = useState("");
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
      const controller = new AbortController();
      let active = true;
      const timer = setTimeout(() => controller.abort(), CERTIFICATE_REQUEST_TIMEOUT_MS);
      setLoading(true); setError(""); setAssets([]);
      void (async () => {
        try {
          const response = await fetch("/api/certificates/preview", { cache: "no-store", signal: controller.signal });
          if (!active) return;
          if (response.status === 401 || response.status === 403) { onAccessRevoked(response.status); return; }
          if (!response.ok) throw new Error("The preview list could not load. Please try again.");
          const body: unknown = await response.json();
          const parsed = parseOrganizerAssets(body && typeof body === "object" && "assets" in body ? body.assets : null);
          if (!parsed) throw new Error("The preview list could not load. Please try again.");
          if (active) setAssets(parsed);
        } catch {
          if (active) setError(controller.signal.aborted ? "This is taking longer than expected. Please try again." : "The preview list could not load. Please try again.");
        } finally {
          clearTimeout(timer);
          if (active) setLoading(false);
        }
      })();
      return () => { active = false; clearTimeout(timer); controller.abort(); };
    }, [attempt, onAccessRevoked]);
    const filtered = assets.filter(asset => asset.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
    return <section aria-labelledby="organizer-preview-heading">
      <p className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-ascent-gold-ink">Private organizer access</p>
      <h2 id="organizer-preview-heading" ref={heading} tabIndex={-1} className="mt-3 font-display text-4xl leading-tight text-ascent-ink outline-none">Organizer preview</h2>
      <p className="mt-3 text-sm leading-6 text-ascent-muted">Signed in as {name}. Review participant certificates and finalist cards below.</p>
      {loading ? <p role="status" className="mt-6 text-sm text-ascent-muted">Loading preview files…</p> : error ? <div className="mt-6">
        <p role="alert" className="text-sm text-ascent-muted">{error}</p>
        <Button variant="secondary" className="mt-3" onClick={() => setAttempt(value => value + 1)}>Retry preview list</Button>
      </div> : <>
        <label htmlFor="organizer-search" className="mt-6 block text-sm font-semibold text-ascent-ink">Search previews</label>
        <input id="organizer-search" type="search" value={query} onChange={event => setQuery(event.target.value)} className="mt-2 min-h-11 w-full rounded-control border border-ascent-border bg-ascent-surface px-3 text-ascent-ink" />
        <p role="status" className="mt-3 text-sm text-ascent-muted">{filtered.length} {filtered.length === 1 ? "file" : "files"}{query.trim() ? " matching your search" : " available"}.</p>
        {filtered.length ? <ul className="mt-4 divide-y divide-ascent-border">
          {filtered.map(asset => <li key={asset.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div><p className="font-semibold text-ascent-ink">{asset.name}</p><p className="text-sm text-ascent-muted">{asset.team} · {asset.kind === "finalist_card" ? "Finalist card" : asset.tier === "finalist" ? "Finalist certificate" : "Round 2 certificate"}</p></div>
            <Button href={`/api/certificates/download?preview=${encodeURIComponent(asset.id)}`} variant="secondary" aria-label={`Download ${asset.kind === "finalist_card" ? "finalist card" : "certificate"} for ${asset.name}`}>Download {asset.kind === "finalist_card" ? "card" : "certificate"} (PNG)</Button>
          </li>)}
        </ul> : <p className="mt-4 text-sm text-ascent-muted">{query.trim() ? "No participant names match your search." : "No preview files are available yet."}</p>}
      </>}
    </section>;
  },
);
export default OrganizerPreview;
