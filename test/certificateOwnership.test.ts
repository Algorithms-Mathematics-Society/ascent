import { createHash } from "node:crypto";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => {
  const store = new Map<string, Record<string, unknown>>();
  const snapshot = (path: string) => ({ exists: store.has(path), data: () => store.get(path) });
  return {
    store,
    db: {
      collection: (name: string) => ({ doc: (id: string) => ({ path: `${name}/${id}`, get: async () => snapshot(`${name}/${id}`) }) }),
      getAll: async (...refs: { path: string }[]) => refs.map(ref => snapshot(ref.path)),
    },
  };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebaseAdmin", () => ({ adminDb: mocks.db }));
import { clearCertificateCaches, getCachedCertificateRecipient, getRound2CertificateRecipient, loadCertificateFile, parseRecipient } from "../src/lib/certificates/data";
import { CERTIFICATE_COOKIE, signCertificateSession } from "../src/lib/certificates/tokens";
import { GET as download } from "../src/app/api/certificates/download/route";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const alice = hash("alice@example.test");
const bob = hash("bob@example.test");
function seed(owner: string, name: string, round: number) {
  const bytes = Buffer.from(`PNG belonging to ${name} round ${round}`);
  const digest = createHash("sha256").update(bytes).digest("hex");
  const fileId = `ascent-2026-r${round}-007-${digest.slice(0, 12)}`;
  const document = { edition: "ascent-2026", round, rank: 7, name, verification_code: "ABCD-EFGH", file_id: fileId, file_bytes: bytes.length, file_sha256: digest, chunk_count: 1, content_type: "image/png", ...(round === 2 ? { tier: "finalist", team: "Test Team" } : {}) };
  mocks.store.set(`${round === 1 ? "certificate_recipients" : "round2_certificate_recipients"}/${owner}`, document);
  mocks.store.set(`certificate_file_chunks/${fileId}_0`, { file_id: fileId, index: 0, data: bytes });
  return { bytes, document };
}
function request(owner: string, round: number, extras = "") {
  return new NextRequest(`https://ascent.test/api/certificates/download?disposition=inline${round === 2 ? "&cert=round2" : ""}${extras}`, { headers: { cookie: `${CERTIFICATE_COOKIE}=${signCertificateSession(owner).token}` } });
}
beforeEach(() => {
  vi.stubEnv("CANDIDATE_STATUS_SECRET", "ownership-regression-secret-at-least-32-characters");
  clearCertificateCaches(); mocks.store.clear();
});
afterEach(() => vi.unstubAllEnvs());

describe.each([1, 2])("Round %i download ownership", round => {
  const collection = round === 1 ? "certificate_recipients" : "round2_certificate_recipients";
  const warmMetadata = round === 1 ? getCachedCertificateRecipient : getRound2CertificateRecipient;
  it("never selects another account through query parameters, including with warm file caches", async () => {
    const a = seed(alice, "Alice", round); const b = seed(bob, "Bob", round);
    await download(request(bob, round));
    const response = await download(request(alice, round, `&emailHash=${bob}&email=bob@example.test&rank=7&file_id=${b.document.file_id}`));
    expect(response.status).toBe(200);
    expect(Buffer.from(await response.arrayBuffer())).toEqual(a.bytes);
    expect(response.headers.get("content-disposition")).toContain("Alice.png");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });
  it("rejects a stale tab's expected identity after another account signs in", async () => {
    seed(alice, "Alice", round);
    const b = seed(bob, "Bob", round);
    mocks.store.set(`${collection}/${bob}`, { ...b.document, verification_code: "WXYZ-1234" });
    const response = await download(request(bob, round, "&expected=ABCD-EFGH"));
    expect(response.status).toBe(409);
    expect(response.headers.get("content-type")).toContain("application/json");
    const correct = await download(request(bob, round, "&expected=WXYZ-1234"));
    expect(correct.status).toBe(200);
    expect(Buffer.from(await correct.arrayBuffer())).toEqual(b.bytes);
  });
  it("revokes downloads immediately when ownership is removed despite warm metadata and bytes", async () => {
    seed(alice, "Alice", round); await warmMetadata(alice);
    expect((await download(request(alice, round))).status).toBe(200);
    mocks.store.delete(`${collection}/${alice}`);
    expect((await download(request(alice, round))).status).toBe(404);
  });
  it("uses corrected ownership immediately instead of a previously cached recipient", async () => {
    seed(alice, "Old Record", round); await warmMetadata(alice); await download(request(alice, round));
    const corrected = seed(alice, "Alice", round);
    const response = await download(request(alice, round));
    expect(Buffer.from(await response.arrayBuffer())).toEqual(corrected.bytes);
    expect(response.headers.get("content-disposition")).toContain("Alice.png");
  });
});

it("does not let cached or concurrent verified bytes bypass a conflicting descriptor", async () => {
  const { document } = seed(alice, "Alice", 1);
  const recipient = parseRecipient(document)!;
  const loads = await Promise.allSettled([
    loadCertificateFile(recipient),
    loadCertificateFile({ ...recipient, fileBytes: recipient.fileBytes + 1 }),
  ]);
  expect(loads.map(value => value.status)).toEqual(["fulfilled", "rejected"]);
  await expect(loadCertificateFile({ ...recipient, chunkCount: 2 })).rejects.toThrow("chunk_missing");
  await expect(loadCertificateFile({ ...recipient, fileBytes: recipient.fileBytes + 1 })).rejects.toThrow("length");
});

it("rejects a stale finalist-card link after another finalist signs in", async () => {
  const { document, bytes } = seed(bob, "Bob", 2);
  const cardId = document.file_id.replace("-r2-", "-card-");
  mocks.store.set(`finalist_card_recipients/${bob}`, { ...document, asset_type: "finalist_card", file_id: cardId });
  mocks.store.set(`certificate_file_chunks/${cardId}_0`, { file_id: cardId, index: 0, data: bytes });
  const token = signCertificateSession(bob).token;
  const response = await download(new NextRequest("https://ascent.test/api/certificates/download?cert=finalist-card&expected=WXYZ-1234", { headers: { cookie: `${CERTIFICATE_COOKIE}=${token}` } }));
  expect(response.status).toBe(409);
  expect(response.headers.get("content-disposition")).toBeNull();
});
