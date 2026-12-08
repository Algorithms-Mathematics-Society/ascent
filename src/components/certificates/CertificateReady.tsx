"use client";
import {
  forwardRef,
  type MouseEvent,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  ImageOff,
  Linkedin,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui";
import { ROUND_ONE_SELECTION_COUNT } from "@/lib/results";
import { certificateDownloadUrl, finalistCardFilename, type CertificateSummary } from "./certificateRequest";
import type {
  CertificateImageJob,
  CertificateImageState,
} from "./certificateImage";

const CERTIFICATE_NAME = "Ascent '26 Round 1 Qualifier";
const ORGANIZATION_NAME = "Algorithms & Mathematics Society";

function linkedInUrl(summary: CertificateSummary) {
  return `https://www.linkedin.com/profile/add?startTask=CERTIFICATION_NAME&name=${encodeURIComponent(summary.tier ? `Ascent ’26 ${summary.tier === "finalist" ? "Finalist" : "Round 2"}` : CERTIFICATE_NAME)}&organizationName=${encodeURIComponent(ORGANIZATION_NAME)}&issueYear=2026&issueMonth=${summary.tier ? 12 : 11}&certUrl=${encodeURIComponent(summary.verifyUrl)}&certId=${encodeURIComponent(summary.verificationCode)}`;
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older browsers and some in-app webviews block the async clipboard API.
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.select();
    const copied = document.execCommand("copy");
    field.remove();
    return copied;
  }
}

const NO_IMAGE: CertificateImageState = { status: "failed" };
const LOADING: CertificateImageState = { status: "loading", progress: null };
const noSubscribe = () => () => {};

const secondaryLink =
  "inline-flex min-h-11 items-center gap-2 rounded-control px-1 text-sm font-semibold text-ascent-brand hover:underline hover:underline-offset-4";

type CertificateReadyProps = {
  summary: CertificateSummary;
  /** Started by the portal as soon as a session exists, usually before this card mounts. */
  image: CertificateImageJob | null;
  onAnnounce: (message: string) => void;
};

const CertificateReady = forwardRef<HTMLHeadingElement, CertificateReadyProps>(
  function CertificateReady(
    { summary, image, onAnnounce },
    heading,
  ) {
    // One transfer serves both the preview and the download: the portal
    // fetches the PNG once into a blob URL. Early download clicks wait for
    // that transfer; the server URL remains a fallback if the transfer fails.
    const state = useSyncExternalStore(
      image ? image.subscribe : noSubscribe,
      image ? image.getState : () => NO_IMAGE,
      () => LOADING,
    );
    const fileUrl = state.status === "ready" ? state.url : null;
    const [shownUrl, setShownUrl] = useState<string | null>(null);
    const [imageBroken, setImageBroken] = useState(false);
    const [copied, setCopied] = useState(false);
    const [pendingDownload, setPendingDownload] = useState<CertificateImageJob | null>(null);
    const finalistFilename = finalistCardFilename(summary);
    const fallbackUrl = certificateDownloadUrl(summary);
    const copyTimer = useRef<number>();
    const imageElement = useRef<HTMLImageElement>(null);

    useEffect(() => () => window.clearTimeout(copyTimer.current), []);

    // No detached promise owns the click: unmounting/signing out cancels it,
    // and replacing the image job must never download a different certificate.
    useEffect(() => {
      if (!pendingDownload) return;
      if (pendingDownload !== image) { setPendingDownload(null); return; }
      if (state.status === "loading") return;
      setPendingDownload(null);
      const link = document.createElement("a");
      link.href = state.status === "ready" ? state.url : fallbackUrl;
      if (state.status === "ready") link.download = summary.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      onAnnounce(state.status === "ready"
        ? "Your certificate download is starting."
        : "The preview could not load. Trying the certificate download directly.");
    }, [pendingDownload, image, state, fallbackUrl, summary.filename, onAnnounce]);

    // Decode the 2246 × 1588 bitmap off the main thread before fading it in,
    // so the reveal never stalls a frame. Browsers without decode() (or that
    // reject it early) fall back to the load event.
    useEffect(() => {
      const element = imageElement.current;
      if (!fileUrl || !element) return;
      let live = true;
      const decoded =
        typeof element.decode === "function"
          ? element.decode()
          : Promise.reject(new Error("decode_unsupported"));
      decoded
        .catch(() =>
          element.complete
            ? undefined
            : new Promise<void>((resolve) =>
                element.addEventListener("load", () => resolve(), {
                  once: true,
                }),
              ),
        )
        .then(() => {
          if (live && element.naturalWidth > 0) setShownUrl(fileUrl);
        });
      return () => {
        live = false;
      };
    }, [fileUrl]);

    const failed = state.status === "failed" || imageBroken;
    const loading = !failed && (fileUrl === null || shownUrl !== fileUrl);
    const progress =
      state.status === "loading" ? state.progress : fileUrl ? 1 : null;

    async function copyLink() {
      const ok = await copyText(summary.verifyUrl);
      window.clearTimeout(copyTimer.current);
      if (ok) {
        setCopied(true);
        onAnnounce("Verification link copied.");
        copyTimer.current = window.setTimeout(() => setCopied(false), 2500);
      } else {
        onAnnounce(
          "Copying was blocked. Select the link shown below the buttons to copy it.",
        );
      }
    }

    return (
      <div>
        <p className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-ascent-gold-ink">
          Ascent ’26 · {summary.tier ? (summary.tier === "finalist" ? "Finalist" : "Round 2") : "Round 1 qualifier"}
        </p>
        <h2
          ref={heading}
          tabIndex={-1}
          className="mt-3 font-display text-4xl leading-tight text-ascent-ink outline-none sm:text-5xl"
        >
          Congratulations, {summary.name}.
        </h2>
        <p className="mt-3 text-base leading-7 text-ascent-muted">
          <strong className="font-semibold text-ascent-ink">
            {summary.tier ? (summary.tier === "finalist" ? `Round 2 rank No. ${summary.rank}.` : "Competed in Round 2.") : summary.rank > ROUND_ONE_SELECTION_COUNT
              ? `Rank ${summary.rank} · Round 2 qualifier.`
              : `Rank ${summary.rank} of ${ROUND_ONE_SELECTION_COUNT} qualifiers.`}
          </strong>{" "}
          Your certificate is ready to download.
        </p>

        <figure className="mt-7">
          <div
            aria-busy={loading}
            className="relative aspect-[2246/1588] w-full overflow-hidden rounded-control border border-ascent-border bg-ascent-surface-subtle"
          >
            {loading ? (
              <div aria-hidden="true" className="absolute inset-0">
                <div className="absolute inset-0 bg-ascent-surface-strong/60 motion-safe:animate-pulse" />
                {progress !== null ? (
                  <div className="absolute inset-x-0 bottom-0 h-1 bg-ascent-border/60">
                    <div
                      className="h-full origin-left bg-ascent-brand transition-transform duration-200 ease-out motion-reduce:transition-none"
                      style={{ transform: `scaleX(${progress})` }}
                    />
                  </div>
                ) : null}
              </div>
            ) : null}
            {failed ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-sm text-ascent-muted">
                <ImageOff size={22} aria-hidden="true" />
                <p>
                  The preview couldn’t load. You can still download your
                  certificate below.
                </p>
              </div>
            ) : null}
            {fileUrl && !failed ? (
            // eslint-disable-next-line @next/next/no-img-element -- private, session-bound blob that must not pass through the image optimizer
            <img
              ref={imageElement}
              src={fileUrl}
              width={2246}
              height={1588}
              alt={`Ascent ’26 ${summary.tier === "finalist" ? "Finalist" : summary.tier === "round2" ? "Round 2" : "Round 1"} certificate awarded to ${summary.name}, verification code ${summary.verificationCode}.`}
              decoding="async"
              onError={() => setImageBroken(true)}
              className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-300 motion-reduce:transition-none ${loading ? "opacity-0" : "opacity-100"}`}
            />
            ) : null}
          </div>
          <figcaption className="mt-2 text-xs text-ascent-muted">
            Preview · PNG, 2246 × 1588
          </figcaption>
        </figure>

        <div className="mt-6">
          <Button
            href={fileUrl ?? fallbackUrl}
            aria-disabled={pendingDownload ? true : undefined}
            aria-busy={Boolean(pendingDownload)}
            onClick={(event: MouseEvent<HTMLAnchorElement>) => {
              if (pendingDownload) { event.preventDefault(); return; }
              if (image && state.status === "loading") {
                event.preventDefault();
                setPendingDownload(image);
                onAnnounce("Preparing your certificate download. It will start automatically.");
              }
            }}
            download={fileUrl ? summary.filename : undefined}
            size="lg"
            className="w-full sm:w-auto"
          >
            <Download size={18} aria-hidden="true" /> {pendingDownload ? "Preparing certificate…" : "Download certificate (PNG)"}
          </Button>
        </div>

        {finalistFilename ? (
          <div className="mt-3">
            <Button
              href={certificateDownloadUrl(summary, { finalistCard: true })}
              variant="secondary"
              size="lg"
              className="w-full sm:w-auto"
            >
              <Download size={18} aria-hidden="true" /> Download finalist card (PNG)
            </Button>
          </div>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1">
          <button type="button" onClick={copyLink} className={secondaryLink}>
            {copied ? (
              <Check size={16} aria-hidden="true" />
            ) : (
              <Copy size={16} aria-hidden="true" />
            )}
            {copied ? "Copied" : "Copy verification link"}
          </button>
          <a
            href={summary.verifyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={secondaryLink}
          >
            <ExternalLink size={16} aria-hidden="true" /> Open verification page
          </a>
          <a
            href={linkedInUrl(summary)}
            target="_blank"
            rel="noopener noreferrer"
            className={secondaryLink}
          >
            <Linkedin size={16} aria-hidden="true" /> Add to LinkedIn
          </a>
        </div>

        <dl className="mt-6 grid gap-4 border-y border-ascent-border py-5 sm:grid-cols-2">
          <div>
            <dt className="font-mono text-[0.65rem] font-semibold uppercase tracking-[0.15em] text-ascent-muted">
              Verification code
            </dt>
            <dd className="mt-1 inline-flex items-center gap-2 font-mono text-sm font-bold tracking-[0.08em] text-ascent-ink">
              <ShieldCheck
                size={16}
                className="text-ascent-success"
                aria-hidden="true"
              />{" "}
              {summary.verificationCode}
            </dd>
          </div>
          <div>
            <dt className="font-mono text-[0.65rem] font-semibold uppercase tracking-[0.15em] text-ascent-muted">
              Issued on
            </dt>
            <dd className="mt-1 text-sm font-semibold text-ascent-ink">
              {summary.issuedOn}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="font-mono text-[0.65rem] font-semibold uppercase tracking-[0.15em] text-ascent-muted">
              Verification link
            </dt>
            <dd className="mt-1 select-all break-all font-mono text-sm text-ascent-ink">
              {summary.verifyUrl}
            </dd>
          </div>
        </dl>
      </div>
    );
  },
);

export default CertificateReady;
