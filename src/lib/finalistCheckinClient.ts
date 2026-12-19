/**
 * Browser side state of the check-in sheet, kept apart from React so its
 * rules can be tested directly:
 * - every change waits in one serial queue and stays visibly unsaved until
 *   the server confirms it;
 * - unsaved changes survive a reload of the tab;
 * - a poll never overwrites a change that is waiting, failed or newer.
 */
import {
  CHECKIN_STEP_LABEL,
  CHECKIN_STEPS,
  FINALS_REQUEST_HEADER,
  type CheckinRole,
  type CheckinMark,
  type CheckinPerson,
  type CheckinRoster,
  type CheckinStep,
  type FinalsViewer,
  type TeeSize,
} from "./finalistCheckin";

export const FINALS_API = "/api/admin-finals";
/** Around any change. After two quiet minutes polls slow down to save reads. */
export const POLL_MS = 5_000;
export const IDLE_POLL_MS = 15_000;
/** The longest a phone relies on "unchanged" answers alone. */
export const FULL_READ_MS = 5 * 60_000;
const ACTIVE_MS = 2 * 60_000;
const REQUEST_TIMEOUT_MS = 10_000;
const RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 15_000];

/**
 * Session storage on purpose: it belongs to one tab, so two open tabs cannot
 * lose or overwrite each other's changes. A duplicated tab may send a change
 * twice, which is safe: marks are sets and adds carry an identifier.
 */
const STORAGE_KEY = "ascent-finals-unsaved";
const KEEP_UNSAVED_MS = 6 * 60 * 60_000;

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
  | { kind: "details"; id: string; tee?: TeeSize | null; name?: string; role?: CheckinRole }
  | { kind: "add"; name: string; role: CheckinRole; tee: TeeSize | null; requestId: string }
  | { kind: "remove"; id: string };

type Op = {
  change: Change;
  label: string;
  /** queued: first try. retrying: failed, tried again by itself. rejected: needs a person. */
  state: "queued" | "retrying" | "rejected";
  error: string;
  /** Once sent, a failed change may still have reached the server. */
  sent: boolean;
  /** When it was made, so a forgotten one is not sent hours later. */
  at: number;
};

type StoredOp = Pick<Op, "change" | "label" | "at"> & { key: string };

function readStored(): StoredOp[] {
  try {
    const entries = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "[]") as StoredOp[];
    return entries.filter(
      (entry) =>
        typeof entry?.key === "string" &&
        typeof entry.label === "string" &&
        ["mark", "details", "add", "remove"].includes(entry.change?.kind) &&
        Date.now() - entry.at < KEEP_UNSAVED_MS,
    );
  } catch {
    return [];
  }
}

function writeStored(ops: ReadonlyMap<string, Op>) {
  try {
    if (!ops.size) return sessionStorage.removeItem(STORAGE_KEY);
    const entries = [...ops].map(([key, { change, label, at }]): StoredOp => ({ key, change, label, at }));
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Private browsing or full storage: the change is still held by this page.
  }
}

/** For the login form: changes waiting on this phone from before a reload. */
export const storedUnsavedCount = () => readStored().length;

export type CellState = "saved" | "saving" | "unsaved";
export type CheckinProblem = { key: string; label: string; error: string; canDiscard: boolean };

export type PendingAdd = {
  key: string;
  name: string;
  role: CheckinRole;
  tee: TeeSize | null;
  refused: boolean;
};

export type CheckinView = {
  /** What to draw: server data with local changes on top. */
  people: CheckinPerson[];
  /** Confirmed by the server only. Use this for counts. */
  confirmed: CheckinPerson[];
  states: Readonly<Record<string, CellState>>;
  adding: PendingAdd[];
  /** People whose removal is on its way. */
  removing: ReadonlySet<string>;
  viewer: FinalsViewer;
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
  private viewer: FinalsViewer;
  private cursor: string | null;
  private fullReadAt = Date.now();

  private restored = false;
  private lastChange = Date.now();
  private lastContact = Date.now();
  private lastError = "";
  /** Bumped by every sign-in, so a late 401 from before it can be ignored. */
  private session = 0;
  private recheckedSession = false;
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

  constructor(initial: CheckinRoster) {
    this.people = new Map(initial.people.map((person) => [person.id, person]));
    this.updatedAt = initial.loadedAt;
    this.viewer = initial.viewer;
    this.cursor = initial.cursor;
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
    this.restore();
    this.schedulePoll();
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
    if (Date.now() - this.lastContact > IDLE_POLL_MS * 2) this.setConnection("checking");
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
    this.session++;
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

  setDetails(id: string, details: { tee?: TeeSize | null; name?: string; role?: CheckinRole }) {
    const person = this.people.get(id);
    if (!person) return;
    const key = detailsKey(id);
    const waiting = this.ops.get(key)?.change;
    const change: Change = {
      ...(waiting?.kind === "details" ? waiting : {}),
      ...details,
      kind: "details",
      id,
    };
    this.enqueue(key, change, `Details of ${change.name ?? person.name}`);
  }

  add(name: string, role: CheckinRole, tee: TeeSize | null) {
    const requestId = randomId();
    this.enqueue(`add:${requestId}`, { kind: "add", name, role, tee, requestId }, `Add ${name}`);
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

  /** Once, and after hydration: the first markup must match the server's. */
  private restore() {
    if (this.restored) return;
    this.restored = true;
    for (const { key, change, label, at } of readStored()) {
      if (this.ops.has(key)) continue;
      this.ops.set(key, { change, label, at, state: "retrying", error: "Sending again.", sent: true });
    }
    this.render();
  }

  private enqueue(key: string, change: Change, label: string) {
    const previous = this.ops.get(key);
    this.lastChange = Date.now();
    // A new object on purpose: the sender compares identity to notice that
    // the change it just delivered has been replaced by a newer one.
    this.ops.set(key, {
      change,
      label,
      state: previous && previous.state !== "queued" ? "retrying" : "queued",
      error: previous?.error ?? "",
      sent: previous?.sent ?? false,
      at: Date.now(),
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
    const { session } = this;
    const reply = await finalsRequest(...requestFor(op.change));
    this.epoch++;
    // This answer may already be older than the list, so the next poll must
    // read it in full rather than hear that nothing changed.
    this.cursor = null;
    this.lastChange = Date.now();
    if (reply) this.lastContact = Date.now();
    const current = this.ops.get(key);
    if (reply && reply.status < 500 && reply.status !== 429) {
      this.failures = 0;
      if (this.connection === "offline") this.connection = "checking";
    }

    if (reply && reply.status < 300) {
      this.applySuccess(op.change, reply.body);
      if (current === op) this.ops.delete(key);
      else if (current) {
        current.state = "queued";
        current.error = "";
      }
    } else if (reply?.status === 401) {
      // Asked before the latest sign-in: simply ask again with the new session.
      if (session === this.session) this.expire();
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
      this.lastError = reply ? "The server could not save it." : "No connection.";
      current.error = this.lastError;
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
    const drained = ![...this.ops.values()].some((waiting) => waiting.state !== "rejected");
    if (drained) void this.poll();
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
    const { epoch, session } = this;
    // A save that commits late can carry an older time than one already seen,
    // which the cursor cannot notice, so the whole list is re-read now and then.
    if (Date.now() - this.fullReadAt >= FULL_READ_MS) this.cursor = null;
    const reply = await finalsRequest(
      "GET",
      undefined,
      this.cursor ? `${FINALS_API}?cursor=${encodeURIComponent(this.cursor)}` : FINALS_API,
    );
    this.polling = false;
    if (session !== this.session) {
      // Asked before the latest sign-in: the answer says nothing about now.
      this.pollAgain = false;
      void this.poll();
      return;
    }
    if (this.expired) return;

    let delay: number | undefined;
    if (reply?.status === 401) {
      // An administrator's session is checked over the network and can be
      // refused by a passing fault, so ask once more before signing them out.
      if (this.viewer.via === "admin" && !this.recheckedSession) {
        this.recheckedSession = true;
        delay = 1_000;
      } else this.expire();
    } else if (
      reply?.status === 200 &&
      (reply.body.unchanged === true || Array.isArray(reply.body.people))
    ) {
      this.connection = "live";
      this.lastContact = Date.now();
      this.recheckedSession = false;
      this.viewer = reply.body.viewer as FinalsViewer;
      if (epoch === this.epoch) {
        if (reply.body.unchanged !== true) this.applyRoster(reply.body as unknown as CheckinRoster);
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

  private applyRoster(roster: CheckinRoster) {
    const before = JSON.stringify([...this.people.values()]);
    this.people = new Map(roster.people.map((person) => [person.id, person]));
    this.cursor = roster.cursor;
    this.fullReadAt = Date.now();
    if (JSON.stringify([...this.people.values()]) !== before) this.lastChange = Date.now();
  }

  private schedulePoll(delay?: number) {
    this.clearPollTimer();
    if (!this.running || !this.visible || this.expired) return;
    const usual = Date.now() - this.lastChange < ACTIVE_MS ? POLL_MS : IDLE_POLL_MS;
    this.pollTimer = setTimeout(() => void this.poll(), delay ?? usual);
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
    const adding: PendingAdd[] = [];
    const removing = new Set<string>();
    // While nothing gets through, a change that has not been tried yet is
    // just as unsaved as the one that failed.
    const blocked = this.expired || this.failures > 0 || this.connection === "offline";
    for (const [key, op] of this.ops) {
      const failed = blocked || op.state !== "queued";
      const refused = op.state === "rejected";
      if (op.change.kind === "add") {
        adding.push({ key, name: op.change.name, role: op.change.role, tee: op.change.tee, refused });
      }
      if (op.change.kind === "remove" && !refused) removing.add(op.change.id);
      states[key] = failed ? "unsaved" : "saving";
      if (failed) {
        problems.push({
          key,
          label: op.label,
          error: this.expired ? "Waiting for you to sign in." : op.error || (this.failures > 0 && this.lastError) || "No connection.",
          canDiscard: refused,
        });
      }
    }
    this.view = {
      confirmed,
      people: this.ops.size ? confirmed.map((person) => this.withLocalChanges(person)) : confirmed,
      states,
      adding,
      removing,
      viewer: this.viewer,
      problems,
      unsaved: this.ops.size,
      connection: this.connection,
      updatedAt: this.updatedAt,
      expired: this.expired,
    };
    if (this.restored) writeStored(this.ops);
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
      ? {
          ...person,
          marks,
          tee: details.tee === undefined ? person.tee : details.tee,
          name: details.name ?? person.name,
          role: details.role ?? person.role,
        }
      : { ...person, marks };
  }
}
