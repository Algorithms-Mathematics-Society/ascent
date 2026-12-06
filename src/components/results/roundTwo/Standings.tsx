import { PLATE_CREDIT, ROUND_TWO_RESULTS } from "@/content/roundTwoResults";
import { cn } from "@/lib/cn";
import ConstellationPlate from "./ConstellationPlate";
import TeamBadge from "./TeamBadge";

const copy = ROUND_TWO_RESULTS;
const [first, second, third, ...rest] = copy.teams;
// Second, first, third: the winner sits in the middle on wide screens and
// first in source order, so the reading order stays 1, 2, 3 on a phone.
const podium = [second, first, third];
const PODIUM_ORDER: Record<number, string> = { 1: "md:order-2", 2: "md:order-1", 3: "md:order-3" };

const time = (value: number) => value.toFixed(2);

function Time({ value, large = false }: { value: number; large?: boolean }) {
  return (
    <span
      className={cn(
        "font-medium tabular-nums tracking-[-0.04em] text-ascent-ink",
        large ? "text-[2.125rem] leading-none md:text-[2.5rem]" : "text-3xl leading-none",
      )}
    >
      {time(value)}
      <span className="ml-1 text-sm font-normal tracking-normal text-ascent-muted">ms</span>
    </span>
  );
}

/** Podium of three, then ranks four to six as rows, then the notes and credit. */
export default function Standings() {
  return (
    <section
      aria-labelledby="round-two-standings"
      className="border-b border-ascent-border bg-ascent-canvas px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20"
    >
      <div className="mx-auto max-w-7xl">
        <header className="max-w-3xl">
          <h2
            id="round-two-standings"
            className="font-display text-4xl font-semibold leading-tight tracking-[-0.02em] text-ascent-ink sm:text-5xl"
          >
            {copy.standingsTitle}
          </h2>
          <p className="mt-4 text-base leading-7 text-ascent-muted">{copy.method}</p>
        </header>

        <ol className="mt-10 grid gap-4 md:grid-cols-3 md:items-end lg:gap-5">
          {podium.map((team) => {
            const winner = team.rank === 1;
            return (
              <li key={team.team} className={cn("min-w-0", PODIUM_ORDER[team.rank])}>
                <article
                  aria-label={`Rank ${team.rank}: ${team.team}`}
                  className={cn(
                    "flex h-full flex-col rounded-panel border bg-ascent-surface p-5 sm:p-6",
                    winner ? "border-ascent-gold/60 md:py-8" : "border-ascent-border",
                  )}
                >
                  <div className="flex items-start justify-between gap-4">
                    <p className="leading-none">
                      <span className="block font-mono text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-ascent-gold-ink">
                        Rank
                      </span>
                      <span className="mt-2 block font-display text-5xl leading-none text-ascent-ink">{team.rank}</span>
                    </p>
                    <ConstellationPlate
                      team={team.team}
                      displayWidth={132}
                      className="h-24 w-[132px] rounded-control border border-ascent-border bg-ascent-surface-subtle object-contain p-1"
                    />
                  </div>
                  <h3
                    className={cn(
                      "mt-5 font-display font-semibold leading-tight text-ascent-ink",
                      winner ? "text-4xl" : "text-3xl",
                    )}
                  >
                    {team.team}
                  </h3>
                  <p className="mt-3">
                    <Time value={team.milliseconds} large={winner} />
                  </p>
                  <p className="mt-2 text-sm tabular-nums text-ascent-muted">spread {time(team.spread)} ms</p>
                  <ul className="mt-5 grid gap-1.5 border-t border-ascent-border pt-4 text-sm leading-6 text-ascent-ink [overflow-wrap:anywhere]">
                    {team.members.map((member) => (
                      <li key={member}>{member}</li>
                    ))}
                  </ul>
                  {team.qualified ? <TeamBadge label={copy.badges.finale} selected className="mt-5" /> : null}
                </article>
              </li>
            );
          })}
        </ol>

        <ol start={4} className="mt-4 grid gap-4 lg:mt-5">
          {rest.map((team) => (
            <li key={team.team}>
              <article
                aria-label={`Rank ${team.rank}: ${team.team}`}
                className="grid grid-cols-[auto_auto_minmax(0,1fr)] items-start gap-x-4 gap-y-4 rounded-panel border border-ascent-border bg-ascent-surface p-5 sm:p-6 lg:grid-cols-[3rem_88px_minmax(0,1fr)_8rem_17.5rem] lg:items-center lg:gap-x-6"
              >
                <p className="leading-none">
                  <span className="sr-only">Rank </span>
                  <span className="font-display text-3xl leading-none text-ascent-ink">{team.rank}</span>
                </p>
                <ConstellationPlate
                  team={team.team}
                  displayWidth={88}
                  className="h-16 w-[72px] rounded-control border border-ascent-border bg-ascent-surface-subtle object-contain p-1 lg:w-[88px]"
                />
                <div className="min-w-0">
                  <h3 className="font-display text-2xl font-semibold leading-tight text-ascent-ink">{team.team}</h3>
                  <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm leading-6 text-ascent-muted [overflow-wrap:anywhere]">
                    {team.members.map((member) => (
                      <li key={member}>{member}</li>
                    ))}
                  </ul>
                </div>
                <div className="col-span-full flex items-baseline gap-3 lg:col-span-1 lg:flex-col lg:items-end lg:gap-2">
                  <Time value={team.milliseconds} />
                  <span className="text-sm tabular-nums text-ascent-muted">spread {time(team.spread)} ms</span>
                </div>
                <TeamBadge
                  label={team.qualified ? copy.badges.qualified : copy.badges.individual}
                  selected={team.qualified}
                  className="col-span-full lg:col-span-1 lg:justify-self-end lg:whitespace-nowrap"
                />
              </article>
            </li>
          ))}
        </ol>

        <div className="mt-8 max-w-3xl border-t border-ascent-border pt-5">
          <p className="text-sm leading-6 text-ascent-muted">{copy.qualifiedNote}</p>
          <p className="mt-3 text-xs leading-5 text-ascent-muted">{PLATE_CREDIT}</p>
        </div>
      </div>
    </section>
  );
}
