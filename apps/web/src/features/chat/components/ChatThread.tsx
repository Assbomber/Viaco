"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AutoGrowTextarea } from "@/components/ui/AutoGrowTextarea";
import { ApiError } from "@/lib/api/client";
import { deleteMessage, markRead, reportMessage } from "../api/chat";
import { useMessages } from "../hooks/useMessages";
import { messageTime } from "../lib/format";
import { emitChat } from "../lib/signals";
import type { ChatMessage, Conversation } from "../types";

const MAX_LENGTH = 2000;
const actionClass = "cursor-pointer text-[11px] font-semibold text-fg-subtle underline-offset-2 hover:text-fg hover:underline";

/** Messages of a conversation and the box to write in. Key it by conversation id. */
export function ChatThread({ conversation, userId }: { conversation: Conversation; userId: string }) {
  const { status, messages, hasOlder, loadOlder, send, refresh } = useMessages(conversation.id);
  const [notice, setNotice] = useState<string | null>(null);
  const [reported, setReported] = useState<ReadonlySet<number>>(new Set());
  const scroller = useRef<HTMLDivElement | null>(null);
  const newestId = messages.at(-1)?.id ?? 0;
  const moderator = conversation.kind === "crew" && conversation.trip.host_id === userId;

  // Follow new messages, but not when older ones are added above.
  useLayoutEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [newestId]);

  useEffect(() => {
    if (conversation.unread === 0 || newestId === 0 || document.hidden) return;
    markRead(conversation.id, newestId)
      .then(() => emitChat({ type: "read" }))
      .catch(() => {
        // Only the unread badge is affected; the next change retries.
      });
  }, [conversation.id, conversation.unread, newestId]);

  const run = async (action: () => Promise<void>) => {
    setNotice(null);
    try {
      await action();
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : "Something went wrong. Try again.");
    }
  };

  if (status === "loading") {
    return (
      <p className="flex-1 p-4 text-sm text-fg-muted" aria-busy="true">
        Loading messages…
      </p>
    );
  }
  if (status !== "ready") {
    return (
      <div role="alert" className="flex-1 p-4 text-sm text-fg-muted">
        <p>{status === "gone" ? "This chat is no longer available." : "Couldn't load the messages."}</p>
        {status === "error" ? (
          <button type="button" onClick={() => void refresh()} className="btn btn-secondary mt-3 px-3 py-2 text-xs">
            Try again
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <>
      <div ref={scroller} role="log" aria-label="Messages" className="scroll-rounded min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-4 py-3">
        {hasOlder ? (
          <button type="button" onClick={() => void run(loadOlder)} className={`${actionClass} mx-auto block`}>
            Load earlier messages
          </button>
        ) : null}
        {messages.length === 0 ? <p className="py-6 text-center text-sm text-fg-muted">No messages yet. Say hello.</p> : null}
        {messages.map((message) =>
          message.kind === "trip_update" ? (
            <p key={message.id} className="mx-auto max-w-[90%] rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-center text-xs text-fg-secondary">
              {message.body}
              <time dateTime={message.created_at} className="mt-0.5 block text-[11px] text-fg-subtle">
                {messageTime(message.created_at)}
              </time>
            </p>
          ) : (
            <Bubble
              key={message.id}
              message={message}
              own={message.sender.id === userId}
              canDelete={conversation.writable && (message.sender.id === userId || moderator)}
              reported={reported.has(message.id)}
              onDelete={() =>
                void run(async () => {
                  await deleteMessage(message.id);
                  await refresh();
                })
              }
              onReport={() =>
                void run(async () => {
                  await reportMessage(message.id);
                  setReported((prev) => new Set(prev).add(message.id));
                })
              }
            />
          ),
        )}
      </div>
      {notice ? (
        <p role="alert" className="px-4 pb-1 text-xs text-danger">
          {notice}
        </p>
      ) : null}
      {conversation.writable ? (
        <Composer onSend={send} />
      ) : (
        <p className="border-t border-line px-4 py-3 text-xs text-fg-muted">This request has been decided, so the conversation is read-only.</p>
      )}
    </>
  );
}

function Bubble({
  message,
  own,
  canDelete,
  reported,
  onDelete,
  onReport,
}: {
  message: ChatMessage;
  own: boolean;
  canDelete: boolean;
  reported: boolean;
  onDelete: () => void;
  onReport: () => void;
}) {
  return (
    <div className={`flex flex-col ${own ? "items-end" : "items-start"}`}>
      <div
        className={`max-w-[85%] rounded-2xl border px-3 py-2 ${
          own ? "rounded-tr-sm border-emerald-500/30 bg-emerald-500/15" : "rounded-tl-sm border-line bg-tint/[0.04]"
        }`}
      >
        {own ? null : <p className="text-xs font-semibold text-accent">{message.sender.name}</p>}
        {message.deleted ? (
          <p className="text-sm text-fg-subtle italic">Message deleted</p>
        ) : (
          <p className="text-sm break-words whitespace-pre-wrap text-fg">{message.body}</p>
        )}
      </div>
      <p className="mt-0.5 flex gap-2 px-1 text-[11px] text-fg-subtle">
        <time dateTime={message.created_at}>{messageTime(message.created_at)}</time>
        {!message.deleted && canDelete ? (
          <button type="button" onClick={onDelete} className={actionClass}>
            Delete
          </button>
        ) : null}
        {!message.deleted && !own ? (
          <button type="button" onClick={onReport} disabled={reported} className={actionClass}>
            {reported ? "Reported" : "Report"}
          </button>
        ) : null}
      </p>
    </div>
  );
}

function Composer({ onSend }: { onSend: (clientMsgId: string, body: string) => Promise<void> }) {
  // The id stays with the draft, so retrying a failed send can't post it twice.
  const [draft, setDraft] = useState(() => ({ id: crypto.randomUUID(), body: "" }));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const body = draft.body.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    try {
      await onSend(draft.id, body);
      // Keep anything typed while the message was on its way.
      setDraft((current) => (current.id === draft.id ? { id: crypto.randomUUID(), body: "" } : current));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn't send. Try again.");
    } finally {
      setSending(false);
    }
  };

  return (
    <form
      className="border-t border-line px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {error ? (
        <p role="alert" className="mb-2 text-xs text-danger">
          {error}
        </p>
      ) : null}
      <div className="flex items-end gap-2">
        <AutoGrowTextarea
          aria-label="Message"
          placeholder="Write a message…"
          rows={1}
          maxLength={MAX_LENGTH}
          value={draft.body}
          onChange={(e) => setDraft({ id: crypto.randomUUID(), body: e.target.value })}
          onKeyDown={(e) => {
            // Enter sends; Shift+Enter and IME composition add to the text.
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            void submit();
          }}
          className="field max-h-32 min-h-10 min-w-0 flex-1 rounded-xl px-3 py-2 text-sm"
        />
        <button type="submit" disabled={sending || !draft.body.trim()} className="btn btn-primary min-h-10 px-4 text-sm font-bold">
          {sending ? "Sending…" : "Send"}
        </button>
      </div>
    </form>
  );
}
