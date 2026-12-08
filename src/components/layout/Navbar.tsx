import Image from "next/image";
import Link from "next/link";
import type { AnchorHTMLAttributes } from "react";
import { Button } from "@/components/ui";
import AnnouncementBar from "./AnnouncementBar";
import { REGISTRATION_CLOSED } from "@/lib/registrationLaunch";

interface NavbarProps {
  page?: "home" | "registration" | "syllabus" | "eligibility" | "legal" | "results" | "verify" | "certificate";
}

const PUBLIC_LINKS = [
  { label: "Finals", href: "#finals" },
  { label: "Format", href: "#tracks" },
  { label: "Timeline", href: "#timeline" },
  { label: "FAQ", href: "#faq" },
  { label: "Eligibility", href: "/eligibility" },
  { label: "Syllabus", href: "/syllabus" },
  { label: "Certificates", href: "/certificate" },
] as const;

function NavigationLink(props: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  // Fragment-only links keep the browser's existing in-page scrolling.
  if (props.href.startsWith("#")) return <a {...props} />;
  return <Link {...props} />;
}

/** Shared, solid site chrome for marketing and registration routes. */
export default function Navbar({ page = "home" }: NavbarProps) {
  const isRegistration = page === "registration";
  const isHome = page === "home";
  // The bar points at /certificate, so it stays off that page and the
  // focused registration flow.
  const showAnnouncement = page !== "registration" && page !== "certificate";

  function isCurrent(href: string) {
    return (page === "syllabus" && href === "/syllabus") ||
      (page === "eligibility" && href === "/eligibility") ||
      (page === "results" && href === "/results") ||
      (page === "verify" && href === "/verify");
  }

  function resolveHref(href: string) {
    return !isHome && href.startsWith("#") ? `/${href}` : href;
  }

  return (
    <>
    <header className="fixed inset-x-0 top-0 z-50 h-16 border-b border-ascent-border bg-ascent-surface">
      <a
        href="#top"
        className="fixed left-4 top-3 z-[60] inline-flex min-h-11 -translate-y-20 items-center rounded-control border border-ascent-brand bg-ascent-surface px-4 text-sm font-semibold text-ascent-brand focus:translate-y-0"
      >
        Skip to main content
      </a>

      <nav
        aria-label="Primary"
        className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8"
      >
        <div className="flex shrink-0 items-center gap-8 lg:gap-10">
          <NavigationLink
            href={isHome ? "#top" : "/#top"}
            aria-label="Ascent home"
            className="group flex min-h-11 shrink-0 items-center gap-2 font-mono text-sm font-bold tracking-tight text-ascent-ink hover:text-ascent-brand"
          >
            <Image
              src="/ascent-logo.svg"
              alt=""
              aria-hidden="true"
              width={32}
              height={32}
              unoptimized
              className="h-8 w-8 shrink-0"
            />
            <span>Ascent</span>
          </NavigationLink>

          {!isRegistration ? (
            <div className="hidden items-center gap-6 lg:flex">
              {PUBLIC_LINKS.map((link) => (
                <NavigationLink
                  key={link.href}
                  href={resolveHref(link.href)}
                  aria-current={
                    isCurrent(link.href)
                      ? "page"
                      : undefined
                  }
                  className={`-mx-2.5 inline-flex min-h-11 items-center border-b-2 px-2.5 text-sm font-medium hover:text-ascent-brand ${
                    isCurrent(link.href)
                      ? "border-ascent-brand text-ascent-ink"
                      : "border-transparent text-ascent-muted"
                  }`}
                >
                  {link.label}
                </NavigationLink>
              ))}
            </div>
          ) : null}
        </div>

        {isRegistration ? (
          <div className="flex items-center gap-3">
            <span className="hidden rounded-control border border-ascent-border-strong bg-ascent-brand-tint px-2.5 py-1 font-mono text-[0.6875rem] uppercase tracking-[0.14em] text-ascent-brand sm:inline-flex">
              Registration
            </span>
            <Button href="/" size="sm" variant="secondary">
              View event
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <details className="group relative lg:hidden">
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-medium text-ascent-ink [&::-webkit-details-marker]:hidden">
                Explore <span aria-hidden="true" className="text-xs group-open:rotate-180">⌄</span>
              </summary>
              <div className="absolute right-0 top-full mt-2 w-48 border border-ascent-border bg-ascent-surface p-2 shadow-lg">
                {PUBLIC_LINKS.map((link) => (
                  <NavigationLink
                    key={link.href}
                    href={resolveHref(link.href)}
                    aria-current={isCurrent(link.href) ? "page" : undefined}
                    className={`flex min-h-11 items-center px-3 text-sm hover:bg-ascent-brand-tint ${isCurrent(link.href) ? "font-semibold text-ascent-brand" : "text-ascent-ink"}`}
                  >
                    {link.label}
                  </NavigationLink>
                ))}
              </div>
            </details>
            {REGISTRATION_CLOSED ? (
              <Button href="/results/round-2" size="sm">
                Round 2 results
              </Button>
            ) : (
              <Button href="/register" size="sm">
                Register
              </Button>
            )}
          </div>
        )}
      </nav>
    </header>
    {showAnnouncement ? <AnnouncementBar /> : null}
    </>
  );
}
