"use client";

import { useEffect, useState } from "react";
import { ToastBanner } from "@/components/ui/ToastBanner";
import { LoginDialog } from "@/features/auth/components/LoginDialog";
import { useSession } from "@/features/auth/hooks/useSession";
import type { Trip } from "../types";
import { HostRouteDialog } from "./HostRouteDialog";

const TOAST_MS = 4000;

interface HostRouteButtonProps {
  /** Smaller button for the map toolbar. */
  compact?: boolean;
}

/** "Host a Route": opens the publish form, or the login dialog when signed out. */
export function HostRouteButton({ compact = false }: HostRouteButtonProps) {
  const session = useSession();
  const [formOpen, setFormOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const handleClick = () => {
    if (session.status === "authenticated") setFormOpen(true);
    else setLoginOpen(true);
  };

  const handlePublished = (trip: Trip) => {
    setFormOpen(false);
    setToast(`Live on the radar: ${trip.origin.name} → ${trip.destination.name}`);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        disabled={session.status === "loading"}
        className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl whitespace-nowrap bg-emerald-400 font-semibold text-slate-950 shadow-lg shadow-emerald-500/25 transition-all hover:bg-emerald-300 active:scale-95 disabled:cursor-wait disabled:opacity-70 ${
          compact ? "px-2.5 py-1.5 text-xs" : "px-3.5 py-2 text-xs sm:px-4 sm:text-sm"
        }`}
      >
        <svg className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24" aria-hidden>
          <path strokeLinecap="round" d="M12 5v14M5 12h14" />
        </svg>
        Host a Route
      </button>

      <HostRouteDialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        onPublished={handlePublished}
        onUnauthorized={() => setLoginOpen(true)}
      />
      <LoginDialog open={loginOpen} onClose={() => setLoginOpen(false)} />
      <ToastBanner message={toast} />
    </>
  );
}
