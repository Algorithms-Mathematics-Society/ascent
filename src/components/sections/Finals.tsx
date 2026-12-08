import { Button, Container, Section, SectionHeading } from "@/components/ui";

export default function Finals() {
  return (
    <Section id="finals" className="scroll-mt-20 border-b border-ascent-border bg-ascent-surface">
      <Container>
        <SectionHeading
          eyebrow="Ascent ’26 · Finals"
          title="See you at IIT Bombay."
          lede="Sunday 20 December 2026 · 10:00 am–9:00 pm IST · Lecture Hall 3, IIT Bombay, Powai."
        />
        <div className="mt-8 grid gap-8 lg:grid-cols-2 lg:gap-16">
          <div>
            <h3 className="text-lg font-semibold text-ascent-ink">Confirm your place</h3>
            <p className="mt-3 text-sm leading-7 text-ascent-muted">
              Invited finalists: email <a className="text-ascent-brand underline underline-offset-4" href="mailto:team@amshq.in">team@amshq.in</a> by <strong className="font-semibold text-ascent-ink">Friday 11 December 2026</strong> with your full name and “Attending” or “Not attending”. Email the team directly; the notification sender does not receive replies.
            </p>
            <p className="mt-3 text-sm leading-7 text-ascent-muted">
              On the reserve list? Send “Available” or “Not available” by the same date. Wait for an emailed confirmation of your place before booking travel.
            </p>
            <div id="prizes" className="mt-6 scroll-mt-24 border-t border-ascent-border pt-5">
              <h3 className="text-lg font-semibold text-ascent-ink">₹95,000 prize pool</h3>
              <p className="mt-2 text-sm leading-7 text-ascent-muted">First ₹50,000 · Second ₹25,000 · Third ₹10,000 · Fourth and fifth ₹5,000 each. Every finalist receives a finalist kit.</p>
            </div>
          </div>
          <div>
            <h3 className="text-lg font-semibold text-ascent-ink">Plan your day</h3>
            <ul className="mt-3 list-disc space-y-3 pl-5 text-sm leading-7 text-ascent-muted">
              <li>Confirmed finalists book their own travel. Round-trip travel to Mumbai is reimbursed up to ₹6,000 against tickets and receipts. Accommodation is not provided.</li>
              <li>Bring your laptop and charger, with a C++ compiler and editor installed and tested, a government photo ID and your physical college ID.</li>
              <li>Allow time for campus entry. Breakfast, lunch and evening snacks are provided; dinner is not included.</li>
              <li>Book your return after 9:00 pm, allowing time to reach your station or airport.</li>
            </ul>
          </div>
        </div>
        <div className="mt-8 flex flex-wrap gap-3">
          <Button href="/Ascent-2026-Finalist-Brief.pdf" size="lg">Read the finalist brief (PDF)</Button>
          <Button href="/certificate" size="lg" variant="secondary">Download certificates</Button>
        </div>
      </Container>
    </Section>
  );
}
