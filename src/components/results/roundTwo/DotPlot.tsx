import ChartFrame from "./ChartFrame";
import { CHART_LABEL, CHART_ROW, CHART_VALUE } from "./chartStyles";

export interface DotDatum {
  label: string;
  value: number;
  display: string;
  description: string;
}

interface Props {
  title: string;
  caption: string;
  data: readonly DotDatum[];
  min: number;
  max: number;
  ticks: readonly number[];
  unit: string;
}

/**
 * One dot per row on a shared, possibly non-zero axis: the right form when the
 * differences are small next to the values. Plain HTML, server-rendered. Dots
 * are 12px in Glacier with a 2px surface ring; gridlines are hairlines.
 */
export default function DotPlot({ title, caption, data, min, max, ticks, unit }: Props) {
  const position = (value: number) => ((value - min) / (max - min)) * 100;
  return (
    <ChartFrame title={title} caption={caption}>
      <ul className="mt-6 grid">
        {data.map((d) => (
          <li key={d.label} className={`${CHART_ROW} min-h-10`} title={d.description}>
            <span className={CHART_LABEL} aria-hidden="true">{d.label}</span>
            <span className="relative self-stretch" aria-hidden="true">
              {ticks.map((tick) => (
                <span
                  key={tick}
                  className="absolute inset-y-0 w-px bg-ascent-border"
                  style={{ left: `${position(tick)}%` }}
                />
              ))}
              <span
                className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ascent-brand shadow-[0_0_0_2px_rgb(var(--ascent-surface))]"
                style={{ left: `${position(d.value)}%` }}
              />
            </span>
            <span className={CHART_VALUE}>
              <span className="sr-only">{d.description}</span>
              <span aria-hidden="true">{d.display}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className={`${CHART_ROW} mt-2`} aria-hidden="true">
        <span />
        <span className="relative h-5">
          {ticks.map((tick) => (
            <span
              key={tick}
              className="absolute -translate-x-1/2 whitespace-nowrap text-xs tabular-nums text-ascent-muted max-[400px]:even:hidden"
              style={{ left: `${position(tick)}%` }}
            >
              {tick}
            </span>
          ))}
        </span>
        <span className="text-right text-xs text-ascent-muted">{unit}</span>
      </div>
    </ChartFrame>
  );
}
