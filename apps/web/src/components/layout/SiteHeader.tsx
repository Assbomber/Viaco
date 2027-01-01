import Link from "next/link";
import { AccountMenu } from "@/features/auth/components/AccountMenu";
import { ChatInbox } from "@/features/chat/components/ChatInbox";
import { HostRouteButton } from "@/features/trips/components/HostRouteButton";
import { BrandMark } from "./BrandMark";

const NAV_LINKS = [
  { href: "/#moving", label: "Trips" },
  { href: "/#how-it-works", label: "How it works" },
  { href: "/#matching", label: "Matching" },
  { href: "/#trust", label: "Safety" },
];

interface SiteHeaderProps {
  /** Optional custom center element (e.g. search pill on /search), replacing marketing nav links. */
  centerSlot?: React.ReactNode;
}

export function SiteHeader({ centerSlot }: SiteHeaderProps) {
  return (
    <header className="sticky top-0 z-40 h-16 shrink-0 border-b border-tint/[0.06] bg-canvas/85 backdrop-blur-xl">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-emerald-500 focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-slate-950"
      >
        Skip to content
      </a>
      <div className="flex h-full w-full items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <BrandMark />

        {centerSlot ? (
          <div className="hidden min-w-0 flex-1 items-center justify-center md:flex">
            {centerSlot}
          </div>
        ) : (
          /* From lg: below that the header keeps its actions; these are anchors further down the page. */
          <nav aria-label="Primary" className="hidden items-center gap-1 lg:flex">
            {NAV_LINKS.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap text-fg-muted transition-colors hover:bg-tint/[0.05] hover:text-fg"
              >
                {link.label}
              </Link>
            ))}
          </nav>
        )}

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
          <HostRouteButton />
          <ChatInbox />
          <AccountMenu />
        </div>
      </div>
    </header>
  );
}
