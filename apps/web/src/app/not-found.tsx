import Link from "next/link";
import { BrandMark } from "@/components/layout/BrandMark";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-obsidian-950 px-4 text-center">
      <BrandMark tagline={false} />
      <div>
        <p className="font-mono-num text-sm font-semibold text-emerald-400">404</p>
        <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-white">
          This route went off the map
        </h1>
        <p className="mt-2 text-slate-400">The page you&rsquo;re looking for doesn&rsquo;t exist or has moved.</p>
      </div>
      <div className="flex gap-3">
        <Link href="/" className="rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-emerald-400">
          Go home
        </Link>
        <Link href="/map" className="rounded-xl border border-white/[0.1] bg-white/[0.06] px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/[0.12]">
          Open live map
        </Link>
      </div>
    </main>
  );
}
