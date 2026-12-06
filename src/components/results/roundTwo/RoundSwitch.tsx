import Link from "next/link";
import { RESULTS_ROUNDS } from "@/content/roundTwoPerformance";
import { cn } from "@/lib/cn";

type RoundHref = (typeof RESULTS_ROUNDS.items)[number]["href"];

/**
 * Round 2 and Round 1 results as a segmented control: the light counterpart of
 * the syllabus round switch. Plain links, so it needs no client JavaScript.
 */
export default function RoundSwitch({
  current,
  className,
  currentKind = "page",
}: {
  current: RoundHref;
  className?: string;
  /** "true" when the current page is a child of the round's page, not the page itself. */
  currentKind?: "page" | "true";
}) {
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
            aria-current={active ? currentKind : undefined}
            className={cn(
              "inline-flex min-h-11 items-center rounded-control px-4 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ascent-focus",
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
