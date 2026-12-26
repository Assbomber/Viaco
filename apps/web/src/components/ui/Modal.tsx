"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

const WIDTHS = { sm: "max-w-sm", md: "max-w-lg", lg: "max-w-2xl" } as const;

interface ModalProps {
  open: boolean;
  onClose: () => void;
  /** Runs just before the modal opens (e.g. read the clock for date limits). */
  onOpen?: () => void;
  title: ReactNode;
  description?: ReactNode;
  /** Small icon shown in a badge beside the title. */
  icon?: ReactNode;
  size?: keyof typeof WIDTHS;
  /** Pinned under the scrolling body (actions); stays visible on long content. */
  footer?: ReactNode;
  children: ReactNode;
}

/**
 * The site's modal: native <dialog> (focus trap, Escape, inert page) with a
 * header (icon, title, description, close), a body that scrolls on its own,
 * and an optional pinned footer. Colours come from the theme tokens.
 *
 * For a form, give the <form> an id inside the body and point the footer's
 * submit button at it with form="<id>".
 */
export function Modal({ open, onClose, onOpen, title, description, icon, size = "lg", footer, children }: ModalProps) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const descriptionId = useId();
  // Where the last press started: a drag from inside (e.g. selecting text in a
  // field) that ends on the backdrop is not a backdrop click.
  const pressedBackdrop = useRef(false);
  const onOpenRef = useRef(onOpen);
  useEffect(() => {
    onOpenRef.current = onOpen;
  });

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      onOpenRef.current?.();
      dialog.showModal();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onClose={(e) => {
        // React passes nested dialogs' close events up (e.g. a photo viewer): only ours counts.
        if (e.target === e.currentTarget) onClose();
      }}
      onPointerDown={(e) => {
        pressedBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        // A click on the backdrop (the dialog element itself) closes it.
        if (e.target === e.currentTarget && pressedBackdrop.current) onClose();
        pressedBackdrop.current = false;
      }}
      className={`m-auto w-[calc(100%-2rem)] ${WIDTHS[size]} overflow-hidden rounded-3xl border border-tint/[0.08] bg-raised p-0 text-fg shadow-2xl shadow-black/40 backdrop:bg-black/70 backdrop:backdrop-blur-sm open:flex open:max-h-[calc(100dvh-2rem)] open:flex-col open:animate-fade-up`}
    >
      {/* Soft brand glow behind the header. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-[radial-gradient(ellipse_70%_100%_at_50%_0%,var(--dialog-glow),transparent)]"
      />

      <header className="relative flex shrink-0 items-start gap-3 border-b border-tint/[0.06] px-5 pt-5 pb-4 sm:gap-4 sm:px-8 sm:pt-7 sm:pb-5">
        {icon ? (
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-emerald-500/30 bg-gradient-to-b from-emerald-500/25 to-emerald-500/10 text-accent shadow-lg shadow-emerald-500/10">
            {icon}
          </span>
        ) : null}
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="font-display text-xl font-bold tracking-tight text-fg sm:text-2xl">
            {title}
          </h2>
          {description ? <p id={descriptionId} className="mt-1 text-sm text-fg-muted">
              {description}
            </p> : null}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="-mt-1 -mr-2 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-fg-muted transition-colors hover:bg-tint/[0.07] hover:text-fg"
        >
          <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </header>

      <div className="scroll-rounded relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-8 sm:py-6">{children}</div>

      {footer ? (
        // On phones the actions share the row evenly; from sm up they sit at the right.
        <footer className="relative flex shrink-0 items-center justify-end gap-3 border-t border-tint/[0.06] bg-raised px-5 py-4 *:flex-1 sm:px-8 sm:*:flex-none">
          {footer}
        </footer>
      ) : null}
    </dialog>
  );
}
