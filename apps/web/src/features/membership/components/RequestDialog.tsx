"use client";

import { useState } from "react";
import { AutoGrowTextarea } from "@/components/ui/AutoGrowTextarea";
import { Modal } from "@/components/ui/Modal";
import { ApiError } from "@/lib/api/client";
import { requestToJoin } from "../api";

interface RequestDialogProps {
  tripId: string;
  hostName: string;
  onClose: () => void;
  /** Called after the request was sent, or refused because things changed. */
  onDone: () => void;
}

/** The first message of a join request. Mount it to open it. */
export function RequestDialog({ tripId, hostName, onClose, onDone }: RequestDialogProps) {
  const [draft, setDraft] = useState(() => ({ id: crypto.randomUUID(), message: "" }));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setSending(true);
    setError(null);
    try {
      await requestToJoin(tripId, draft.id, draft.message.trim());
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? (err.fields.message ?? err.message) : "Couldn't send your request. Try again.");
    } finally {
      setSending(false);
      onDone();
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title="Request to join"
      description={`Say hello to ${hostName}. Only the two of you can read this.`}
      footer={
        <button type="submit" form="join-request" disabled={sending || !draft.message.trim()} className="btn btn-primary px-5 py-2.5 text-sm font-bold">
          {sending ? "Sending…" : "Send request"}
        </button>
      }
    >
      <form
        id="join-request"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <AutoGrowTextarea
          aria-label="Message to the host"
          autoFocus
          required
          maxLength={2000}
          placeholder="Where you'd join, what you're hoping for, any questions…"
          value={draft.message}
          onChange={(e) => setDraft({ id: crypto.randomUUID(), message: e.target.value })}
          className="field max-h-60 min-h-28 w-full rounded-xl px-3 py-2 text-sm"
        />
        {error ? (
          <p role="alert" className="mt-2 text-xs text-danger">
            {error}
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
