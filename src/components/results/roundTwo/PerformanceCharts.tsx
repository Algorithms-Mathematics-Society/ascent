import { ROUND_TWO_PERFORMANCE } from "@/content/roundTwoPerformance";
import { ROUND_TWO_RESULTS } from "@/content/roundTwoResults";
import { qualifierRows, timeAxis } from "@/lib/roundTwoPerformance";
import BarChart from "./BarChart";
import DotPlot from "./DotPlot";

const ms = (value: number) => `${value.toFixed(2)} ms`;

/** Four views of the same published figures, all computed at build time. */
export default function PerformanceCharts() {
  const rows = qualifierRows(ROUND_TWO_RESULTS.teams);
  const axis = timeAxis(rows);
  const copy = ROUND_TWO_PERFORMANCE;
  const [fastest] = rows;
  const behind = rows.slice(1);
  const withNext = rows.filter((row) => row.marginToNext !== null);

  return (
    <section
      aria-label={copy.chartsLabel}
      className="border-b border-ascent-border bg-ascent-canvas px-4 py-10 sm:px-6 sm:py-12 lg:px-8 lg:pb-20"
    >
      <h2 className="sr-only">{copy.chartsLabel}</h2>
      <div className="mx-auto grid max-w-7xl gap-4 lg:grid-cols-2 lg:gap-5">
        <DotPlot
          title={copy.times.title}
          caption={`${copy.times.caption} ${copy.times.axisNote(axis.min)}`}
          min={axis.min}
          max={axis.max}
          ticks={axis.ticks}
          unit="ms"
          data={rows.map((row) => ({
            label: row.team,
            value: row.milliseconds,
            display: row.milliseconds.toFixed(2),
            description: `${row.team}, rank ${row.rank}: ${ms(row.milliseconds)}`,
          }))}
        />
        <BarChart
          title={copy.gap.title}
          caption={copy.gap.caption}
          data={behind.map((row) => ({
            label: row.team,
            value: row.gapMs,
            display: row.gapMs.toFixed(2),
            description: `${row.team}: ${ms(row.gapMs)} behind ${fastest.team}, ${row.gapPercent.toFixed(1)}% slower`,
          }))}
        />
        <BarChart
          title={copy.margin.title}
          caption={copy.margin.caption}
          data={withNext.map((row, index) => ({
            label: row.team,
            value: row.marginToNext ?? 0,
            display: (row.marginToNext ?? 0).toFixed(2),
            description: `${row.team} finished ${ms(row.marginToNext ?? 0)} ahead of ${rows[index + 1].team}`,
          }))}
        />
        <BarChart
          title={copy.spread.title}
          caption={copy.spread.caption}
          data={rows.map((row) => ({
            label: row.team,
            value: row.spread,
            display: row.spread.toFixed(2),
            description: `${row.team}: spread ${ms(row.spread)}, ${row.spreadPercent.toFixed(2)}% of its time`,
          }))}
        />
      </div>
    </section>
  );
}
