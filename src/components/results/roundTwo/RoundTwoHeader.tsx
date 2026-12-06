import Link from "next/link";
import type { ReactNode } from "react";
import { ROUND_TWO_TABS, type RoundTwoTabHref } from "@/content/roundTwoPerformance";
import { cn } from "@/lib/cn";
import RoundSwitch from "./RoundSwitch";

interface Props {
  /** The tab for the current page. */
  current: RoundTwoTabHref;
  eyebrow: string;
  title: string;
  titleId: string;
  lede: string;
  children?: ReactNode;
}

/**
 * Page header shared by the two Round 2 views: round switch, editorial title
 * and the Standings / Performance tabs sitting on the header's bottom rule.
 * The tabs are two real pages, so each view stays shareable and static.
 */
export default function RoundTwoHeader({ current, eyebrow, title, titleId, lede, children }: Props) {
  return (
    <section
      aria-labelledby={titleId}
      className="border-b border-ascent-border bg-ascent-surface px-4 pt-28 sm:px-6 sm:pt-32 lg:px-8"
    >
      <div className="mx-auto max-w-7xl">
        <RoundSwitch current="/results/round-2" currentKind={current === "/results/round-2" ? "page" : "true"} />
        <p className="mt-8 font-mono text-[0.68rem] font-semibold uppercase tracking-[0.28em] text-ascent-gold-ink">
          {eyebrow}
        </p>
        <h1
          id={titleId}
          className="mt-4 max-w-4xl font-display text-[2.5rem] font-semibold leading-[1.02] tracking-[-0.03em] text-ascent-ink sm:text-6xl"
        >
          {title}
        </h1>
        <p className="mt-6 max-w-2xl text-base leading-7 text-ascent-muted">{lede}</p>
        {children}
        <nav aria-label={ROUND_TWO_TABS.label} className="mt-10 overflow-x-auto">
          <ul className="flex">
            {ROUND_TWO_TABS.items.map((tab) => {
              const active = tab.href === current;
              return (
                <li key={tab.href}>
                  <Link
                    href={tab.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex min-h-12 items-center border-b-2 px-3 text-sm font-semibold focus-visible:-outline-offset-2 sm:px-4",
                      active
                        ? "border-ascent-brand text-ascent-ink"
                        : "border-transparent text-ascent-muted hover:border-ascent-border-strong hover:text-ascent-brand",
                    )}
                  >
                    {tab.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
    </section>
  );
}
