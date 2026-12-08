import Link from "next/link";

export default function IndividualResult() {
  return (
    <section id="your-result" aria-labelledby="individual-title" className="scroll-mt-24 border-b border-ascent-border bg-ascent-surface-subtle px-4 py-14 sm:px-6 sm:py-16 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <h2 id="individual-title" className="font-display text-4xl font-semibold leading-tight tracking-[-0.02em] text-ascent-ink sm:text-5xl">Your Round 2 result and certificate</h2>
        <p className="mt-4 max-w-2xl text-base leading-7 text-ascent-muted">Sign in with your registered email to see your individual rank, finals selection status, and certificate. Finalists can also download their finalist card. Individual ranks follow the issued certificates.</p>
        <Link href="/certificate" className="mt-6 inline-flex rounded-control bg-ascent-brand px-5 py-3 font-semibold text-ascent-on-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ascent-brand">View my result and certificate</Link>
      </div>
    </section>
  );
}
