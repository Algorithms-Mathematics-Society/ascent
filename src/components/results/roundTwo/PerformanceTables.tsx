import Link from "next/link";
import type { ReactNode } from "react";
import { ROUND_TWO_PERFORMANCE } from "@/content/roundTwoPerformance";
import { ROUND_TWO_RESULTS } from "@/content/roundTwoResults";
import { pairwiseGaps, qualifierRows } from "@/lib/roundTwoPerformance";
import { cn } from "@/lib/cn";

const signed = (value: number) => (value === 0 ? "0.00" : `${value > 0 ? "+" : "-"}${Math.abs(value).toFixed(2)}`);

// Alignment is set per cell, never in the base list: two text-* utilities
// on one element resolve by stylesheet order, not class order.
const CELL = "whitespace-nowrap border-b border-ascent-border px-3 py-2.5 sm:px-4";
const NUM = `${CELL} text-right`;
const HEAD = "bg-ascent-surface-subtle text-xs font-semibold text-ascent-muted";

function TableBlock({ id, title, caption, children }: { id: string; title: string; caption: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <h2 id={id} className="font-display text-3xl font-semibold leading-tight tracking-[-0.02em] text-ascent-ink sm:text-4xl">
        {title}
      </h2>
      <p className="mt-3 max-w-[62ch] text-sm leading-6 text-ascent-muted">{caption}</p>
      {/* Wide tables scroll inside their own frame, never the page. */}
      <div
        role="region"
        aria-labelledby={id}
        tabIndex={0}
        className="mt-6 max-w-full overflow-x-auto rounded-panel border border-ascent-border bg-ascent-surface"
      >
        {children}
      </div>
    </div>
  );
}

/** The head-to-head matrix and the full reference table: every chart's numbers in text. */
export default function PerformanceTables() {
  const rows = qualifierRows(ROUND_TWO_RESULTS.teams);
  const gaps = pairwiseGaps(rows);
  const copy = ROUND_TWO_PERFORMANCE;
  const cols = copy.table.columns;

  return (
    <section aria-label={copy.tablesLabel} className="bg-ascent-surface px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20">
      <div className="mx-auto grid max-w-7xl gap-14">
        <TableBlock id="round-two-head-to-head" title={copy.pairwise.title} caption={copy.pairwise.caption}>
          <table className="w-full border-collapse text-sm tabular-nums">
            <thead>
              <tr>
                <th scope="col" className={cn(CELL, HEAD, "sticky left-0 z-10 text-left font-normal")}>
                  {copy.pairwise.corner}
                </th>
                {rows.map((row) => (
                  <th key={row.team} scope="col" className={cn(NUM, HEAD, "text-ascent-ink")}>
                    {row.team}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={row.team} className="[&:last-child>*]:border-b-0">
                  <th scope="row" className={cn(CELL, "sticky left-0 z-10 bg-ascent-surface text-left font-semibold text-ascent-ink")}>
                    {row.team}
                  </th>
                  {gaps[i].map((value, j) => (
                    <td
                      key={rows[j].team}
                      className={cn(NUM, i === j ? "relative bg-ascent-surface-subtle text-ascent-muted" : "text-ascent-ink")}
                    >
                      {i === j ? <>
                          <span aria-hidden="true">·</span>
                          <span className="sr-only">{copy.pairwise.sameTeam}</span>
                        </> : signed(value)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </TableBlock>

        <div className="min-w-0">
          <TableBlock id="round-two-all-figures" title={copy.table.title} caption={copy.table.caption}>
            <table className="w-full border-collapse text-sm tabular-nums">
              <thead>
                <tr>
                  <th scope="col" className={cn(CELL, HEAD, "text-left")}>{cols.rank}</th>
                  <th scope="col" className={cn(CELL, HEAD, "text-left")}>{cols.team}</th>
                  <th scope="col" className={cn(NUM, HEAD)}>{cols.time}</th>
                  <th scope="col" className={cn(NUM, HEAD)}>{cols.gap}</th>
                  <th scope="col" className={cn(NUM, HEAD)}>{cols.gapPercent}</th>
                  <th scope="col" className={cn(NUM, HEAD)}>{cols.ratio}</th>
                  <th scope="col" className={cn(NUM, HEAD)}>{cols.spread}</th>
                  <th scope="col" className={cn(NUM, HEAD)}>{cols.spreadPercent}</th>
                </tr>
              </thead>
              <tbody className="text-ascent-ink">
                {rows.map((row) => (
                  <tr key={row.team} className="[&:last-child>*]:border-b-0">
                    <td className={cn(CELL, "text-left")}>{row.rank}</td>
                    <th scope="row" className={cn(CELL, "text-left font-semibold")}>{row.team}</th>
                    <td className={NUM}>{row.milliseconds.toFixed(2)}</td>
                    <td className={NUM}>{row.gapMs.toFixed(2)}</td>
                    <td className={NUM}>{row.gapPercent.toFixed(1)}</td>
                    <td className={NUM}>{row.ratio.toFixed(3)}</td>
                    <td className={NUM}>{row.spread.toFixed(2)}</td>
                    <td className={NUM}>{row.spreadPercent.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableBlock>
          <p className="mt-6 max-w-[68ch] text-sm leading-6 text-ascent-muted">{copy.note}</p>
          <Link
            href={copy.back.href}
            className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-ascent-brand underline underline-offset-4"
          >
            {copy.back.label}
            <span aria-hidden="true">&nbsp;→</span>
          </Link>
        </div>
      </div>
    </section>
  );
}
