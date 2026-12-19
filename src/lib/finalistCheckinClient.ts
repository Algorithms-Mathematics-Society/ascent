/**
 * Browser side state of the check-in sheet, kept apart from React so its
 * rules can be tested directly:
 * - every change waits in one serial queue and stays visibly unsaved until
 *   the server confirms it;
 * - a poll never overwrites a change that is waiting, failed or newer.
 */
import {
  CHECKIN_STEP_LABEL,
  CHECKIN_STEPS,
  FINALS_REQUEST_HEADER,
  type CheckinMark,
  type CheckinPerson,
  type CheckinRoster,
  type CheckinStep,
  type TeeSize,
} from "./finalistCheckin";

export const FINALS_API = "/api/admin-finals";
export const POLL_MS = 5_000;
const REQUEST_TIMEOUT_MS = 10_000;
const RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 15_000];

type Reply = { status: number; body: Record<string, unknown> };

/**
 * null means "no answer from our server": offline, timed out, or a page from
 * something in between such as a wifi sign-in screen. Nothing else may be
 * read as success.
 */
export async function finalsRequest(
  method: "GET" | "POST" | "PATCH" | "DELETE",
  body?: Record<string, unknown>,
  path = FINALS_API,
): Promise<Reply | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(path, {
      method,
      cache: "no-store",
      credentials: "same-origin",
      signal: controller.signal,
      ...(body
        ? {
            keepalive: true,
            headers: { "Content-Type": "application/json", [FINALS_REQUEST_HEADER]: "1" },
            body: JSON.stringify(body),
          }
        : {}),
    });
    const payload = (await response.json()) as Record<string, unknown> | null;
    if (!payload || payload.success !== response.ok) return null;
    return { status: response.status, body: payload };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

type Change =
  | { kind: "mark"; id: string; step: CheckinStep; value: boolean }
  | { kind: "details"; id: string; tee: TeeSize | null; name?: string }
  | { kind: "add"; name: string; tee: TeeSize | null; requestId: string }
  | { kind: "remove"; id: string };

type Op = {
  change: Change;
  label: string;
  /** queued: first try. retrying: failed, tried again by itself. rejected: needs a person. */
  state: "queued" | "retrying" | "rejected";
  error: string;
  /** Once sent, a failed change may still have reached the server. */
  sent: boolean;
};

export type CellState = "saved" | "saving" | "unsaved";
export type CheckinProblem = { key: string; label: string; error: string; canDiscard: boolean };

export type CheckinView = {
  /** What to draw: server data with local changes on top. */
  people: CheckinPerson[];
  /** Confirmed by the server only. Use this for counts. */
  confirmed: CheckinPerson[];
  states: Readonly<Record<string, CellState>>;
  problems: CheckinProblem[];
  unsaved: number;
  connection: "live" | "checking" | "offline";
  updatedAt: string;
  expired: boolean;
};

export const markKey = (id: string, step: CheckinStep) => `mark:${id}:${step}`;
export const detailsKey = (id: string) => `details:${id}`;

function requestFor(change: Change): ["PATCH" | "POST" | "DELETE", Record<string, unknown>] {
  const { kind, ...fields } = change;
  if (kind === "add") return ["POST", fields];
  if (kind === "remove") return ["DELETE", fields];
  return ["PATCH", { action: kind, ...fields }];
}

function randomId() {
  // crypto.randomUUID is missing on plain http, for example a LAN preview.
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export class CheckinStore {
  private people: Map<string, CheckinPerson>;
  private readonly ops = new Map<string, Op>();
  private readonly listeners = new Set<() => void>();
  private view!: CheckinView;

  private connection: CheckinView["connection"] = "live";
  private updatedAt: string;
  private expired = false;

  private running = false;
  private visible = true;
  private pumping = false;
  private polling = false;
  private pollAgain = false;
  /** Bumped when any change finishes, so older poll answers can be recognised. */
  private epoch = 0;
  private failures = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(initial: Pick<CheckinRoster, "people" | "loadedAt">) {
    this.people = new Map(initial.people.map((person) => [person.id, person]));
    this.updatedAt = initial.loadedAt;
    this.render();
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getView = () => this.view;

  start() {
    this.running = true;
    this.schedulePoll(POLL_MS);
    void this.pump();
  }

  stop() {
    this.running = false;
    this.clearPollTimer();
    this.clearRetryTimer();
  }

  /** The tab is back, or the network is: find out where things stand at once. */
  wake() {
    this.visible = true;
    if (!this.running) return;
    if (this.expired) {
      // Someone may have signed in again in another tab.
      void finalsRequest("GET").then((reply) => {
        if (reply?.status === 200 && this.expired) this.resume();
      });
      return;
    }
    if (Date.now() - Date.parse(this.updatedAt) > POLL_MS * 2) this.setConnection("checking");
    this.sendNow();
    void this.poll();
  }

  hide() {
    this.visible = false;
    this.clearPollTimer();
  }

  offline() {
    this.setConnection("offline");
  }

  /** After signing in again: unsaved changes are sent straight away. */
  resume() {
    this.expired = false;
    this.connection = "checking";
    this.sendNow();
    void this.poll();
  }

  setMark(id: string, step: CheckinStep, value: boolean) {
    const person = this.people.get(id);
    if (!person) return;
    const key = markKey(id, step);
    const waiting = this.ops.get(key);
    if (waiting ? !waiting.sent && Boolean(person.marks[step]) === value : Boolean(person.marks[step]) === value) {
      // Back to what the server already has, and nothing was ever sent.
      this.ops.delete(key);
      this.render();
      return;
    }
    this.enqueue(
      key,
      { kind: "mark", id, step, value },
      `${value ? "" : "Clear "}${CHECKIN_STEP_LABEL[step]} for ${person.name}`,
    );
  }

  setDetails(id: string, tee: TeeSize | null, name?: string) {
    const person = this.people.get(id);
    if (!person) return;
    const key = detailsKey(id);
    const waiting = this.ops.get(key)?.change;
    const waitingName = waiting?.kind === "details" ? waiting.name : undefined;
    const nextName = name ?? waitingName;
    this.enqueue(
      key,
      { kind: "details", id, tee, ...(nextName === undefined ? {} : { name: nextName }) },
      `Details of ${nextName ?? person.name}`,
    );
  }

  add(name: string, tee: TeeSize | null) {
    const requestId = randomId();
    this.enqueue(`add:${requestId}`, { kind: "add", name, tee, requestId }, `Add ${name}`);
  }

  remove(id: string) {
    const person = this.people.get(id);
    if (person) this.enqueue(`remove:${id}`, { kind: "remove", id }, `Remove ${person.name}`);
  }

  /** The Retry button: also tries again what the server refused. */
  retryNow() {
    for (const op of this.ops.values()) if (op.state === "rejected") op.state = "retrying";
    this.sendNow();
  }

  discard(key: string) {
    if (this.ops.get(key)?.state !== "rejected") return;
    this.ops.delete(key);
    this.render();
    void this.poll();
  }

  private sendNow() {
    this.clearRetryTimer();
    this.failures = 0;
    this.render();
    void this.pump();
  }

  private enqueue(key: string, change: Change, label: string) {
    const previous = this.ops.get(key);
    // A new object on purpose: the sender compares identity to notice that
    // the change it just delivered has been replaced by a newer one.
    this.ops.set(key, {
      change,
      label,
      state: previous && previous.state !== "queued" ? "retrying" : "queued",
      error: previous?.error ?? "",
      sent: previous?.sent ?? false,
    });
    this.render();
    void this.pump();
  }

  private async pump() {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.running && !this.expired && !this.retryTimer) {
        const next = [...this.ops].find(([, op]) => op.state !== "rejected");
        if (!next) break;
        await this.send(...next);
      }
    } finally {
      this.pumping = false;
    }
  }

  private async send(key: string, op: Op) {
    op.sent = true;
    const reply = await finalsRequest(...requestFor(op.change));
    this.epoch++;
    const current = this.ops.get(key);

    if (reply && reply.status < 300) {
      this.failures = 0;
      this.applySuccess(op.change, reply.body);
      if (current === op) this.ops.delete(key);
      else if (current) {
        current.state = "queued";
        current.error = "";
      }
    } else if (reply?.status === 401) {
      this.expire();
    } else if (op.change.kind === "remove" && reply?.status === 404) {
      this.people.delete(op.change.id);
      this.ops.delete(key);
    } else if (reply && reply.status < 500 && reply.status !== 429) {
      // Refused for good. A newer change to the same cell still gets its turn.
      if (current === op) {
        op.state = "rejected";
        op.error = String(reply.body.error || "This change was not accepted.");
      }
    } else if (current) {
      current.state = "retrying";
      current.error = reply ? "The server could not save it." : "No connection.";
      // To the back of the queue, so one bad change cannot hold up the rest.
      this.ops.delete(key);
      this.ops.set(key, current);
      if (!reply) this.connection = "offline";
      const delay = RETRY_DELAYS_MS[Math.min(this.failures++, RETRY_DELAYS_MS.length - 1)];
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        void this.pump();
      }, delay);
    }
    this.render();
  }

  private applySuccess(change: Change, body: Record<string, unknown>) {
    if (change.kind === "remove") this.people.delete(change.id);
    const person = body.person as CheckinPerson | undefined;
    if (person) this.people.set(person.id, person);
  }

  async poll() {
    if (!this.running || this.expired) return;
    if (this.polling) {
      this.pollAgain = true;
      return;
    }
    this.clearPollTimer();
    this.polling = true;
    const epoch = this.epoch;
    const reply = await finalsRequest("GET");
    this.polling = false;
    let delay = POLL_MS;

    if (reply?.status === 401) {
      this.expire();
    } else if (reply?.status === 200 && Array.isArray(reply.body.people)) {
      this.connection = "live";
      if (epoch === this.epoch) {
        this.people = new Map(
          (reply.body.people as CheckinPerson[]).map((person) => [person.id, person]),
        );
        this.updatedAt = String(reply.body.loadedAt);
      } else {
        // A change finished while this answer was on its way, so it may be
        // older than what is on screen. Drop it and ask again soon.
        delay = 1_000;
      }
      if (this.retryTimer) {
        this.clearRetryTimer();
        void this.pump();
      }
    } else {
      this.connection = "offline";
    }
    this.render();
    if (this.pollAgain) {
      this.pollAgain = false;
      void this.poll();
    } else this.schedulePoll(delay);
  }

  private schedulePoll(delay: number) {
    this.clearPollTimer();
    if (!this.running || !this.visible || this.expired) return;
    this.pollTimer = setTimeout(() => void this.poll(), delay);
  }

  private expire() {
    this.expired = true;
    this.connection = "offline";
    this.pollAgain = false;
    this.clearPollTimer();
    this.clearRetryTimer();
  }

  private setConnection(connection: CheckinView["connection"]) {
    this.connection = connection;
    this.render();
  }

  private clearPollTimer() {
    if (this.pollTimer) clearTimeout(this.pollTimer);
    this.pollTimer = null;
  }

  private clearRetryTimer() {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  private render() {
    const confirmed = [...this.people.values()].sort((left, right) => left.number - right.number);
    const states: Record<string, CellState> = {};
    const problems: CheckinProblem[] = [];
    for (const [key, op] of this.ops) {
      const failed = this.expired || op.state !== "queued";
      states[key] = failed ? "unsaved" : "saving";
      if (failed) {
        problems.push({
          key,
          label: op.label,
          error: this.expired ? "Waiting for you to sign in." : op.error,
          canDiscard: op.state === "rejected",
        });
      }
    }
    this.view = {
      confirmed,
      people: this.ops.size ? confirmed.map((person) => this.withLocalChanges(person)) : confirmed,
      states,
      problems,
      unsaved: this.ops.size,
      connection: this.connection,
      updatedAt: this.updatedAt,
      expired: this.expired,
    };
    for (const listener of this.listeners) listener();
  }

  private withLocalChanges(person: CheckinPerson): CheckinPerson {
    const marks = { ...person.marks };
    for (const step of CHECKIN_STEPS) {
      const change = this.ops.get(markKey(person.id, step))?.change;
      if (change?.kind !== "mark") continue;
      if (change.value) marks[step] ??= { at: null, by: "" } satisfies CheckinMark;
      else delete marks[step];
    }
    const details = this.ops.get(detailsKey(person.id))?.change;
    return details?.kind === "details"
      ? { ...person, marks, tee: details.tee, name: details.name ?? person.name }
      : { ...person, marks };
  }
}
