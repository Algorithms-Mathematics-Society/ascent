# Browser regression checks

These Node scripts use Playwright against a local production build or an isolated
component harness. Set `PLAYWRIGHT_MODULE` to an installed `playwright` or
`playwright-core` module and, if needed, `CHROMIUM_EXECUTABLE_PATH` to Chrome.
The default app URL is `http://127.0.0.1:3100`; override with `RESULTS_BASE_URL`.

| Script | Coverage |
| --- | --- |
| `results.cjs` | Round 1 lookup, selection boundary, downloads, print, sharing, errors, responsive layouts |
| `resultsResilience.cjs` | Wrong-user responses, optional chunk failures, recovery |
| `round2Results.cjs` | Round 2 lookup, finalist boundary, downloads, focus, mobile, public certificate verification |
| `certificateDownload.cjs` | Isolated hydrated pending-download reuse, repeated clicks, failure fallback, cancellation and on-demand finalist card visibility |
| `certificates.cjs` | OTP redemption, both certificate rounds, result-only and certificate-only users, session restore, byte-checked downloads, mobile, failed previews, finalist-only card downloads without preloading, sign-out and blob cleanup, OTP replay |
| `organizerPreview.cjs` | Real routes: organizer-only OTP, search, no image preloads, byte-checked previews, fresh role revocation, expired native downloads, restore and sign-out |
| `organizerPreviewClient.cjs` | Isolated organizer component: retry, search, no image preloads, access revocation, session expiry and unmount cancellation |
| `adminDecisionCorrection.cjs` | Isolated decision-correction component with mocked requests |
| `adminDecisionFeedback.cjs` | Isolated admin feedback and bulk-control components with mocked requests |

Run each script with `node test/browser/<script>.cjs`. The two admin harnesses, `certificateDownload.cjs`, and
`organizerPreviewClient.cjs` start their own local server; the others require `next start`.

## Certificate browser setup

Use a disposable Firestore emulator on `127.0.0.1:8187` and project
`demo-ascent-browser`. The certificate harness refuses other targets and seeds
synthetic `example.test` identities. It stubs only Turnstile, code delivery,
and selected failure responses. OTP redemption, session cookies, reads,
downloads, and sign-out use the real local application routes.

Build the local test artifact with:

```sh
NEXT_PUBLIC_TURNSTILE_SITE_KEY=browser-regression-site-key npm run build
```

Start `next start -H 127.0.0.1 -p 3100` with these environment overrides:

```text
FIRESTORE_EMULATOR_HOST=127.0.0.1:8187
FIREBASE_PROJECT_ID=demo-ascent-browser
FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9198
FIREBASE_STORAGE_EMULATOR_HOST=127.0.0.1:9199
GCP_PROJECT_NUMBER=
FIREBASE_CLIENT_EMAIL=
FIREBASE_PRIVATE_KEY=
RESEND_API_KEY=
RESEND_FROM_EMAIL=
CANDIDATE_STATUS_SECRET=browser-regression-only-secret-at-least-32-chars
SITE_URL=http://127.0.0.1:3100
```

Pass `FIRESTORE_EMULATOR_HOST` and `FIREBASE_PROJECT_ID` with the same values to
the certificate and real-route organizer harnesses. No real email is sent.
`organizerPreview.cjs` seeds and removes its own unique role, OTP, preview descriptors
and chunks; it also rejects access by nonorganizers. Its card fixture defaults to
the first PNG in `finals-email/finalist-cards/png`, or `FINALIST_CARD_FIXTURE` when set. Do not deploy this test build
or use this fixture secret in production. Set `FINALIST_CARD_FIXTURE` to a local
PNG path to exercise a real-size, multi-chunk card download with synthetic
recipient metadata; otherwise the harness uses a tiny PNG. Browser screenshots are written to
`/tmp/ascent-certificate-regression` and `/tmp/ascent-results-qa`.

## Separate importer integration

The Round 2, finalist card, and certificate preview importer emulator tests
are deliberately skipped by the default suite. Start a separate disposable Firestore emulator on `127.0.0.1:8287`, then:

```sh
VITEST_IMPORT_EMULATOR=true \
FIREBASE_PROJECT_ID=demo-ascent-import-review \
FIRESTORE_EMULATOR_HOST=127.0.0.1:8287 \
npx vitest run test/importRound2.emulated.test.ts test/importFinalistCards.emulated.test.ts test/importCertificatePreviews.emulated.test.ts --no-file-parallelism
```

It clears only its explicitly guarded demo project and creates synthetic
fixtures in a temporary directory. It tests actual CLI imports, reruns,
corruption/missing files, stale ownership, tier/edition isolation, identity
mismatch, and project guards. Stop each test emulator by its own PID when done.

Finalist cards use `npm run cards:import-finalists` (dry run by default). Private
inputs live under `finals-email/finalist-cards/png`; commit/verify require the
explicit project guard and matching existing Round 2 finalist certificates.
Card imports never replace certificate records or their file chunks.

Finalist card imports require the reviewed `finals-email/finalist-cards/provenance.json`
(or an explicit `--provenance` path). Identity, SHA-256 and byte length must match
before database access. Do not regenerate provenance merely to accept an unexpected
file; review the new source first. Superseded card chunks are retained to protect
concurrent imports/downloads; any future cleanup must check live references.

`certificateOwnership.cjs` uses the same local app and port 8187 demo emulator setup.
It signs two synthetic participants into separate tabs sharing one cookie jar,
then checks stale certificate/card requests reject the changed account, already
loaded blobs still contain the originally displayed person's bytes, and fresh
current-account downloads contain the correct bytes. It deletes its own fixtures.
