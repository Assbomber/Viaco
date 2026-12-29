"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { ThemeSwitcher } from "@/components/theme/ThemeSwitcher";
import { useSession } from "../hooks/useSession";
import type { AuthUser } from "../types";
import { LoginDialog } from "./LoginDialog";

function Avatar({ user, size = "h-7 w-7" }: { user: AuthUser; size?: string }) {
  const label = user.name || user.email;
  if (user.avatar_url) {
    return (
      // Google avatar URLs are external and tiny; next/image adds nothing here.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={user.avatar_url} alt="" referrerPolicy="no-referrer" className={`${size} rounded-full object-cover`} />
    );
  }
  return (
    <span className={`${size} flex items-center justify-center rounded-full bg-emerald-500/20 text-xs font-semibold text-accent-soft`}>
      {label.charAt(0).toUpperCase()}
    </span>
  );
}

interface AccountMenuProps {
  /** Icon-only trigger for tight spaces such as the map toolbar. */
  compact?: boolean;
}

/** Header auth control: "Log in" when signed out, avatar menu when signed in. */
export function AccountMenu({ compact = false }: AccountMenuProps) {
  const session = useSession();
  const [loginOpen, setLoginOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuId = useId();

  // Close the panel on outside click, or on Escape (focus goes back to the avatar).
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setMenuOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  if (session.status === "loading") {
    return <div aria-hidden className={`animate-pulse rounded-full bg-tint/[0.06] ${compact ? "h-8 w-8" : "h-9 w-9"}`} />;
  }

  if (session.status === "anonymous") {
    return (
      <>
        <button
          type="button"
          onClick={() => setLoginOpen(true)}
          title="Log in"
          aria-label="Log in or sign up"
          className={
            compact
              ? "flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-dashed border-line bg-raised/90 text-fg-soft transition-colors hover:border-emerald-400/50 hover:text-accent-soft"
              : "inline-flex h-9 cursor-pointer items-center gap-2 rounded-full border border-tint/[0.1] bg-tint/[0.04] px-2 text-xs font-medium whitespace-nowrap text-fg-secondary transition-colors hover:border-emerald-400/45 hover:bg-tint/[0.08] hover:text-fg sm:pr-3.5 sm:pl-2"
          }
        >
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-tint/[0.08] text-fg-muted">
            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
            </svg>
          </span>
          {!compact ? <span className="hidden sm:inline">Log in</span> : null}
        </button>
        <LoginDialog open={loginOpen} onClose={() => setLoginOpen(false)} />
      </>
    );
  }

  const { user } = session;
  const handleSignOut = async () => {
    setError(null);
    try {
      await session.signOut();
      setMenuOpen(false);
    } catch {
      setError("Couldn't log out. Please try again.");
    }
  };

  return (
    <div ref={menuRef} className="relative">
      {/* A disclosure (button + panel), not an ARIA menu: the panel mixes the
          profile, the theme choice and actions, and Tab moves through them. */}
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setMenuOpen((v) => !v)}
        title={user.name || user.email}
        aria-expanded={menuOpen}
        aria-controls={menuId}
        aria-label={`Account menu for ${user.name || user.email}`}
        className="flex cursor-pointer items-center justify-center rounded-full border border-tint/[0.12] bg-tint/[0.04] p-0.5 transition-all hover:border-emerald-400/60 hover:ring-2 hover:ring-emerald-400/20"
      >
        <Avatar user={user} size={compact ? "h-7 w-7" : "h-8 w-8"} />
      </button>

      {menuOpen ? (
        <div
          id={menuId}
          className="glass-panel absolute top-full right-0 z-50 mt-2 w-64 overflow-hidden rounded-2xl"
        >
          <div className="flex items-center gap-3 border-b border-tint/[0.07] px-4 py-3">
            <Avatar user={user} size="h-9 w-9" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-fg">{user.name || "Traveler"}</p>
              <p className="truncate text-xs text-fg-muted">{user.email}</p>
            </div>
          </div>
          {error ? <p className="px-4 pt-3 text-xs text-danger" role="alert">{error}</p> : null}
          <div className="border-b border-tint/[0.07] py-3">
            <ThemeSwitcher />
          </div>
          <div className="p-1.5">
            <Link
              href="/profile"
              onClick={() => setMenuOpen(false)}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-fg-secondary transition-colors hover:bg-tint/[0.06] hover:text-fg"
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
              </svg>
              My profile
            </Link>
            <button
              type="button"
              onClick={handleSignOut}
              disabled={session.signingOut}
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm text-fg-secondary transition-colors hover:bg-tint/[0.06] hover:text-fg disabled:opacity-50"
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15m3 0l3-3m0 0l-3-3m3 3H9" />
              </svg>
              {session.signingOut ? "Logging out…" : "Log out"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
