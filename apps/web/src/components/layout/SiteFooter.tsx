import Link from "next/link";
import { BrandMark } from "./BrandMark";

export function SiteFooter() {
  return (
    <footer className="border-t border-white/[0.06] bg-obsidian-950 py-10">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
        <div className="flex flex-col gap-2">
          <BrandMark tagline={false} size="sm" />
          <p className="text-xs text-slate-500">Travel together, live on the map.</p>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-400">
          <Link href="/map" className="transition-colors hover:text-white">Live map</Link>
          <Link href="/#how-it-works" className="transition-colors hover:text-white">How it works</Link>
          <Link href="/#trust" className="transition-colors hover:text-white">Safety</Link>
        </nav>
        <p className="text-xs text-slate-500">
          © 2026 Viaco · City-level privacy on every route
        </p>
      </div>
    </footer>
  );
}
