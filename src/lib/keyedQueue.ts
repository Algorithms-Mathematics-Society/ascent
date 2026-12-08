type QueueEntry = { tail: Promise<void>; pending: number };

export type QueuedResult<T> = { busy: true } | { busy: false; value: T };

/** Bound local contention; the queued operation must still enforce its distributed limits. */
export class BoundedKeyedQueue {
  private readonly entries = new Map<string, QueueEntry>();

  constructor(private readonly maxKeys: number, private readonly maxPendingPerKey: number) {
    if (!Number.isSafeInteger(maxKeys) || maxKeys < 1 || !Number.isSafeInteger(maxPendingPerKey) || maxPendingPerKey < 1) {
      throw new Error("Queue limits must be positive integers.");
    }
  }

  run<T>(key: string, operation: () => Promise<T>): Promise<QueuedResult<T>> {
    let entry = this.entries.get(key);
    if (!entry) {
      if (this.entries.size >= this.maxKeys) return Promise.resolve({ busy: true });
      entry = { tail: Promise.resolve(), pending: 0 };
      this.entries.set(key, entry);
    }
    if (entry.pending >= this.maxPendingPerKey) return Promise.resolve({ busy: true });
    entry.pending++;
    const current = entry;
    const result = current.tail.then(async (): Promise<QueuedResult<T>> => {
      try {
        return { busy: false, value: await operation() };
      } finally {
        current.pending--;
        if (current.pending === 0) this.entries.delete(key);
      }
    });
    // A failed operation releases its successor without hiding the caller's error.
    current.tail = result.then(() => undefined, () => undefined);
    return result;
  }
}
