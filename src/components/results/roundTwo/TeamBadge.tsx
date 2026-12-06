import { cn } from "@/lib/cn";

/**
 * Status chip in the timeline's chip style. Gold marks selection, as it does
 * on the Round 1 result card; the neutral chip carries everything else.
 */
export default function TeamBadge({ label, selected, className }: { label: string; selected: boolean; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center rounded-control border px-2.5 py-1 font-mono text-[0.625rem] font-semibold uppercase leading-4 tracking-[0.1em]",
        selected
          ? "border-ascent-gold/45 bg-ascent-gold/[0.06] text-ascent-gold-ink"
          : "border-ascent-border-strong bg-ascent-surface-subtle text-ascent-muted",
        className,
      )}
    >
      {label}
    </span>
  );
}
