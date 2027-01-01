"use client";

import { useEffect, useId, useRef } from "react";
import { closesLabel, conversationTitle } from "../lib/format";
import type { Conversation } from "../types";
import { ChatThread } from "./ChatThread";

/** Matches Tailwind's `lg`: from here up the panel sits beside the page. */
const DESKTOP_QUERY = "(min-width: 64rem)";

interface ChatPanelProps {
  /** The trip's conversations the viewer takes part in. */
  conversations: Conversation[];
  activeId: string;
  userId: string;
  loading: boolean;
  onSelect: (conversationId: string) => void;
  onClose: () => void;
}

/**
 * The open conversation: a side panel beside the trip on desktop, a full-screen
 * sheet on phones. A native <dialog> gives it focus handling; on phones it is
 * modal, on desktop the page stays usable.
 */
export function ChatPanel({ conversations, activeId, userId, loading, onSelect, onClose }: ChatPanelProps) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const active = conversations.find((c) => c.id === activeId);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || dialog.open) return;
    const opener = document.activeElement;
    if (window.matchMedia(DESKTOP_QUERY).matches) dialog.show();
    else dialog.showModal();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => {
        // A modal dialog reports Escape through onCancel.
        if (e.key === "Escape" && !ref.current?.matches(":modal")) onClose();
      }}
      className="fixed inset-0 z-50 m-0 h-dvh max-h-none w-full max-w-none flex-col border-0 bg-raised p-0 text-fg open:flex open:animate-fade-up lg:top-16 lg:left-auto lg:h-[calc(100dvh-4rem)] lg:w-96 lg:border-l lg:border-line lg:shadow-2xl"
    >
      <header className="flex shrink-0 items-start justify-between gap-3 border-b border-line px-4 py-3">
        <div className="min-w-0">
          <h2 id={titleId} className="truncate font-display text-base font-bold text-fg">
            {active ? conversationTitle(active, userId) : "Chat"}
          </h2>
          {active ? <p className="text-xs text-fg-muted">{closesLabel(active.trip.closes_at)}</p> : null}
        </div>
        <button type="button" onClick={onClose} className="btn btn-secondary shrink-0 px-3 py-1.5 text-xs">
          Close
        </button>
      </header>

      {conversations.length > 1 ? (
        <nav aria-label="Conversations" className="no-scrollbar flex shrink-0 gap-2 overflow-x-auto border-b border-line px-4 py-2">
          {conversations.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-current={c.id === activeId}
              onClick={() => onSelect(c.id)}
              className={`shrink-0 cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold ${
                c.id === activeId ? "border-emerald-500/50 bg-emerald-500/15 text-accent" : "border-line text-fg-secondary hover:text-fg"
              }`}
            >
              {conversationTitle(c, userId)}
              {c.unread > 0 && c.id !== activeId ? <span className="ml-1.5 text-warning">{c.unread}</span> : null}
            </button>
          ))}
        </nav>
      ) : null}

      {active ? (
        <ChatThread key={active.id} conversation={active} userId={userId} />
      ) : (
        <p className="p-4 text-sm text-fg-muted">{loading ? "Loading chat…" : "This chat is no longer available."}</p>
      )}
    </dialog>
  );
}
