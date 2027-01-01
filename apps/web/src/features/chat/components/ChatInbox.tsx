"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { useSession } from "@/features/auth/hooks/useSession";
import { useConversations } from "../hooks/useConversations";
import { tripChatUrl } from "../lib/chatUrl";
import { conversationTitle, previewText, totalUnread } from "../lib/format";

/** Header inbox: every open conversation, so a host learns of new join requests. */
export function ChatInbox() {
  const session = useSession();
  return session.status === "authenticated" ? <Inbox userId={session.user.id} /> : null;
}

function Inbox({ userId }: { userId: string }) {
  const { conversations, loading, failed } = useConversations(userId);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const panelId = useId();
  const unread = totalUnread(conversations);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={root}>
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`Messages${unread > 0 ? `, ${unread} unread` : ""}`}
        className="relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-tint/[0.1] bg-tint/[0.04] text-fg-secondary transition-colors hover:border-emerald-400/45 hover:text-fg"
      >
        <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24" aria-hidden>
          <path strokeLinecap="round" strokeLinejoin="round" d="M8 10.5h8M8 14h5m-9 6l1.3-3.9A8 8 0 1112 20a8 8 0 01-3.6-.85L4 20z" />
        </svg>
        {unread > 0 ? (
          <span aria-hidden className="absolute -top-1 -right-1 min-w-4 rounded-full bg-emerald-500 px-1 text-center text-[10px] font-bold text-slate-950">
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </button>

      {open ? (
        <div id={panelId} className="glass-panel absolute top-full right-2 z-50 w-[min(20rem,calc(100vw-1rem))] overflow-hidden rounded-2xl">
          <p className="border-b border-tint/[0.07] px-4 py-3 text-sm font-semibold text-fg">Trip messages</p>
          {conversations.length === 0 ? (
            <p className="px-4 py-4 text-xs text-fg-muted">
              {loading ? "Loading…" : failed ? "Couldn't load your messages." : "Join requests and crew chats of your open trips show up here."}
            </p>
          ) : (
            <ul className="scroll-rounded max-h-96 overflow-y-auto p-1.5">
              {conversations.map((c) => (
                <li key={c.id}>
                  <Link href={tripChatUrl(c.trip.id, c.id)} onClick={() => setOpen(false)} className="block rounded-xl px-3 py-2 hover:bg-tint/[0.06]">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-fg">{conversationTitle(c, userId)}</span>
                      {c.unread > 0 ? <span className="rounded-full bg-emerald-500 px-1.5 text-[10px] font-bold text-slate-950">{c.unread}</span> : null}
                    </span>
                    <span className="block truncate text-[11px] text-fg-subtle">
                      {c.trip.origin_name} → {c.trip.destination_name}
                    </span>
                    <span className="block truncate text-xs text-fg-muted">{previewText(c, userId)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
