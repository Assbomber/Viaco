"use client";

import { previewText, recentSpeaker, totalUnread } from "../lib/format";
import type { Conversation, Person } from "../types";
import { Avatar } from "./Avatar";

const MAX_FACES = 5;

interface CampfireDockProps {
  crew: Person[];
  crewChat: Conversation;
  /** All of the trip's conversations, for the unread count. */
  conversations: Conversation[];
  userId: string;
  onOpen: (conversationId: string) => void;
}

/**
 * The crew gathered at the bottom of the trip page: whoever spoke recently
 * lights up and the latest line is shown. Tapping it opens the chat.
 */
export function CampfireDock({ crew, crewChat, conversations, userId, onOpen }: CampfireDockProps) {
  const speaker = recentSpeaker(crewChat);
  const unread = totalUnread(conversations);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <button
        type="button"
        onClick={() => onOpen(crewChat.id)}
        aria-label={`Open crew chat${unread > 0 ? `, ${unread} unread` : ""}`}
        className="pointer-events-auto flex w-full max-w-xl cursor-pointer items-center gap-3 rounded-full border border-emerald-500/40 bg-raised/95 py-2 pr-3 pl-3 text-left shadow-2xl shadow-black/30 backdrop-blur-xl transition-colors hover:border-emerald-400"
      >
        <span className="flex shrink-0 -space-x-2">
          {crew.slice(0, MAX_FACES).map((person) => (
            <Avatar
              key={person.id}
              person={person}
              className={`h-9 w-9 ring-2 ${person.id === speaker ? "ring-emerald-400 shadow-[0_0_12px_var(--accent)]" : "ring-raised"}`}
            />
          ))}
          {crew.length > MAX_FACES ? (
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-elevated text-xs font-bold text-fg-secondary ring-2 ring-raised">
              +{crew.length - MAX_FACES}
            </span>
          ) : null}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-bold text-accent">Crew chat</span>
          <span className="block truncate text-sm text-fg-secondary">{previewText(crewChat, userId)}</span>
        </span>
        {unread > 0 ? (
          <span aria-hidden className="shrink-0 rounded-full bg-emerald-500 px-2 py-0.5 text-xs font-bold text-slate-950">
            {unread}
          </span>
        ) : null}
      </button>
    </div>
  );
}
