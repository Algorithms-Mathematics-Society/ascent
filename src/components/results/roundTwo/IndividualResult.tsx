"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, ArrowUpRight, Download, Linkedin, Loader2, Search, Trophy } from "lucide-react";
import { SITE_ORIGIN } from "@/content/site";
import { normalizeResultUsername } from "@/lib/results";
import { isRoundTwoIndividualResponse, type RoundTwoIndividualResponse } from "@/lib/roundTwoIndividual";
import ConstellationPlate from "./ConstellationPlate";

const LINKEDIN_URL = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(`${SITE_ORIGIN}/results/round-2`)}`;
const ORDINAL = ["", "first", "second", "third", "fourth", "fifth", "sixth"];

function Card({ data, onReset }: { data: RoundTwoIndividualResponse; onReset: () => void }) {
  const r = data.result;
  const heading = useRef<HTMLHeadingElement>(null);
  const team = r.teamStanding;
  const usernameRef = useRef<HTMLParagraphElement>(null);
  const [downloading, setDownloading] = useState(false);
  const [status, setStatus] = useState("");

  async function download() {
    if (downloading) return;
    setDownloading(true); setStatus("");
    try {
      const family = (el: Element | null, fallback: string) => (el ? getComputedStyle(el).fontFamily : "") || fallback;
      const fonts = {
        display: family(heading.current, "Georgia, serif"),
        mono: family(usernameRef.current, "monospace"),
        sans: family(document.body, "Arial, sans-serif"),
      };
      const { createRoundTwoShareCard, roundTwoCardFilename } = await import("@/lib/roundTwoShareCard");
      const blob = await createRoundTwoShareCard(data, fonts);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url; link.download = roundTwoCardFilename(r.rank);
      document.body.appendChild(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10000);
      setStatus("Your result card is saved as a PNG. Attach it to your LinkedIn post.");
    } catch {
      setStatus("We couldn’t create the image. Please try again.");
    } finally { setDownloading(false); }
  }

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "center" });
  }, []);

  return (
    <article data-r2-card aria-labelledby="individual-result-title" className="overflow-hidden rounded-panel border border-ascent-border bg-ascent-surface print:break-inside-avoid">
      <div className="bg-ascent-brand px-5 py-6 text-ascent-on-brand sm:px-8 sm:py-8 print:bg-white print:text-ascent-ink">
        <div className="flex flex-wrap justify-between gap-2 font-mono text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-white/60 print:text-ascent-muted">
          <span>Ascent / 2026</span>
          <span>Round 02 · Individual result</span>
        </div>
        <div className="mt-6 flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between print:flex-row print:items-end print:justify-between">
          <div className="min-w-0">
            <p ref={usernameRef} className="break-all font-mono text-sm text-ascent-gold print:text-ascent-gold-ink">{r.username}</p>
            <h3 ref={heading} tabIndex={-1} id="individual-result-title" className="mt-2 font-display text-3xl font-semibold leading-tight tracking-[-0.02em] focus:outline-none sm:text-4xl">
              Your Round 2 rank.
            </h3>
            <p className="mt-3 text-base leading-7 text-white/80 print:text-ascent-muted">Ascent 2026 semifinal · 6 December 2026</p>
            {r.finalist ? (
              <p className="mt-4 inline-flex items-center gap-2 rounded-control border border-ascent-gold/60 bg-ascent-gold/[0.12] px-3 py-1.5 font-mono text-xs font-semibold uppercase tracking-[0.14em] text-ascent-gold print:text-ascent-gold-ink">
                <Trophy size={14} aria-hidden="true" /> Through to the finals · 20 December
              </p>
            ) : null}
          </div>
          <div className="shrink-0 rounded-control border border-white/20 bg-white/[0.06] px-6 py-4 text-center print:border-ascent-border-strong print:bg-white">
            <span className="block font-mono text-[0.6rem] font-semibold uppercase tracking-[0.16em] text-white/60 print:text-ascent-muted">Individual rank</span>
            <strong className="mt-1 block font-display text-6xl leading-none tabular-nums">
              <small className="text-2xl text-ascent-gold print:text-ascent-gold-ink">#</small>{r.rank}
            </strong>
            <span className="mt-1 block text-xs text-white/60 print:text-ascent-muted">Round 2 standings</span>
          </div>
        </div>
      </div>

      <div className="space-y-6 px-5 py-6 sm:px-8 sm:py-8">
        {team ? (
          <div className="flex flex-col gap-4 rounded-panel border border-ascent-gold/50 bg-ascent-gold/[0.05] p-4 sm:flex-row sm:items-center sm:p-5 print:flex-row print:items-center">
            <ConstellationPlate team={team.team} displayWidth={112} className="h-20 w-28 rounded-control border border-ascent-border bg-ascent-surface object-contain p-1" />
            <div className="min-w-0">
              <p className="font-mono text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-ascent-gold-ink">Team rank</p>
              <p className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-display text-4xl font-semibold leading-none text-ascent-ink">#{team.rank}</span>
                <span className="font-display text-2xl font-semibold text-ascent-ink">{team.team}</span>
              </p>
              <p className="mt-2 text-sm leading-6 text-ascent-muted">
                {team.qualified
                  ? `Your team finished ${ORDINAL[team.rank]} and goes through to the finals on 20 December 2026.`
                  : `Your team finished ${ORDINAL[team.rank]} in the team standings.`}
              </p>
            </div>
            {team.qualified ? <Trophy size={28} strokeWidth={1.4} aria-hidden="true" className="hidden shrink-0 text-ascent-gold-ink sm:ml-auto sm:block" /> : null}
          </div>
        ) : null}

        <p className="text-xs leading-5 text-ascent-muted">Your rank is shown exactly as published in the Round 2 individual standings.</p>

        <div className="flex flex-wrap gap-3 print:hidden">
          <button type="button" onClick={download} disabled={downloading} className="inline-flex min-h-11 items-center gap-2 rounded-control bg-ascent-brand px-4 text-sm font-semibold text-ascent-on-brand hover:bg-ascent-brand-hover disabled:opacity-70">
            {downloading ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Download size={16} aria-hidden="true" />}
            {downloading ? "Creating image…" : "Download result card"}
          </button>
          <a href={LINKEDIN_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-control border border-ascent-border-strong px-4 text-sm font-semibold text-ascent-ink hover:bg-ascent-surface-subtle">
            <Linkedin size={16} aria-hidden="true" /> Share on LinkedIn<span className="sr-only"> (opens in a new tab)</span>
          </a>
          <button type="button" onClick={onReset} className="inline-flex min-h-11 items-center gap-2 rounded-control px-4 text-sm font-semibold text-ascent-brand underline-offset-4 hover:underline">
            Check another username <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
        <p role="status" className="text-sm text-ascent-muted">{status}</p>
      </div>
    </article>
  );
}

/** Round 2 individual lookup by AMS Access username, the Round 1 pattern. */
export default function IndividualResult() {
  const [username, setUsername] = useState("");
  const [data, setData] = useState<RoundTwoIndividualResponse | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const inFlight = useRef(false);
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  async function reveal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    setError("");
    const normalized = normalizeResultUsername(username);
    if (!normalized) { setError("Enter your contest username, without spaces."); input.current?.focus(); return; }
    inFlight.current = true;
    setBusy(true);
    setData(null);
    const controller = new AbortController();
    request.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch("/api/results/round-2", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: normalized }), signal: controller.signal, cache: "no-store",
      });
      const body = await response.json();
      if (!response.ok) throw new Error(typeof body.error === "string" ? body.error : "We couldn’t open your result. Please try again.");
      if (!isRoundTwoIndividualResponse(body) || normalizeResultUsername(body.result.username) !== normalized) throw new Error("We couldn’t open your result. Please try again.");
      setData(body);
    } catch (caught) {
      setError(controller.signal.aborted ? "The request took too long. Please try again." : caught instanceof TypeError || caught instanceof SyntaxError ? "We couldn’t connect. Check your connection and try again." : caught instanceof Error ? caught.message : "We couldn’t open your result. Please try again.");
    } finally {
      window.clearTimeout(timeout);
      inFlight.current = false;
      setBusy(false);
    }
  }

  function reset() {
    setData(null); setUsername(""); setError("");
    requestAnimationFrame(() => input.current?.focus());
  }

  return (
    <section id="your-result" aria-labelledby="individual-title" className="scroll-mt-24 border-b border-ascent-border bg-ascent-surface-subtle px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
      <div className="mx-auto grid max-w-7xl gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-12">
        <header>
          <p className="inline-flex items-center gap-2 font-mono text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-ascent-gold-ink">
            <span className="h-1.5 w-1.5 rounded-full bg-ascent-gold" aria-hidden="true" /> New · Individual results
          </p>
          <h2 id="individual-title" className="mt-3 font-display text-4xl font-semibold leading-tight tracking-[-0.02em] text-ascent-ink sm:text-5xl">
            Your Round 2 result.
          </h2>
          <p className="mt-4 text-base leading-7 text-ascent-muted">
            Every semifinalist has an individual rank, and the top 30 go through to the finals. Members of the six ranked
            teams also see their team rank and team.
          </p>
        </header>

        <div aria-live="polite">
          {data ? <Card data={data} onReset={reset} /> : (
            <form onSubmit={reveal} aria-busy={busy} className="rounded-panel border border-ascent-border bg-ascent-surface p-5 sm:p-7">
              <label htmlFor="r2-username" className="text-sm font-semibold text-ascent-ink">AMS Access username</label>
              <div className="mt-2 flex items-center gap-2 rounded-control border border-ascent-field-border bg-ascent-field-bg px-3 focus-within:border-ascent-field-focus focus-within:ring-2 focus-within:ring-ascent-focus/30">
                <Search size={18} aria-hidden="true" className="shrink-0 text-ascent-muted" />
                <input ref={input} id="r2-username" name="username" value={username}
                  onChange={event => { setUsername(event.target.value); if (error) setError(""); }}
                  required maxLength={128} autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off"
                  placeholder="Your AMS Access username" disabled={busy} aria-invalid={error ? true : undefined}
                  aria-describedby={`r2-help${error ? " r2-error" : ""}`}
                  className="min-h-12 w-full min-w-0 bg-transparent text-base text-ascent-ink outline-none placeholder:text-ascent-field-placeholder" />
              </div>
              <p id="r2-help" className="mt-2 text-sm text-ascent-muted">The same username you used in Rounds 1 and 2. Capitalization doesn’t matter.</p>
              {error ? <p id="r2-error" role="alert" className="mt-3 rounded-control bg-ascent-danger-tint px-3 py-2 text-sm text-ascent-danger">{error}</p> : null}
              <button type="submit" disabled={busy} className="mt-5 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-control bg-ascent-brand px-5 text-base font-semibold text-ascent-on-brand hover:bg-ascent-brand-hover disabled:opacity-70">
                {busy ? <><Loader2 size={18} className="animate-spin" aria-hidden="true" /> Opening your result…</> : <>Reveal my result <ArrowRight size={18} aria-hidden="true" /></>}
              </button>
              <span className="sr-only" role="status">{busy ? "Looking up your Round 2 result." : ""}</span>
              <p className="mt-4 text-xs leading-5 text-ascent-muted">
                This is a public result lookup. Anyone who knows a contest username can view its result.{" "}
                <a href="mailto:team@amshq.in?subject=Ascent%20Round%202%20result" className="inline-flex items-center gap-1 font-semibold text-ascent-brand underline-offset-4 hover:underline">
                  Questions? Contact the team <ArrowUpRight size={12} aria-hidden="true" />
                </a>
              </p>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
