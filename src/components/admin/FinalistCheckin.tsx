"use client";

import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import TicketScanner from "@/components/admin/TicketScanner";
import FinalsSignIn, { FINALS_SESSION_API } from "@/components/admin/FinalsSignIn";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import {
  CHECKIN_NAME_MAX,
  type CheckinRole,
  CHECKIN_STEP_LABEL,
  CHECKIN_ROLES,
  CHECKIN_ROLE_LABEL,
  CHECKIN_STEPS,
  istTime,
  stepCounts,
  TEE_SIZES,
  teeCounts,
  type CheckinPerson,
  type CheckinRoster,
  type CheckinStep,
  type TeeSize,
} from "@/lib/finalistCheckin";
import {
  CheckinStore,
  detailsKey,
  finalsRequest,
  markKey,
  storedUnsavedCount,
  type CellState,
} from "@/lib/finalistCheckinClient";

/** One column template for the header and every row. Below `md` a person is a block. */
// Two step columns, matching CHECKIN_STEPS. Tailwind needs the class names
// whole, so the count cannot be interpolated -- changing the steps means
// changing the 2s here too.
const COLUMNS =
  "grid grid-cols-2 gap-x-1 md:grid-cols-[2.25rem_minmax(0,1fr)_4.5rem_repeat(2,5.25rem)] md:gap-x-0";
const STEP_HEADING = "font-mono text-[0.625rem] font-semibold uppercase tracking-tight sm:text-[0.6875rem] sm:tracking-[0.06em]";
const SMALL_BUTTON = "min-h-11 px-3 text-sm font-semibold underline underline-offset-4";

export default function FinalistCheckin({ initial }: { initial: CheckinRoster | null }) {
  const [roster, setRoster] = useState(initial);
  const [loadFailed, setLoadFailed] = useState(false);
  const [waiting, setWaiting] = useState(0);

  async function load(reportFailure: boolean) {
    const reply = await finalsRequest("GET");
    if (reply?.status === 200) setRoster(reply.body as unknown as CheckinRoster);
    else setLoadFailed(reportFailure);
  }

  // A link opened from another site arrives without the strict cookie, so a
  // signed-in phone would see the form. Ask once from this page before that.
  useEffect(() => {
    if (initial) return;
    setWaiting(storedUnsavedCount());
    void load(false);
  }, [initial]);

  return (
    <div className="min-h-screen bg-ascent-surface text-ascent-ink">
      {roster ? (
        <CheckinSheet roster={roster} />
      ) : (
        <main className="mx-auto max-w-md px-4 py-10 sm:py-16">
          <SheetTitle />
          <p className="mb-8 mt-3 text-sm leading-6 text-ascent-muted">
            For the organizing team. This phone stays signed in for the day.
          </p>
          {waiting ? (
            <p role="alert" className="mb-5 text-sm font-semibold text-ascent-danger">
              {waiting} not saved yet. Sign in to send {waiting === 1 ? "it" : "them"}.
            </p>
          ) : null}
          {loadFailed ? (
            <p role="alert" className="mb-5 text-sm text-ascent-danger">
              The list could not be loaded. Try again.
            </p>
          ) : null}
          <FinalsSignIn onSignedIn={() => load(true)} />
          <p className="mt-6 text-sm text-ascent-muted">
            Administrators can also{" "}
            <a href="/admin-page-login" className="font-semibold text-ascent-brand underline underline-offset-4">
              use their own account
            </a>
            , then return here.
          </p>
        </main>
      )}
    </div>
  );
}

function SheetTitle() {
  return (
    <div>
      <p className="font-display text-sm font-medium uppercase tracking-[0.25em] text-ascent-gold-ink">
        Ascent ’26 · The Final
      </p>
      <h1 className="mt-1 font-display text-4xl font-semibold tracking-tight sm:text-5xl">Finalist check-in</h1>
    </div>
  );
}

export function CheckinSheet({
  roster,
  // The scanner opens first: on the day this page is a door tool, and the
  // sheet is what you fall back to when a ticket will not read. Overridable so
  // a test can render the list without driving the tabs.
  initialTab = "scan",
}: {
  roster: CheckinRoster;
  initialTab?: "scan" | "list";
}) {
  const [store] = useState(() => new CheckinStore(roster));
  const [tab, setTab] = useState<"scan" | "list">(initialTab);
  const view = useSyncExternalStore(store.subscribe, store.getView, store.getView);
  const counts = stepCounts(view.confirmed);
  const total = view.confirmed.length;

  useEffect(() => {
    const visibility = () => (document.hidden ? store.hide() : store.wake());
    const wake = () => store.wake();
    const offline = () => store.offline();
    store.start();
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("focus", wake);
    window.addEventListener("online", wake);
    window.addEventListener("offline", offline);
    return () => {
      store.stop();
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("focus", wake);
      window.removeEventListener("online", wake);
      window.removeEventListener("offline", offline);
    };
  }, [store]);

  const hasUnsaved = view.unsaved > 0;
  useEffect(() => {
    if (!hasUnsaved) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [hasUnsaved]);

  return (
    <>
      <header className="border-b border-ascent-border">
        <div className="mx-auto flex min-h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <p role="status" className="flex min-w-0 items-center gap-2 font-mono text-xs">
            <span
              aria-hidden="true"
              className={cn(
                "h-2 w-2 shrink-0 rounded-full",
                view.connection === "live" ? "bg-ascent-success" : "bg-ascent-danger",
              )}
            />
            {view.connection === "live"
              ? `Live · updated ${istTime(view.updatedAt)}`
              : view.connection === "checking"
                ? "Checking connection…"
                : "Not connected"}
          </p>
          <div className="flex shrink-0 items-center gap-3">
            <span className="hidden text-xs text-ascent-muted sm:inline">{view.viewer.email}</span>
            {view.viewer.via === "admin" ? (
              <a href="/admin" className="inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">
                Admin
              </a>
            ) : (
              <LockButton disabled={hasUnsaved} />
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pb-12 pt-8 sm:px-6 sm:pt-12">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <SheetTitle />
          <p className="font-display text-lg leading-snug text-ascent-muted sm:text-right">
            Sunday 20 December
            <br />
            Lecture Hall 3, IIT Bombay
          </p>
        </div>

        <div role="tablist" aria-label="Check-in view" className="mt-7 flex gap-2">
          {(["scan", "list"] as const).map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={tab === name}
              onClick={() => setTab(name)}
              className={cn(
                "min-h-12 flex-1 rounded-lg border-2 text-base font-semibold",
                tab === name
                  ? "border-ascent-ink bg-ascent-ink text-ascent-on-brand"
                  : "border-ascent-border-strong text-ascent-ink",
              )}
            >
              {name === "scan" ? "Scan tickets" : "Full list"}
            </button>
          ))}
        </div>

        {tab === "scan" ? (
          <div className="mt-2">
            <TicketScanner />
          </div>
        ) : total === 0 ? (
          <p className="mt-10 border-t-2 border-ascent-ink pt-6 font-display text-xl">
            The finalist list has not been loaded yet. It will appear here by itself once it is.
          </p>
        ) : (
          <>
            <div className={cn(COLUMNS, "sticky top-0 z-10 mt-8 items-end border-b-[3px] border-ascent-ink bg-ascent-surface pb-2 pt-3")}>
              <span className={cn(STEP_HEADING, "hidden text-ascent-muted md:block")}>#</span>
              <span className={cn(STEP_HEADING, "hidden normal-case text-ascent-muted md:block")}>Name</span>
              <span className={cn(STEP_HEADING, "hidden text-center text-ascent-muted md:block")}>Tee</span>
              {CHECKIN_STEPS.map((step) => (
                <div key={step} className="min-w-0 text-center">
                  <p className={cn(STEP_HEADING, "text-ascent-muted")}>{CHECKIN_STEP_LABEL[step]}</p>
                  <p className="font-mono text-xs tabular-nums">
                    <strong>{counts[step]}</strong>
                    <span className="text-ascent-muted"> of {total}</span>
                  </p>
                </div>
              ))}
              {view.connection === "offline" && !view.expired ? (
                <p className="col-span-full mt-1 bg-ascent-danger-tint py-1 text-center text-xs font-semibold text-ascent-danger">
                  Not connected · new marks are not saved yet
                </p>
              ) : null}
            </div>
            <ul aria-label="Finalists">
              {view.people.map((person) => (
                <PersonRow
                  key={person.id}
                  person={person}
                  states={view.states}
                  removing={view.removing.has(person.id)}
                  store={store}
                />
              ))}
              {view.adding.map((entry) => (
                <li key={entry.key} className="border-b border-dashed border-ascent-border-strong py-3 font-display text-lg italic text-ascent-muted">
                  {entry.refused ? `${entry.name} was not added` : `Adding ${entry.name}, not saved yet`}
                </li>
              ))}
            </ul>
            <div className="flex flex-col gap-2 py-5 sm:flex-row sm:items-baseline sm:justify-between">
              <p className="font-display text-base text-ascent-muted">
                Tee sizes ·{" "}
                <span className="font-mono text-sm text-ascent-ink">
                  {teeCounts(view.confirmed).map(({ label, count }) => `${label} ${count}`).join(" · ")}
                </span>
              </p>
              <p className="font-display text-base text-ascent-muted">Tick each box as it happens</p>
            </div>
            <AddPerson store={store} />
          </>
        )}
      </main>

      {view.expired || view.problems.length ? (
        <section
          aria-label="Unsaved changes"
          className="sticky bottom-0 z-20 max-h-[80vh] overflow-y-auto border-t-4 border-ascent-danger bg-ascent-danger-tint shadow-lg"
        >
          <div className="mx-auto max-w-5xl px-4 py-3 sm:px-6">
            <div className="flex items-center justify-between gap-3">
              <p role="alert" className="text-sm font-semibold text-ascent-danger">
                {view.expired
                  ? "Your session has ended. Sign in again."
                  : `${view.unsaved} not saved yet.`}
              </p>
              {view.expired ? null : (
                <Button className="min-h-11 shrink-0" onClick={() => store.retryNow()}>
                  Retry now
                </Button>
              )}
            </div>
            {view.expired && view.problems.length ? (
              <p className="mt-1 text-sm">These are not saved. They will be sent after you sign in:</p>
            ) : null}
            <ul className={cn("overflow-y-auto", view.expired ? "max-h-28" : "max-h-32")}>
              {view.problems.map((problem) => (
                <li key={problem.key} className="flex items-center justify-between gap-3 py-1 text-sm">
                  <span className="min-w-0 break-words">
                    <strong>{problem.label}</strong>: {problem.error}
                  </span>
                  {problem.canDiscard ? (
                    <button type="button" className={cn(SMALL_BUTTON, "shrink-0")} onClick={() => store.discard(problem.key)}>
                      Discard
                      <span className="sr-only">: {problem.label}</span>
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
            {view.expired ? (
              <div className="mt-3 max-w-md pb-2">
                <FinalsSignIn onSignedIn={() => store.resume()} />
                {view.viewer.via === "admin" ? (
                  <a href="/admin-page-login" target="_blank" rel="noreferrer" className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-4">
                    Or sign in as an administrator in a new tab
                  </a>
                ) : null}
              </div>
            ) : null}
          </div>
        </section>
      ) : null}
    </>
  );
}

function LockButton({ disabled }: { disabled: boolean }) {
  const [failed, setFailed] = useState(false);
  async function lock() {
    const reply = await finalsRequest("DELETE", {}, FINALS_SESSION_API);
    if (reply?.status === 200) window.location.reload();
    else setFailed(true);
  }
  return (
    <Button variant="secondary" className="min-h-11" disabled={disabled} onClick={lock}>
      {failed ? "Lock failed, retry" : "Lock"}
    </Button>
  );
}

function PersonRow({
  person,
  states,
  removing,
  store,
}: {
  person: CheckinPerson;
  states: Readonly<Record<string, CellState>>;
  removing: boolean;
  store: CheckinStore;
}) {
  const [clearing, setClearing] = useState<CheckinStep | null>(null);
  const [editing, setEditing] = useState(false);
  const detailsState = states[detailsKey(person.id)] ?? "saved";
  // Someone else may clear the mark while the question is open. It must then
  // be forgotten, not come back by itself when the box is ticked again.
  const asking = clearing && person.marks[clearing] ? clearing : null;
  useEffect(() => {
    if (clearing && !asking) setClearing(null);
  }, [clearing, asking]);

  function closeQuestion(step: CheckinStep) {
    setClearing(null);
    document.getElementById(`${person.id}-${step}`)?.focus();
  }

  return (
    <li
      className={cn(
        "scroll-mb-40 scroll-mt-24 border-b border-ascent-border-strong py-2 odd:bg-ascent-surface even:bg-ascent-surface-subtle/60 md:py-0",
        removing && "opacity-50",
      )}
    >
      <div className={cn(COLUMNS, "items-center")}>
        <div className="col-span-2 flex min-w-0 items-center gap-3 md:contents">
          <span className="font-mono text-xs text-ascent-muted">{person.id}</span>
          <div className="min-w-0 flex-1 font-display text-xl font-medium leading-tight md:py-1">
            <span className="break-words">{person.name}</span>
            {/* Attendees are the exception on this list, so only they are
                labelled: tagging all thirty finalists would be noise. */}
            {person.role === "attendee" ? (
              <span className="ml-2 whitespace-nowrap rounded bg-ascent-surface-strong px-1.5 py-0.5 align-middle font-sans text-[0.6875rem] font-semibold uppercase tracking-[0.06em] text-ascent-muted">
                {CHECKIN_ROLE_LABEL.attendee}
              </span>
            ) : null}
            {person.tentative ? <em className="ml-2 text-base font-normal text-ascent-gold-ink">tentative</em> : null}
            {removing ? <em className="ml-2 text-base font-normal">removing, not saved yet</em> : null}
            {person.added && !removing ? (
              <button
                type="button"
                className="ml-1 min-h-11 px-2 font-sans text-xs font-semibold text-ascent-muted underline underline-offset-4"
                aria-expanded={editing}
                onClick={() => setEditing(!editing)}
              >
                Edit<span className="sr-only"> {person.name}</span>
              </button>
            ) : null}
          </div>
          <TeeSelect
            label={`Tee size, ${person.name}`}
            value={person.tee}
            onChange={(tee) => store.setDetails(person.id, { tee })}
            className={cn(
              "shrink-0 md:w-full",
              detailsState === "saved" && "border-transparent",
              detailsState === "saving" && "border-dashed border-ascent-ink",
              detailsState === "unsaved" && "border-2 border-ascent-danger text-ascent-danger",
            )}
            invalid={detailsState === "unsaved"}
          />
        </div>
        {CHECKIN_STEPS.map((step) => (
          <MarkBox
            key={step}
            person={person}
            step={step}
            state={states[markKey(person.id, step)] ?? "saved"}
            onPress={() => {
              if (person.marks[step]) setClearing(step);
              else {
                setClearing(null);
                store.setMark(person.id, step, true);
              }
            }}
          />
        ))}
      </div>
      {asking ? (
        <div role="group" aria-label="Confirm clearing a mark" className="flex flex-wrap items-center justify-end gap-x-2 py-1 text-sm">
          <span>
            Clear <strong>{CHECKIN_STEP_LABEL[asking]}</strong> for {person.name}?
          </span>
          <Button variant="secondary" className="min-h-11" autoFocus onClick={() => closeQuestion(asking)}>
            Keep it
          </Button>
          <Button
            className="min-h-11"
            onClick={() => {
              store.setMark(person.id, asking, false);
              closeQuestion(asking);
            }}
          >
            Clear mark
          </Button>
        </div>
      ) : null}
      {editing ? <EditPerson person={person} store={store} onClose={() => setEditing(false)} /> : null}
    </li>
  );
}

function markNote(person: CheckinPerson, step: CheckinStep, state: CellState) {
  if (state === "saving") return "Saving";
  if (state === "unsaved") return "Not saved";
  const mark = person.marks[step];
  if (!mark) return "";
  const time = istTime(mark.at);
  return `Marked by ${mark.by}${time ? ` at ${time} IST` : ""}`;
}

function MarkBox({
  person,
  step,
  state,
  onPress,
}: {
  person: CheckinPerson;
  step: CheckinStep;
  state: CellState;
  onPress: () => void;
}) {
  const checked = Boolean(person.marks[step]);
  const note = markNote(person, step, state);
  const id = `${person.id}-${step}`;
  return (
    <div className="min-w-0">
      <button
        id={id}
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label={`${CHECKIN_STEP_LABEL[step]}, ${person.name}`}
        aria-describedby={note ? `${id}-note` : undefined}
        title={note || undefined}
        onClick={onPress}
        className="flex min-h-[3.25rem] w-full scroll-mb-40 scroll-mt-24 touch-manipulation flex-col items-center justify-center gap-1 rounded-control md:min-h-11"
      >
        <span
          aria-hidden="true"
          className={cn(
            "flex h-7 w-7 items-center justify-center rounded-md border-[1.5px] text-base font-bold leading-none md:h-6 md:w-6",
            state === "unsaved"
              ? "border-2 border-ascent-danger bg-ascent-danger-tint text-ascent-danger"
              : state === "saving"
                ? "border-dashed border-ascent-ink bg-ascent-surface text-ascent-muted"
                : checked
                  ? "border-ascent-ink bg-ascent-ink text-ascent-on-brand"
                  : "border-ascent-ink bg-ascent-surface",
          )}
        >
          {state === "unsaved" ? "!" : checked ? "✓" : ""}
        </span>
        <span aria-hidden="true" className={cn("text-[0.6875rem] leading-none md:hidden", state === "unsaved" ? "font-semibold text-ascent-danger" : "text-ascent-muted")}>
          {state === "unsaved" ? "Not saved" : CHECKIN_STEP_LABEL[step]}
        </span>
      </button>
      {note ? (
        <span id={`${id}-note`} className="sr-only">
          {note}
        </span>
      ) : null}
    </div>
  );
}

function TeeSelect({
  label,
  value,
  onChange,
  className,
  invalid,
}: {
  label: string;
  value: TeeSize | null;
  onChange: (tee: TeeSize | null) => void;
  className?: string;
  invalid?: boolean;
}) {
  return (
    <select
      aria-label={label}
      aria-invalid={invalid || undefined}
      value={value ?? ""}
      onChange={(event) => onChange((event.target.value || null) as TeeSize | null)}
      className={cn(
        "min-h-11 w-16 cursor-pointer appearance-none rounded-control border bg-transparent text-center font-mono [text-align-last:center] hover:border-ascent-border-strong",
        value === null ? "text-2xl font-bold" : "text-base md:text-sm",
        className,
      )}
    >
      <option value="" aria-label="Not given">
        ·
      </option>
      {TEE_SIZES.map((size) => (
        <option key={size}>{size}</option>
      ))}
    </select>
  );
}

function EditPerson({
  person,
  store,
  onClose,
}: {
  person: CheckinPerson;
  store: CheckinStore;
  onClose: () => void;
}) {
  const [name, setName] = useState(person.name);
  const [removing, setRemoving] = useState(false);
  const marked = Object.keys(person.marks).length > 0;

  function save(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    if (name.trim() !== person.name) store.setDetails(person.id, { name: name.trim() });
    onClose();
  }

  return (
    <form onSubmit={save} className="flex flex-wrap items-center gap-2 py-2">
      <input
        aria-label={`Name of person ${person.id}`}
        className="ascent-field-control ascent-input min-h-11 min-w-0 flex-1 basis-48 text-base"
        value={name}
        maxLength={CHECKIN_NAME_MAX}
        onChange={(event) => setName(event.target.value)}
      />
      <Button type="submit" className="min-h-11">
        Save name
      </Button>
      {marked ? (
        <span className="text-sm text-ascent-muted">Clear the marks to remove this person.</span>
      ) : (
        <button
          type="button"
          className={cn(SMALL_BUTTON, "text-ascent-danger disabled:opacity-50")}
          disabled={removing}
          onClick={() => setRemoving(true)}
        >
          Remove
        </button>
      )}
      <button type="button" className={SMALL_BUTTON} onClick={onClose}>
        Cancel
      </button>
      {/* On its own line, so a double tap on Remove cannot also confirm it. */}
      {removing && !marked ? (
        <div role="group" aria-label="Confirm removing a person" className="flex basis-full flex-wrap items-center justify-end gap-2 text-sm">
          <span>
            Remove <strong>{person.name}</strong> from the list?
          </span>
          <Button variant="secondary" className="min-h-11" onClick={() => setRemoving(false)}>
            Keep
          </Button>
          <Button
            className="min-h-11"
            onClick={() => {
              store.remove(person.id);
              onClose();
            }}
          >
            Yes, remove
          </Button>
        </div>
      ) : null}
    </form>
  );
}

function AddPerson({ store }: { store: CheckinStore }) {
  const [name, setName] = useState("");
  const [role, setRole] = useState<CheckinRole>("attendee");
  const [tee, setTee] = useState<TeeSize | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    store.add(name.trim(), role, tee);
    setName("");
    // Someone turning up unlisted on the day is almost always an attendee, and
    // the next one usually is too, so the choice stays where it was left.
    setTee(null);
  }

  return (
    <form onSubmit={submit} className="border-t border-ascent-border pt-5">
      <h2 className="font-display text-xl font-semibold">Add a person</h2>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          aria-label="Name of the new person"
          placeholder="Full name"
          autoComplete="off"
          required
          className="ascent-field-control ascent-input min-h-11 min-w-0 flex-1 basis-56 text-base"
          value={name}
          maxLength={CHECKIN_NAME_MAX}
          onChange={(event) => setName(event.target.value)}
        />
        <RoleSelect label="Role of the new person" value={role} onChange={setRole} />
        <span aria-hidden="true" className="text-sm text-ascent-muted">
          Tee
        </span>
        <TeeSelect label="Tee size of the new person" value={tee} onChange={setTee} className="border-ascent-border-strong" />
        <Button type="submit" className="min-h-11">
          Add
        </Button>
      </div>
    </form>
  );
}

function RoleSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: CheckinRole;
  onChange: (role: CheckinRole) => void;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value as CheckinRole)}
      className="ascent-field-control ascent-input min-h-11 border-ascent-border-strong text-base"
    >
      {CHECKIN_ROLES.map((role) => (
        <option key={role} value={role}>
          {CHECKIN_ROLE_LABEL[role]}
        </option>
      ))}
    </select>
  );
}
