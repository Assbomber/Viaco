"use client";

import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  ACCEPT_ATTRIBUTE,
  ACCEPTED_FORMATS_LABEL,
  clampAdjust,
  COVER_ASPECT,
  coverLayout,
  DEFAULT_ADJUST,
  formatBytes,
  MAX_UPLOAD_BYTES,
  MAX_ZOOM,
  MIN_ZOOM,
  type CoverAdjust,
  type CoverSource,
} from "../lib/image";
import { FieldError, panelClass, panelHelpClass, panelTitleClass } from "./formParts";

/** The optional trip cover, as the form holds it. It is rendered and uploaded on publish. */
export type CoverState =
  | { status: "empty" }
  | { status: "loading" }
  | { status: "ready"; source: CoverSource; adjust: CoverAdjust }
  | { status: "error"; message: string };

interface CoverImageFieldProps {
  id: string;
  cover: CoverState;
  /** API or upload error for the cover, if any. */
  error?: string;
  onPick: (file: File) => void;
  onAdjust: (adjust: CoverAdjust) => void;
  onRemove: () => void;
}

/** Arrow keys move the photo by this fraction of the frame. */
const KEY_STEP = 0.02;
const ZOOM_STEP = 0.05;

type FrameHandlers = {
  onPointerDown: (e: PointerEvent<HTMLDivElement>) => void;
  onPointerMove: (e: PointerEvent<HTMLDivElement>) => void;
  onPointerUp: (e: PointerEvent<HTMLDivElement>) => void;
  onPointerCancel: (e: PointerEvent<HTMLDivElement>) => void;
  onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void;
};

/**
 * "Trip Cover Image (Optional)", as in the prototype: an attach box, then a
 * fixed 5:2 frame the host drags the photo in, with Zoom, Fill / Fit and
 * Reset. What the frame shows is exactly what is stored (lib/image.ts
 * renderCover), so the trip page and cards show the same framing.
 */
export function CoverImageField({ id, cover, error, onPick, onAdjust, onRemove }: CoverImageFieldProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const drag = useRef<{ pointerId: number; startX: number; startY: number; from: CoverAdjust } | null>(null);
  const [dragging, setDragging] = useState(false);
  const errorId = `${id}-error`;
  const message = error ?? (cover.status === "error" ? cover.message : undefined);
  const ready = cover.status === "ready" ? cover : null;

  const pick = () => inputRef.current?.click();

  const update = (next: CoverAdjust) => {
    if (!ready) return;
    onAdjust(clampAdjust(ready.source.bitmap.width, ready.source.bitmap.height, next));
  };

  const frameHandlers: FrameHandlers = {
    onPointerDown: (e) => {
      if (!ready || (e.pointerType === "mouse" && e.button !== 0)) return;
      if ((e.target as HTMLElement).closest("button")) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, from: ready.adjust };
      setDragging(true);
    },
    onPointerMove: (e) => {
      const d = drag.current;
      if (!d || d.pointerId !== e.pointerId) return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      update({
        ...d.from,
        x: d.from.x + (e.clientX - d.startX) / rect.width,
        y: d.from.y + (e.clientY - d.startY) / rect.height,
      });
    },
    onPointerUp: (e) => endDrag(e),
    onPointerCancel: (e) => endDrag(e),
    onKeyDown: (e) => {
      if (!ready || e.target !== e.currentTarget) return;
      const a = ready.adjust;
      const moves: Record<string, Partial<CoverAdjust>> = {
        ArrowLeft: { x: a.x - KEY_STEP },
        ArrowRight: { x: a.x + KEY_STEP },
        ArrowUp: { y: a.y - KEY_STEP },
        ArrowDown: { y: a.y + KEY_STEP },
        "+": { zoom: Math.min(MAX_ZOOM, a.zoom + ZOOM_STEP) },
        "=": { zoom: Math.min(MAX_ZOOM, a.zoom + ZOOM_STEP) },
        "-": { zoom: Math.max(MIN_ZOOM, a.zoom - ZOOM_STEP) },
      };
      const move = moves[e.key];
      if (!move) return;
      e.preventDefault();
      update({ ...a, ...move });
    },
  };

  function endDrag(e: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId !== e.pointerId) return;
    drag.current = null;
    setDragging(false);
  }

  return (
    <div className={`${panelClass} space-y-2.5`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className={panelTitleClass}>
            Trip Cover Image <span className="font-normal text-fg-subtle">(Optional)</span>
          </p>
          <p className={panelHelpClass}>Attach a destination or vehicle photo to display in Trip Details.</p>
        </div>
        {ready ? (
          <button
            type="button"
            onClick={onRemove}
            className="shrink-0 cursor-pointer rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-danger transition-colors hover:bg-rose-500/20"
          >
            Remove ✕
          </button>
        ) : null}
      </div>

      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={ACCEPT_ATTRIBUTE}
        className="sr-only"
        tabIndex={-1}
        aria-label="Trip cover photo"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onPick(file);
          e.target.value = ""; // allow picking the same file again
        }}
      />

      {ready ? (
        <CoverEditor
          cover={ready}
          dragging={dragging}
          onPick={pick}
          onAdjust={update}
          onReset={() => onAdjust(DEFAULT_ADJUST)}
          frameHandlers={frameHandlers}
        />
      ) : (
        <button
          type="button"
          onClick={pick}
          disabled={cover.status === "loading"}
          aria-describedby={message ? errorId : undefined}
          className="flex w-full cursor-pointer items-center gap-3 rounded-xl border border-dashed border-tint/[0.16] bg-raised/70 px-4 py-4 text-left transition-colors hover:border-emerald-500/60 hover:bg-emerald-500/[0.06] disabled:cursor-wait"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/15 text-accent">
            {cover.status === "loading" ? (
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-current/30 border-t-current" aria-hidden />
            ) : (
              <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24" aria-hidden>
                <rect x="3" y="5" width="18" height="14" rx="2" />
                <circle cx="8.5" cy="10" r="1.5" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M21 16l-5-5-6 6-2-2-5 5" />
              </svg>
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-semibold text-fg">
              {cover.status === "loading" ? "Opening photo…" : "Click to attach a trip photo"}
            </span>
            <span className="block text-[11px] text-fg-muted">
              {ACCEPTED_FORMATS_LABEL} · saved under {formatBytes(MAX_UPLOAD_BYTES)} (we compress it)
            </span>
          </span>
        </button>
      )}

      <p className="sr-only" aria-live="polite">
        {cover.status === "loading" ? "Opening photo" : ready ? "Photo attached. Drag to reposition." : ""}
      </p>
      <FieldError id={errorId} message={message} />
    </div>
  );
}

/**
 * The photo as framed, filling its parent (which must be `relative overflow-hidden`
 * at the cover's 5:2 aspect). The same geometry renders the uploaded cover.
 */
export function FramedCover({ source, adjust, alt }: { source: CoverSource; adjust: CoverAdjust; alt: string }) {
  const { w, h } = coverLayout(source.bitmap.width, source.bitmap.height, adjust);
  return (
    <>
      {adjust.fit === "fit" ? (
        // Fit: the empty space shows the photo itself, blurred and darkened (as stored).
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={source.url}
          alt=""
          draggable={false}
          className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover blur-xl brightness-[0.55]"
        />
      ) : null}
      {/* Local blob: URL, which next/image can't optimise. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={source.url}
        alt={alt}
        draggable={false}
        style={{
          width: `${w * 100}%`,
          height: `${h * 100}%`,
          left: `${50 + adjust.x * 100}%`,
          top: `${50 + adjust.y * 100}%`,
        }}
        className="pointer-events-none absolute max-w-none -translate-x-1/2 -translate-y-1/2"
      />
    </>
  );
}

interface CoverEditorProps {
  cover: Extract<CoverState, { status: "ready" }>;
  dragging: boolean;
  onPick: () => void;
  onAdjust: (adjust: CoverAdjust) => void;
  onReset: () => void;
  frameHandlers: FrameHandlers;
}

/** The framing view: the photo in the 5:2 frame, then Zoom, Fill / Fit and Reset. */
function CoverEditor({ cover, dragging, onPick, onAdjust, onReset, frameHandlers }: CoverEditorProps) {
  const { source, adjust } = cover;
  const zoomId = useId();
  const changed = adjust.fit !== DEFAULT_ADJUST.fit || adjust.zoom !== 1 || adjust.x !== 0 || adjust.y !== 0;
  const zoomPct = Math.round(adjust.zoom * 100);

  return (
    <div className="overflow-hidden rounded-xl border border-tint/[0.1] bg-raised">
      <div
        {...frameHandlers}
        tabIndex={0}
        role="group"
        aria-label="Cover photo framing. Drag or use the arrow keys to move the photo; plus and minus zoom."
        style={{ aspectRatio: String(COVER_ASPECT) }}
        className={`relative w-full touch-none overflow-hidden bg-sunken outline-none select-none focus-visible:ring-2 focus-visible:ring-emerald-500/70 focus-visible:ring-inset ${
          dragging ? "cursor-grabbing" : "cursor-grab"
        }`}
      >
        <FramedCover source={source} adjust={adjust} alt="Trip cover preview" />

        {/* Rule-of-thirds grid while dragging. */}
        <div
          aria-hidden
          className={`pointer-events-none absolute inset-0 transition-opacity duration-150 ${dragging ? "opacity-100" : "opacity-0"}`}
        >
          <div className="absolute inset-y-0 left-1/3 w-px bg-white/35" />
          <div className="absolute inset-y-0 left-2/3 w-px bg-white/35" />
          <div className="absolute inset-x-0 top-1/3 h-px bg-white/35" />
          <div className="absolute inset-x-0 top-2/3 h-px bg-white/35" />
        </div>

        <span className="pointer-events-none absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/60 px-2.5 py-1 text-[10px] font-semibold text-white backdrop-blur-md">
          <svg className="h-3 w-3 text-emerald-400" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" />
          </svg>
          Drag to reposition
        </span>

        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-3 pt-6 pb-2">
          <span className="min-w-0 truncate text-[11px] font-medium text-white/90">{source.name}</span>
          <button
            type="button"
            onClick={onPick}
            className="shrink-0 cursor-pointer rounded-lg border border-white/20 bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-md transition-colors hover:bg-white/25"
          >
            Change Photo
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 border-t border-tint/[0.08] px-3 py-2.5">
        <div className="min-w-[10rem] flex-1">
          <div className="mb-1 flex items-center justify-between text-[11px]">
            <label htmlFor={zoomId} className="font-medium text-fg-secondary">
              Zoom
            </label>
            <span className="font-semibold text-accent tabular-nums" aria-hidden>
              {zoomPct}%
            </span>
          </div>
          <input
            id={zoomId}
            type="range"
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            step={ZOOM_STEP}
            value={adjust.zoom}
            aria-valuetext={`${zoomPct}%`}
            onChange={(e) => onAdjust({ ...adjust, zoom: Number(e.target.value) })}
            className="h-1.5 w-full cursor-pointer accent-emerald-500"
          />
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <div role="group" aria-label="Photo size" className="flex rounded-lg border border-tint/[0.1] bg-tint/[0.04] p-0.5">
            {(["fill", "fit"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={adjust.fit === mode}
                title={mode === "fill" ? "Fill the frame (crops the photo)" : "Show the whole photo"}
                onClick={() => onAdjust({ ...adjust, fit: mode, x: 0, y: 0 })}
                className={`cursor-pointer rounded-md px-3 py-1 text-[11px] font-semibold transition-colors ${
                  adjust.fit === mode ? "bg-emerald-500/20 text-accent" : "text-fg-secondary hover:text-fg"
                }`}
              >
                {mode === "fill" ? "Fill" : "Fit"}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onReset}
            disabled={!changed}
            className="cursor-pointer rounded-lg border border-tint/[0.1] bg-tint/[0.04] px-2.5 py-1.5 text-[11px] font-semibold text-fg-secondary transition-colors hover:text-fg disabled:cursor-default disabled:opacity-40"
          >
            Reset
          </button>
        </div>
      </div>
    </div>
  );
}
