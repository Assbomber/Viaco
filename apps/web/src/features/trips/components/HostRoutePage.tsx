"use client";

import Link from "next/link";
import { useState } from "react";
import { LoginDialog } from "@/features/auth/components/LoginDialog";
import { useSession } from "@/features/auth/hooks/useSession";
import { HostRouteForm } from "./HostRouteForm";

const PERKS = [
  { title: "Live on the map", text: "Your route shows on the radar and in search the moment you publish." },
  { title: "City-level privacy", text: "Only cities and dates are public, never addresses." },
  { title: "Split the cost", text: "Set a fair price per seat; travelers see the total up front." },
];

/** The /host page: the publish form for signed-in hosts, a sign-in prompt for everyone else. */
export function HostRoutePage() {
  const session = useSession();
  const [loginOpen, setLoginOpen] = useState(false);
  // A new key after each publish gives the next visit a blank form.
  const [formKey, setFormKey] = useState(0);
  const signedIn = session.status === "authenticated";

  return (
    <>
      <div className={`surface-flat mx-auto w-full max-w-6xl px-4 pt-5 sm:px-6 lg:px-8 lg:pb-16 ${signedIn ? "pb-32" : "pb-16"}`}>
        <nav aria-label="Breadcrumb" className="text-xs text-fg-muted">
          <ol className="flex items-center gap-1.5">
            <li>
              <Link href="/" className="rounded transition-colors hover:text-fg">
                Home
              </Link>
            </li>
            <li aria-hidden className="text-fg-subtle">
              /
            </li>
            <li aria-current="page" className="font-medium text-fg-secondary">
              Host a route
            </li>
          </ol>
        </nav>

        <header className="mt-4 mb-6 flex flex-col gap-4 sm:mb-8 md:flex-row md:items-end md:justify-between">
          <div className="flex items-start gap-3.5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/15 text-accent">
              <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                <circle cx="6" cy="18" r="2.2" />
                <circle cx="18" cy="6" r="2.2" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M8 17.5c4-.5 3-5.5 5-8s3-1.5 3-1.5" />
              </svg>
            </span>
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-fg sm:text-3xl">Host a Live Route</h1>
              <p className="mt-1 text-sm text-fg-muted">Publish your leg to the radar &amp; traveler calendar immediately.</p>
            </div>
          </div>
          <ul className="flex flex-wrap gap-2 text-[11px] font-medium text-fg-secondary">
            {["Live instantly", "City-level privacy", "Up to 10 stops"].map((tag) => (
              <li key={tag} className="inline-flex items-center gap-1.5 rounded-full border border-tint/[0.1] bg-tint/[0.04] px-2.5 py-1">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden />
                {tag}
              </li>
            ))}
          </ul>
        </header>

        {session.status === "loading" ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-8 xl:grid-cols-[minmax(0,1fr)_22rem]" aria-busy="true" aria-label="Loading">
            <div className="space-y-5">
              <div className="h-80 animate-pulse rounded-2xl bg-tint/[0.05]" />
              <div className="h-56 animate-pulse rounded-2xl bg-tint/[0.05]" />
            </div>
            <div className="hidden h-96 animate-pulse rounded-2xl bg-tint/[0.05] lg:block" />
          </div>
        ) : signedIn ? (
          <HostRouteForm
            key={formKey}
            onUnauthorized={() => setLoginOpen(true)}
            onPublished={() => setFormKey((k) => k + 1)}
          />
        ) : (
          <div className="grid grid-cols-1 overflow-hidden rounded-3xl border border-line bg-raised md:grid-cols-2">
            <div className="flex flex-col justify-center p-6 sm:p-10">
              <h2 className="font-display text-xl font-bold text-fg sm:text-2xl">Log in to host a route</h2>
              <p className="mt-2 text-sm text-fg-muted">
                Hosts are signed in, so travelers know who they&apos;re riding with. It takes one click with Google.
              </p>
              <button
                type="button"
                onClick={() => setLoginOpen(true)}
                className="btn btn-primary mt-6 w-full px-5 py-3 text-sm font-bold sm:w-auto sm:self-start"
              >
                Log in or sign up
              </button>
            </div>
            <ul className="space-y-4 border-t border-line bg-raised p-6 sm:p-10 md:border-t-0 md:border-l">
              {PERKS.map((perk) => (
                <li key={perk.title} className="flex gap-3">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-accent" aria-hidden>
                    <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={3} viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                    </svg>
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-fg">{perk.title}</p>
                    <p className="mt-0.5 text-sm text-fg-muted">{perk.text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <LoginDialog open={loginOpen} onClose={() => setLoginOpen(false)} />
    </>
  );
}
