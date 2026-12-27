"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ACCEPT_ATTRIBUTE, ACCEPTED_FORMATS_LABEL, formatBytes, MAX_UPLOAD_BYTES } from "../lib/image";
import { FieldError, panelClass } from "./formParts";

/** What the form knows about the stored photo. */
export interface CoverPhoto {
  previewUrl: string;
  width: number;
  height: number;
  bytes: number;
  originalBytes: number;
  type: string;
}

/** Cover photo: processed and uploaded as soon as it is picked. */
export type CoverState =
  | { status: "empty" }
  | { status: "processing" }
  | { status: "uploading"; photo: CoverPhoto }
  | { status: "ready"; photo: CoverPhoto; key: string }
  | { status: "error"; message: string };

interface CoverImageFieldProps {
  id: string;
  cover: CoverState;
  /** API error for cover_image_key, if any. */
  error?: string;
  onPick: (file: File) => void;
  onRemove: () => void;
}

/** The attach box, empty or holding the photo: same size either way. */
const boxClass =
  "mt-4 flex h-28 w-full cursor-pointer items-center gap-4 overflow-hidden rounded-2xl border bg-raised/70 px-4 text-left transition-colors";

const menuItemClass =
  "flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-fg-secondary transition-colors hover:bg-tint/[0.06] hover:text-fg disabled:cursor-not-allowed disabled:opacity-50";

/**
 * The optional trip cover. A fixed-size box: empty, it invites a photo; with
 * one, it shows a thumbnail and the photo's details, and a click opens its
 * options (view full size, replace, remove). Full size never crops the photo,
 * and a small photo is shown at its real size, never stretched.
 */
export function CoverImageField({ id, cover, error, onPick, onRemove }: CoverImageFieldProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const viewerRef = useRef<HTMLDialogElement | null>(null);
  const menuWrapRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const errorId = `${id}-error`;
  const message = error ?? (cover.status === "error" ? cover.message : undefined);
  const photo = cover.status === "uploading" || cover.status === "ready" ? cover.photo : null;
  const uploading = cover.status === "uploading";

  // Close the options on an outside click.
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!menuWrapRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [menuOpen]);

  const pick = () => {
    setMenuOpen(false);
    inputRef.current?.click();
  };

  return (
    <div className={panelClass}>
      <p className="text-sm font-semibold text-fg">
        Trip Cover Image <span className="font-normal text-fg-subtle">(Optional)</span>
      </p>
      <p className="mt-0.5 text-sm text-fg-muted">Attach a destination or vehicle photo to display in Trip Details.</p>
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={ACCEPT_ATTRIBUTE}
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onPick(file);
          e.target.value = ""; // allow picking the same file again
        }}
      />

      {photo ? (
        <div
          ref={menuWrapRef}
          className="relative"
          onKeyDown={(e) => {
            if (!menuOpen) return;
            if (e.key === "Escape") {
              // Escape closes the options only, not the whole dialog.
              e.preventDefault();
              e.stopPropagation();
              setMenuOpen(false);
              triggerRef.current?.focus();
              return;
            }
            // Arrow keys, Home and End move between the options (the menu pattern).
            const items = [
              ...(menuWrapRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? []),
            ];
            const at = items.indexOf(document.activeElement as HTMLButtonElement);
            const next =
              e.key === "ArrowDown" ? (at + 1) % items.length
              : e.key === "ArrowUp" ? (at - 1 + items.length) % items.length
              : e.key === "Home" ? 0
              : e.key === "End" ? items.length - 1
              : -1;
            if (next >= 0 && items.length) {
              e.preventDefault();
              items[next].focus();
            }
          }}
        >
          <button
            ref={triggerRef}
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-controls={menuId}
            aria-describedby={message ? errorId : undefined}
            className={`${boxClass} ${
              menuOpen ? "border-emerald-500/60" : "border-tint/[0.12] hover:border-emerald-500/50"
            }`}
          >
            <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-tint/[0.1] bg-sunken">
              {/* Local blob: URL, which next/image can't optimise. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.previewUrl} alt="" className="h-full w-full object-cover" />
              {uploading ? (
                <span className="absolute inset-0 flex items-center justify-center bg-black/50">
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden />
                </span>
              ) : null}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-fg">
                {uploading ? "Uploading photo…" : "Photo attached"}
              </span>
              <span className="line-clamp-2 text-sm text-fg-muted">
                {photo.width} × {photo.height} px · {formatBytes(photo.bytes)} {photo.type}
                {photo.originalBytes > photo.bytes ? (
                  <span className="text-fg-subtle"> · compressed from {formatBytes(photo.originalBytes)}</span>
                ) : null}
              </span>
            </span>
            <svg className="h-5 w-5 shrink-0 text-fg-subtle" fill="currentColor" viewBox="0 0 24 24" aria-hidden>
              <circle cx="12" cy="5" r="1.7" />
              <circle cx="12" cy="12" r="1.7" />
              <circle cx="12" cy="19" r="1.7" />
            </svg>
          </button>

          {menuOpen ? (
            <div
              id={menuId}
              role="menu"
              aria-label="Cover photo options"
              className="glass-panel absolute top-full right-0 z-10 mt-2 w-56 rounded-xl p-1.5"
            >
              <button
                type="button"
                role="menuitem"
                autoFocus
                onClick={() => {
                  setMenuOpen(false);
                  viewerRef.current?.showModal();
                }}
                className={menuItemClass}
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
                </svg>
                View full size
              </button>
              <button type="button" role="menuitem" onClick={pick} disabled={uploading} className={menuItemClass}>
                <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v6h6M20 20v-6h-6M5.6 15a7 7 0 0011.8 2.4L20 14M4 10l2.6-3.4A7 7 0 0118.4 9" />
                </svg>
                Replace photo
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onRemove();
                }}
                className={`${menuItemClass} hover:text-danger`}
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3" />
                </svg>
                Remove
              </button>
            </div>
          ) : null}

          <dialog
            ref={viewerRef}
            aria-label="Cover photo, full size"
            onClick={() => viewerRef.current?.close()}
            className="m-auto max-h-none max-w-none overflow-visible bg-transparent p-0 backdrop:bg-black/85 backdrop:backdrop-blur-sm"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={photo.previewUrl}
              alt="Trip cover, full size"
              width={photo.width}
              height={photo.height}
              className="h-auto max-h-[88dvh] w-auto max-w-[94vw] cursor-zoom-out rounded-xl object-contain shadow-2xl"
            />
            <button
              type="button"
              onClick={() => viewerRef.current?.close()}
              aria-label="Close"
              className="fixed top-4 right-4 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-black/60 text-white backdrop-blur transition-colors hover:bg-black/80"
            >
              <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </dialog>
        </div>
      ) : (
        <button
          type="button"
          onClick={pick}
          disabled={cover.status === "processing"}
          aria-describedby={message ? errorId : undefined}
          className={`${boxClass} border-dashed border-tint/[0.16] hover:border-emerald-500/60 hover:bg-emerald-500/[0.06] disabled:cursor-wait`}
        >
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-accent">
            {cover.status === "processing" ? (
              <span className="h-5 w-5 animate-spin rounded-full border-2 border-current/30 border-t-current" aria-hidden />
            ) : (
              <svg className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24" aria-hidden>
                <rect x="3" y="5" width="18" height="14" rx="2" />
                <circle cx="8.5" cy="10" r="1.5" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 16l-5-5-6 6-2-2-5 5" />
              </svg>
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-fg">
              {cover.status === "processing" ? "Preparing photo…" : "Attach a trip photo"}
            </span>
            <span className="line-clamp-2 text-sm text-fg-muted">
              {ACCEPTED_FORMATS_LABEL} · up to {formatBytes(MAX_UPLOAD_BYTES)} (larger photos are compressed)
            </span>
          </span>
        </button>
      )}
      <p className="sr-only" aria-live="polite">
        {cover.status === "processing"
          ? "Preparing photo"
          : cover.status === "uploading"
            ? "Uploading photo"
            : cover.status === "ready"
              ? "Photo attached"
              : ""}
      </p>
      <FieldError id={errorId} message={message} />
    </div>
  );
}
