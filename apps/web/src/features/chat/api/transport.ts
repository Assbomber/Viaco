/**
 * How the browser learns that something changed. The rest of chat only sees
 * `ChatTransport`, so the delivery method can follow what the hosting in front
 * of the API supports: set NEXT_PUBLIC_CHAT_TRANSPORT=poll where proxies can't
 * hold a streaming response open.
 */
import { browserApiUrl } from "@/lib/api/client";
import type { ChatSignal } from "../types";

export interface ChatTransport {
  /** Starts delivering signals; returns a function that stops. */
  connect(emit: (signal: ChatSignal) => void): () => void;
}

const POLL_MS = 5000;
/** Wait before reconnecting after the server refused the stream. */
const RETRY_MS = 15_000;

/** Server-Sent Events from GET /v1/chat/stream. Closed while the tab is hidden. */
const streamTransport: ChatTransport = {
  connect(emit) {
    let source: EventSource | null = null;
    let retry: number | undefined;

    const close = () => {
      window.clearTimeout(retry);
      source?.close();
      source = null;
    };
    const open = () => {
      close();
      if (document.hidden) return;
      source = new EventSource(browserApiUrl("/v1/chat/stream"));
      // Sent on every (re)connection: anything may have changed while away.
      source.addEventListener("ready", () => emit({ type: "resync" }));
      source.onmessage = (event: MessageEvent<string>) => emit(JSON.parse(event.data) as ChatSignal);
      source.onerror = () => {
        // The browser reconnects by itself unless the response was an error.
        if (source?.readyState === EventSource.CLOSED) retry = window.setTimeout(open, RETRY_MS);
      };
    };

    document.addEventListener("visibilitychange", open);
    open();
    return () => {
      document.removeEventListener("visibilitychange", open);
      close();
    };
  },
};

const pollingTransport: ChatTransport = {
  connect(emit) {
    const tick = () => {
      if (!document.hidden) emit({ type: "resync" });
    };
    const timer = window.setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  },
};

export const chatTransport = process.env.NEXT_PUBLIC_CHAT_TRANSPORT === "poll" ? pollingTransport : streamTransport;
