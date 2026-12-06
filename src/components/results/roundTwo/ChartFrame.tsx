import type { ReactNode } from "react";

/** Figure and caption for one chart, in the panel style of the site's cards. */
export default function ChartFrame({ title, caption, children }: { title: string; caption: string; children: ReactNode }) {
  return (
    <figure className="m-0 min-w-0 rounded-panel border border-ascent-border bg-ascent-surface p-5 sm:p-6">
      <figcaption className="grid gap-1.5">
        <span className="text-lg font-semibold leading-snug text-ascent-ink">{title}</span>
        <span className="max-w-[62ch] text-sm leading-6 text-ascent-muted">{caption}</span>
      </figcaption>
      {children}
    </figure>
  );
}
