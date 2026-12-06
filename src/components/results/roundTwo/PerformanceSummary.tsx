import { ROUND_TWO_PERFORMANCE } from "@/content/roundTwoPerformance";
import { ROUND_TWO_RESULTS } from "@/content/roundTwoResults";
import { qualifierRows, summarize } from "@/lib/roundTwoPerformance";

const ms = (value: number) => `${value.toFixed(2)} ms`;

/** Four headline figures, each derived from the published standings. */
export default function PerformanceSummary() {
  const summary = summarize(qualifierRows(ROUND_TWO_RESULTS.teams));
  const labels = ROUND_TWO_PERFORMANCE.tiles;
  const tiles = [
    { label: labels.fastest, value: ms(summary.fastest.milliseconds), note: summary.fastest.team },
    { label: labels.fieldWidth, value: ms(summary.fieldWidthMs), note: labels.fieldWidthNote },
    {
      label: labels.closest,
      value: ms(summary.closest.marginMs),
      note: `${summary.closest.ahead.team} ${labels.closestNote} ${summary.closest.behind.team}`,
    },
    {
      label: labels.steadiest,
      value: summary.steadiest.team,
      note: `${labels.steadiestNote} ${ms(summary.steadiest.spread)}`,
    },
  ];
  return (
    <section aria-label={ROUND_TWO_PERFORMANCE.summaryLabel} className="bg-ascent-canvas px-4 pt-10 sm:px-6 sm:pt-12 lg:px-8">
      <h2 className="sr-only">{ROUND_TWO_PERFORMANCE.summaryLabel}</h2>
      <dl className="mx-auto grid max-w-7xl grid-cols-2 gap-px overflow-hidden rounded-panel border border-ascent-border bg-ascent-border md:grid-cols-4">
        {tiles.map((tile) => (
          <div key={tile.label} className="flex min-w-0 flex-col bg-ascent-surface p-4 sm:p-6">
            <dt className="font-mono text-[0.625rem] font-semibold uppercase tracking-[0.16em] text-ascent-gold-ink sm:text-[0.68rem]">
              {tile.label}
            </dt>
            <dd className="mt-3 text-2xl font-medium tabular-nums leading-tight tracking-[-0.04em] text-ascent-ink [overflow-wrap:anywhere] sm:text-3xl">
              {tile.value}
            </dd>
            <dd className="mt-1.5 text-sm leading-5 text-ascent-muted">{tile.note}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
