import Link from "next/link";
import { RESULTS_ROUNDS } from "@/content/roundTwoPerformance";
import { cn } from "@/lib/cn";

type RoundHref = (typeof RESULTS_ROUNDS.items)[number]["href"];

/**
 * Round 2 and Round 1 results as a segmented control: the light counterpart of
 * the syllabus round switch. Plain links, so it needs no client JavaScript.
 */
export default function RoundSwitch({ current, className }: { current: RoundHref; className?: string }) {
  return (
    <nav
      aria-label={RESULTS_ROUNDS.label}
      className={cn("inline-flex rounded-control border border-ascent-border bg-ascent-surface p-1", className)}
    >
      {RESULTS_ROUNDS.items.map((round) => {
        const active = round.href === current;
        return (
          <Link
            key={round.href}
            href={round.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex min-h-11 items-center rounded-control px-4 text-sm font-semibold transition-colors",
              active
                ? "bg-ascent-brand text-ascent-on-brand"
                : "text-ascent-muted hover:bg-ascent-brand-tint hover:text-ascent-brand",
            )}
          >
            {round.label}
          </Link>
        );
      })}
    </nav>
  );
}
