"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, ArrowUpRight, Check, Download, Loader2, Search, Trophy } from "lucide-react";
import { normalizeResultUsername } from "@/lib/results";
import { isRoundTwoIndividualResponse, type RoundTwoIndividualResponse, type RoundTwoIndividualResult } from "@/lib/roundTwoIndividual";
import ConstellationPlate from "./ConstellationPlate";
import TeamBadge from "./TeamBadge";

const ORDINAL = ["", "first", "second", "third", "fourth", "fifth", "sixth"];

function headline(r: RoundTwoIndividualResult): string {
  if (r.outcome === "accepted") return `Part ${r.part}, accepted in full.`;
  if (r.outcome === "partial" && r.checks) return `${r.checks.passed} of ${r.checks.total} checks passed.`;
  if (r.outcome === "tried") return "Attempted, not accepted.";
  return "No submission recorded.";
}

function message(r: RoundTwoIndividualResult): string {
  if (r.outcome === "accepted") return `Your part ${r.part} passed every check. Thank you for building it under the clock.`;
  if (r.outcome === "partial") return `Your part ${r.part} passed most of its checks but not all of them. That work counts, and it is ranked here.`;
  if (r.outcome === "tried") return `You worked on part ${r.part}, but no revision cleared every check in the round.`;
  return "No submission is recorded for this account in Round 2, so a rank is not shown.";
}

function Metric({ label, value, unit }: { label: string; value: string | number; unit?: string }) {
  return (
    <div className="rounded-control border border-ascent-border bg-ascent-surface px-4 py-3">
      <dt className="font-mono text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-ascent-muted">{label}</dt>
      <dd className="mt-1.5 text-2xl font-medium tabular-nums tracking-[-0.03em] text-ascent-ink">
        {value}
        {unit ? <small className="ml-1 text-sm font-normal tracking-normal text-ascent-muted">{unit}</small> : null}
      </dd>
    </div>
  );
}

function Card({ data, onReset }: { data: RoundTwoIndividualResponse; onReset: () => void }) {
  const r = data.result;
  const heading = useRef<HTMLHeadingElement>(null);
  const ranked = r.outcome !== "none";
  const team = r.teamStanding;

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "center" });
  }, []);

  return (
    <article aria-labelledby="individual-result-title" className="overflow-hidden rounded-panel border border-ascent-border bg-ascent-surface">
      <div className="bg-ascent-brand px-5 py-6 text-ascent-on-brand sm:px-8 sm:py-8">
        <div className="flex flex-wrap justify-between gap-2 font-mono text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-white/60">
          <span>Ascent / 2026</span>
          <span>Round 02 · Individual result</span>
        </div>
        <div className="mt-6 flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <p className="break-all font-mono text-sm text-ascent-gold">{r.username}</p>
            <h3 ref={heading} tabIndex={-1} id="individual-result-title" className="mt-2 font-display text-3xl font-semibold leading-tight tracking-[-0.02em] focus:outline-none sm:text-4xl">
              {headline(r)}
            </h3>
            <p className="mt-3 max-w-xl text-base leading-7 text-white/80">{message(r)}</p>
          </div>
          {ranked ? (
            <div className="shrink-0 rounded-control border border-white/20 bg-white/[0.06] px-5 py-4 text-center">
              <span className="block font-mono text-[0.6rem] font-semibold uppercase tracking-[0.16em] text-white/60">Individual rank</span>
              <strong className="mt-1 block font-display text-5xl leading-none tabular-nums">
                <small className="text-2xl text-ascent-gold">#</small>{r.rank}
              </strong>
              <span className="mt-1 block text-xs text-white/60">of {data.totalParticipants} semifinalists</span>
            </div>
          ) : null}
        </div>
      </div>

      <div className="space-y-6 px-5 py-6 sm:px-8 sm:py-8">
        {team ? (
          <div className="flex flex-col gap-4 rounded-panel border border-ascent-gold/50 bg-ascent-gold/[0.05] p-4 sm:flex-row sm:items-center sm:p-5">
            <ConstellationPlate team={r.team} displayWidth={112} className="h-20 w-28 rounded-control border border-ascent-border bg-ascent-surface object-contain p-1" />
            <div className="min-w-0">
              <p className="font-mono text-[0.65rem] font-semibold uppercase tracking-[0.16em] text-ascent-gold-ink">Team rank</p>
              <p className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-display text-4xl font-semibold leading-none text-ascent-ink">#{team.rank}</span>
                <span className="font-display text-2xl font-semibold text-ascent-ink">{r.team}</span>
              </p>
              <p className="mt-2 text-sm leading-6 text-ascent-muted">
                {team.qualified
                  ? `Your team finished ${ORDINAL[team.rank]} and goes through to the finals on 20 December 2026.`
                  : `Your team finished ${ORDINAL[team.rank]} in the team standings.`}
              </p>
              <TeamBadge className="mt-2" label={team.qualified ? "Through to the finale" : "Ranked team"} selected={team.qualified} />
            </div>
            {team.qualified ? <Trophy size={28} strokeWidth={1.4} aria-hidden="true" className="hidden shrink-0 text-ascent-gold-ink sm:ml-auto sm:block" /> : null}
          </div>
        ) : (
          <p className="rounded-control border border-ascent-border bg-ascent-surface-subtle px-4 py-3 text-sm leading-6 text-ascent-muted">
            Team <strong className="font-semibold text-ascent-ink">{r.team}</strong>. Individual selection for the finals is announced separately.
          </p>
        )}

        {ranked ? (
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Metric label="Your part" value={r.part} unit="of 4" />
            <Metric label="Checks" value={r.checks ? `${r.checks.passed}/${r.checks.total}` : "None"} />
            <Metric label="Score" value={r.score.toFixed(2)} />
            <Metric label="Attempts" value={r.attempts} />
          </dl>
        ) : null}

        {r.features.length ? (
          <div>
            <h4 className="text-base font-semibold text-ascent-ink">What you brought beyond the skeleton</h4>
            <p className="mt-1 text-sm text-ascent-muted">Language features in your part that the starting code did not give you.</p>
            <ul className="mt-3 flex flex-wrap gap-2">
              {r.features.map(feature => (
                <li key={feature} className="inline-flex items-center gap-1.5 rounded-control border border-ascent-border bg-ascent-surface-subtle px-2.5 py-1 font-mono text-xs text-ascent-ink">
                  <Check size={12} aria-hidden="true" className="text-ascent-gold-ink" /> {feature}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <p className="text-xs leading-5 text-ascent-muted">
          {ranked ? "Your rank is shown exactly as published in the Round 2 individual standings." : "No recorded submission does not establish whether you attended. No rank is displayed for this record."}
        </p>

        <div className="flex flex-wrap gap-3 print:hidden">
          <button type="button" onClick={() => window.print()} className="inline-flex min-h-11 items-center gap-2 rounded-control border border-ascent-border-strong px-4 text-sm font-semibold text-ascent-ink hover:bg-ascent-surface-subtle">
            <Download size={16} aria-hidden="true" /> Print / save result
          </button>
          <button type="button" onClick={onReset} className="inline-flex min-h-11 items-center gap-2 rounded-control px-4 text-sm font-semibold text-ascent-brand underline-offset-4 hover:underline">
            Check another username <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
    </article>
  );
}

/** Round 2 individual lookup by AMS Access username, the Round 1 pattern. */
export default function IndividualResult({ totalParticipants }: { totalParticipants: number }) {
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
            Each of the {totalParticipants} semifinalists who took part has an individual rank for the part they built.
            Members of the six ranked teams also see their team rank and team.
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
