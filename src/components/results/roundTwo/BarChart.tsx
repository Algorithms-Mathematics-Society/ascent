import ChartFrame from "./ChartFrame";
import { CHART_LABEL, CHART_ROW, CHART_VALUE } from "./chartStyles";

export interface BarDatum {
  label: string;
  value: number;
  /** Text shown at the bar's tip: one number. */
  display: string;
  /** Longer description for the native hover label and screen readers. */
  description: string;
}

interface Props {
  title: string;
  caption: string;
  data: readonly BarDatum[];
  /** Upper bound of the scale; defaults to the largest value. Bars start at zero. */
  max?: number;
}

/**
 * Horizontal bars on one zero baseline, one series, in Glacier. Plain HTML so
 * the labels stay legible at 320 px; widths are percentages computed on the
 * server. Bars are 20px thick with a 4px rounded data end and a square base.
 */
export default function BarChart({ title, caption, data, max }: Props) {
  const top = max ?? Math.max(...data.map((d) => d.value), 0);
  return (
    <ChartFrame title={title} caption={caption}>
      <ul className="mt-6 grid">
        {data.map((d) => {
          const width = top > 0 ? (d.value / top) * 100 : 0;
          return (
            <li key={d.label} className={`${CHART_ROW} min-h-10`} title={d.description}>
              <span className={CHART_LABEL} aria-hidden="true">{d.label}</span>
              <span className="relative self-stretch border-l border-ascent-border-strong" aria-hidden="true">
                {width > 0 ? (
                  <span
                    className="absolute left-0 top-1/2 h-5 -translate-y-1/2 rounded-r-[4px] bg-ascent-brand"
                    style={{ width: `${width}%` }}
                  />
                ) : null}
              </span>
              <span className={CHART_VALUE}>
                <span className="sr-only">{d.description}</span>
                <span aria-hidden="true">{d.display}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </ChartFrame>
  );
}
