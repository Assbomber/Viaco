import Link from "next/link";
import { BrandMark } from "./BrandMark";

export function SiteFooter() {
  return (
    <footer className="border-t border-tint/[0.06] bg-sunken py-10">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
        <div className="flex flex-col gap-2">
          <BrandMark tagline={false} size="sm" />
          <p className="text-xs text-fg-subtle">Travel together, live on the map.</p>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-fg-muted">
          <Link href="/map" className="transition-colors hover:text-fg">Live map</Link>
          <Link href="/#how-it-works" className="transition-colors hover:text-fg">How it works</Link>
          <Link href="/#trust" className="transition-colors hover:text-fg">Safety</Link>
        </nav>
        <p className="text-xs text-fg-subtle">
          © 2026 Viaco · City-level privacy on every route
        </p>
      </div>
    </footer>
  );
}
