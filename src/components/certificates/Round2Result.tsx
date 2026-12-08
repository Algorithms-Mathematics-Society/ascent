import { forwardRef } from "react";
import { Trophy, Users } from "lucide-react";
import type { Round2Summary } from "./certificateRequest";

const OUTCOME_LABEL: Record<Round2Summary["outcome"], string> = {
  accepted: "Accepted",
  partial: "Partial",
  no_submission: "No submission",
  tried: "Not graded",
};

export function round2OutcomeLabel(outcome: Round2Summary["outcome"]) {
  return OUTCOME_LABEL[outcome];
}

export function round2ChecksLabel(summary: Round2Summary) {
  return summary.checksPassed === null || summary.checksTotal === null
    ? "Not recorded"
    : `${summary.checksPassed} of ${summary.checksTotal}`;
}

const label =
  "font-mono text-[0.65rem] font-semibold uppercase tracking-[0.15em] text-ascent-muted";

/** The signed-in Round 2 result. The portal shows it first, above any certificate. */
const Round2Result = forwardRef<HTMLHeadingElement, { summary: Round2Summary }>(
  function Round2Result({ summary }, heading) {
    const facts: [string, string][] = [
      ["Team", summary.team],
      ["Part", `Part ${summary.part}`],
      ["Result", round2OutcomeLabel(summary.outcome)],
      ["Checks", round2ChecksLabel(summary)],
      ["Score", summary.score.toFixed(2)],
    ];
    return (
      <div>
        <p className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-ascent-gold-ink">
          Ascent ’26 · Round 2
        </p>
        {summary.name ? (
          <p className="mt-3 text-base font-semibold text-ascent-ink">
            {summary.name}
          </p>
        ) : null}
        <h2
          ref={heading}
          tabIndex={-1}
          className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-ascent-ink outline-none"
        >
          <span className="font-display text-6xl leading-none sm:text-7xl">
            <span className="text-ascent-gold-ink">#</span>
            {summary.rank}
          </span>
          <span className="text-base leading-7 text-ascent-muted">
            of {summary.total} in the individual ranking
          </span>
        </h2>

        {summary.standing === "finalist" ? (
          <div className="mt-6 flex gap-3 rounded-r-control border-l-2 border-ascent-success bg-ascent-success-tint px-4 py-3 text-sm leading-6 text-ascent-ink">
            <Trophy
              size={18}
              className="mt-0.5 shrink-0 text-ascent-success"
              aria-hidden="true"
            />
            <p>
              <strong className="font-semibold">Selected for the Finals</strong>{" "}
              · Sunday 20 December 2026, Lecture Hall 3, IIT Bombay. Details are
              in your email.
            </p>
          </div>
        ) : summary.standing === "reserve" ? (
          <div className="mt-6 flex gap-3 rounded-r-control border-l-2 border-ascent-brand bg-ascent-brand-tint px-4 py-3 text-sm leading-6 text-ascent-ink">
            <Users
              size={18}
              className="mt-0.5 shrink-0 text-ascent-brand"
              aria-hidden="true"
            />
            <p>
              <strong className="font-semibold">
                On the Finals reserve list.
              </strong>{" "}
              If a place opens, it is offered in ranking order.
            </p>
          </div>
        ) : null}

        <dl className="mt-6 grid grid-cols-2 gap-4 border-y border-ascent-border py-5 sm:grid-cols-3">
          {facts.map(([term, value]) => (
            <div
              key={term}
              className={term === "Team" ? "col-span-2 sm:col-span-3" : ""}
            >
              <dt className={label}>{term}</dt>
              <dd
                className={`mt-1 text-sm font-semibold text-ascent-ink ${term === "Score" || term === "Checks" ? "font-mono" : ""} ${term === "Team" ? "break-words" : ""}`}
              >
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    );
  },
);

export default Round2Result;

/** Session note and sign-out, for when no certificate card (which has its own) is shown. */
export function SessionFooter({
  busy,
  onSignOut,
}: {
  busy: boolean;
  onSignOut: () => void;
}) {
  return (
    <div className="mt-5 flex flex-col gap-2 text-xs leading-5 text-ascent-muted sm:flex-row sm:items-center sm:justify-between">
      <p>This session lasts 30 minutes. Sign out when using a shared device.</p>
      <button
        type="button"
        onClick={onSignOut}
        disabled={busy}
        className="inline-flex min-h-11 items-center self-start rounded-control px-1 text-sm font-medium text-ascent-muted underline underline-offset-4 hover:text-ascent-ink disabled:cursor-wait sm:self-auto"
      >
        {busy ? "Signing out…" : "Sign out"}
      </button>
    </div>
  );
}
