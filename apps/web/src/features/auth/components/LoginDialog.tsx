"use client";

import { useEffect, useRef, useState } from "react";
import { getGoogleLoginUrl } from "../api";

interface LoginDialogProps {
  open: boolean;
  onClose: () => void;
}

/**
 * "Log in or sign up" dialog. Google sign-in covers both: the first sign-in
 * creates the account. Built on native <dialog> for focus trapping, Escape to
 * close and an inert background.
 */
export function LoginDialog({ open, onClose }: LoginDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [redirecting, setRedirecting] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="login-dialog-title"
      onClose={onClose}
      onClick={(e) => {
        // Click on the backdrop (the dialog element itself) closes it.
        if (e.target === e.currentTarget) onClose();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-white/[0.1] bg-obsidian-800 p-0 text-slate-50 shadow-2xl backdrop:bg-black/75 backdrop:backdrop-blur-sm open:animate-fade-up"
    >
      <div className="p-6">
        <div className="mb-1 flex items-start justify-between gap-4">
          <div>
            <h2 id="login-dialog-title" className="font-display text-lg font-bold text-white">
              Join Viaco
            </h2>
            <p className="mt-0.5 text-sm text-slate-400">Log in or create your account</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="cursor-pointer rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-white/[0.07] hover:text-white"
          >
            <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <ul className="my-5 space-y-2 text-sm text-slate-300">
          {["Request seats on live routes", "Host your own route", "Get verified and earn vouches"].map((item) => (
            <li key={item} className="flex items-center gap-2.5">
              <svg className="h-4 w-4 shrink-0 text-emerald-400" fill="none" stroke="currentColor" strokeWidth={2.5} viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
              </svg>
              {item}
            </li>
          ))}
        </ul>

        <a
          href={getGoogleLoginUrl()}
          onClick={() => setRedirecting(true)}
          aria-busy={redirecting}
          autoFocus
          className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 shadow-lg transition-all hover:bg-slate-100 active:scale-[0.99]"
        >
          {redirecting ? (
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-slate-900" aria-hidden />
          ) : (
            <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden>
              <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87Z" />
              <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.94-2.91l-3.88-3c-1.08.72-2.45 1.16-4.06 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.09A12 12 0 0 0 12 24Z" />
              <path fill="#FBBC05" d="M5.28 14.29a7.2 7.2 0 0 1 0-4.58V6.62H1.29a12 12 0 0 0 0 10.76l3.99-3.09Z" />
              <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.62l3.99 3.09c.95-2.85 3.6-4.96 6.72-4.96Z" />
            </svg>
          )}
          <span>{redirecting ? "Redirecting to Google…" : "Continue with Google"}</span>
        </a>

        <p className="mt-4 text-center text-[11px] leading-relaxed text-slate-500">
          Browsing routes never needs an account. We only use your name, email and photo from
          Google.
        </p>
      </div>
    </dialog>
  );
}
