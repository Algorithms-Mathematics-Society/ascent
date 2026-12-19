"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import {
  CHECKIN_ROLE_LABEL,
  CHECKIN_STEP_LABEL,
  istTime,
  type CheckinPerson,
  type CheckinStep,
} from "@/lib/finalistCheckin";
import { finalsRequest, FINALS_API } from "@/lib/finalistCheckinClient";
import { parseTicketCode } from "@/lib/tickets/code";

/**
 * The door scanner. One job: point a phone at a ticket and have the person
 * marked arrived and given their goodies, without anyone typing.
 *
 * Built for a phone held one-handed in a queue, so the result is a full-width
 * card in one of three unmistakable colours rather than a line of text, and the
 * camera keeps running between scans -- a volunteer never taps to scan again.
 */

type Outcome =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "done"; person: CheckinPerson; applied: CheckinStep[] }
  | { kind: "error"; message: string };

/** Ignore the same ticket for this long, so one held-up card is not re-sent. */
const REPEAT_MS = 3_500;

/** Decode at most this often: full rate burns battery for no extra reads. */
const DECODE_MS = 160;

type Detector = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> };

function nativeDetector(): Detector | null {
  const api = (globalThis as { BarcodeDetector?: new (o: object) => Detector }).BarcodeDetector;
  if (!api) return null;
  try {
    return new api({ formats: ["qr_code"] });
  } catch {
    return null;
  }
}

/** Short tones, so a volunteer knows the result without looking at the screen. */
function chime(kind: "ok" | "repeat" | "error") {
  try {
    const Ctor =
      window.AudioContext ?? (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const context = new Ctor();
    const notes = kind === "ok" ? [880, 1320] : kind === "repeat" ? [620, 620] : [300, 220];
    notes.forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = frequency;
      oscillator.type = "sine";
      gain.gain.setValueAtTime(0.0001, context.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.25, context.currentTime + index * 0.12 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + index * 0.12 + 0.11);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(context.currentTime + index * 0.12);
      oscillator.stop(context.currentTime + index * 0.12 + 0.12);
    });
    setTimeout(() => void context.close(), 600);
  } catch {
    /* Sound is a convenience; a phone that refuses it still scans. */
  }
}

const buzz = (pattern: number | number[]) => {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* Not on iOS. The colour and the tone carry it. */
  }
};

export default function TicketScanner({ onScanned }: { onScanned?: () => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recentRef = useRef<{ code: string; at: number } | null>(null);
  const busyRef = useRef(false);

  const [running, setRunning] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Outcome>({ kind: "idle" });
  const [typed, setTyped] = useState("");
  const [count, setCount] = useState(0);

  const submit = useCallback(
    async (code: string) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setOutcome({ kind: "busy" });
      const reply = await finalsRequest("POST", { code }, `${FINALS_API}/scan`);
      busyRef.current = false;
      if (!reply) {
        setOutcome({ kind: "error", message: "No answer from the server. Check the signal and scan again." });
        chime("error");
        buzz([80, 60, 80]);
        return;
      }
      if (!reply.body.success) {
        setOutcome({ kind: "error", message: String(reply.body.error ?? "This ticket was refused.") });
        chime("error");
        buzz([80, 60, 80]);
        return;
      }
      const person = reply.body.person as CheckinPerson;
      const applied = (reply.body.applied ?? []) as CheckinStep[];
      setOutcome({ kind: "done", person, applied });
      setCount((value) => value + 1);
      chime(applied.length ? "ok" : "repeat");
      buzz(applied.length ? 60 : [40, 50, 40]);
      onScanned?.();
    },
    [onScanned],
  );

  /** Accepts a decoded string from either decoder, and drops repeats. */
  const offer = useCallback(
    (raw: string) => {
      const parsed = parseTicketCode(raw);
      if (!parsed) return;
      const code = raw.trim().toUpperCase();
      const recent = recentRef.current;
      if (recent && recent.code === code && Date.now() - recent.at < REPEAT_MS) return;
      recentRef.current = { code, at: Date.now() };
      void submit(code);
    },
    [submit],
  );

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setRunning(false);
  }, []);

  const start = useCallback(async () => {
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      streamRef.current = stream;
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        // iOS will not play an inline video that is not muted and playsInline.
        await video.play().catch(() => undefined);
      }
      setRunning(true);
    } catch {
      setCameraError(
        "This phone would not open its camera. Allow camera access for this site, or type the code below.",
      );
      setRunning(false);
    }
  }, []);

  useEffect(() => () => stop(), [stop]);

  // The decode loop. Native BarcodeDetector where it exists (Android Chrome),
  // jsQR everywhere else -- iOS Safari has no detector, and that is most of the
  // phones a volunteer actually brings.
  useEffect(() => {
    if (!running) return;
    const detector = nativeDetector();
    let active = true;
    let timer: ReturnType<typeof setTimeout>;

    const tick = async () => {
      if (!active) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState >= 2 && video.videoWidth) {
        try {
          if (detector) {
            const [found] = await detector.detect(video);
            if (found?.rawValue) offer(found.rawValue);
          } else {
            // Decode at a fixed small width: a QR needs far less resolution
            // than the preview, and jsQR costs time by the pixel.
            const scale = Math.min(1, 480 / video.videoWidth);
            canvas.width = Math.round(video.videoWidth * scale);
            canvas.height = Math.round(video.videoHeight * scale);
            const context = canvas.getContext("2d", { willReadFrequently: true });
            if (context) {
              context.drawImage(video, 0, 0, canvas.width, canvas.height);
              const frame = context.getImageData(0, 0, canvas.width, canvas.height);
              const found = jsQR(frame.data, frame.width, frame.height, {
                inversionAttempts: "dontInvert",
              });
              if (found?.data) offer(found.data);
            }
          }
        } catch {
          /* A dropped frame is not worth stopping the loop for. */
        }
      }
      if (active) timer = setTimeout(() => void tick(), DECODE_MS);
    };

    void tick();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [running, offer]);

  return (
    <div className="mx-auto w-full max-w-xl px-4 pb-10 pt-6 sm:px-6">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-display text-2xl font-semibold tracking-tight">Scan tickets</h2>
        <p className="font-mono text-xs tabular-nums text-ascent-muted">
          {count} scanned on this phone
        </p>
      </div>
      <p className="mt-2 text-sm leading-6 text-ascent-muted">
        One scan marks {CHECKIN_STEP_LABEL.arrived.toLowerCase()} and{" "}
        {CHECKIN_STEP_LABEL.goodies.toLowerCase()} together. Keep the camera running and work
        through the queue.
      </p>

      <div className="relative mt-5 overflow-hidden rounded-xl border border-ascent-border bg-ascent-ink">
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className="block aspect-[4/3] w-full object-cover"
        />
        <canvas ref={canvasRef} className="hidden" />
        {running ? (
          <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="h-44 w-44 rounded-lg border-4 border-white/85 shadow-[0_0_0_9999px_rgba(13,24,34,0.45)]" />
          </div>
        ) : (
          <div className="absolute inset-0 flex items-center justify-center bg-ascent-ink/90 px-6 text-center">
            <p className="text-sm text-white/80">
              {cameraError ?? "The camera is off. Start it when the door opens."}
            </p>
          </div>
        )}
      </div>

      <div className="mt-4 flex gap-3">
        <button
          type="button"
          onClick={running ? stop : () => void start()}
          className="min-h-12 flex-1 rounded-lg bg-ascent-brand px-4 text-base font-semibold text-ascent-on-brand"
        >
          {running ? "Stop camera" : "Start camera"}
        </button>
      </div>

      <ResultCard outcome={outcome} />

      <form
        className="mt-6 border-t border-ascent-border pt-5"
        onSubmit={(event) => {
          event.preventDefault();
          const code = typed.trim().toUpperCase();
          if (!parseTicketCode(code)) {
            setOutcome({ kind: "error", message: "That is not a ticket code. It looks like A26-07-K3M7QX2BRT." });
            return;
          }
          recentRef.current = null;
          setTyped("");
          void submit(code);
        }}
      >
        <label htmlFor="ticket-code" className="block text-sm font-semibold">
          Or type the code
        </label>
        <p className="mt-1 text-sm text-ascent-muted">
          Printed under the QR, for a ticket too creased or too dark to read.
        </p>
        <div className="mt-3 flex gap-3">
          <input
            id="ticket-code"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            placeholder="A26-07-K3M7QX2BRT"
            className="min-h-12 min-w-0 flex-1 rounded-lg border border-ascent-field-border bg-ascent-field-bg px-3 font-mono text-base uppercase"
          />
          <button
            type="submit"
            className="min-h-12 rounded-lg border-2 border-ascent-ink px-5 text-base font-semibold"
          >
            Check in
          </button>
        </div>
      </form>
    </div>
  );
}

function ResultCard({ outcome }: { outcome: Outcome }) {
  if (outcome.kind === "idle") return null;

  if (outcome.kind === "busy") {
    return (
      <p role="status" className="mt-4 rounded-lg bg-ascent-surface-strong px-4 py-5 text-base font-semibold">
        Checking the ticket...
      </p>
    );
  }

  if (outcome.kind === "error") {
    return (
      <p role="alert" className="mt-4 rounded-lg bg-ascent-danger-tint px-4 py-5 text-base font-semibold text-ascent-danger">
        {outcome.message}
      </p>
    );
  }

  const { person, applied } = outcome;
  const fresh = applied.length > 0;
  const arrivedAt = istTime(person.marks.arrived?.at ?? null);

  return (
    <div
      role="status"
      className={`mt-4 rounded-lg px-4 py-5 ${
        fresh ? "bg-ascent-success-tint text-ascent-success" : "bg-ascent-brand-tint-strong text-ascent-ink"
      }`}
    >
      <p className="font-mono text-xs font-semibold uppercase tracking-[0.08em]">
        {fresh ? "Checked in" : "Already checked in"}
        {!fresh && arrivedAt ? ` at ${arrivedAt}` : ""}
      </p>
      <p className="mt-1 font-display text-2xl font-semibold leading-tight text-ascent-ink">
        {person.name}
      </p>
      <p className="mt-1 text-sm text-ascent-ink/80">
        No. {person.id} &middot; {CHECKIN_ROLE_LABEL[person.role]}
      </p>
      <p className="mt-3 text-sm font-semibold text-ascent-ink">
        {fresh
          ? `Marked ${applied.map((step) => CHECKIN_STEP_LABEL[step].toLowerCase()).join(" and ")}.`
          : "Goodies already given. Do not hand out a second bag."}
      </p>
    </div>
  );
}
