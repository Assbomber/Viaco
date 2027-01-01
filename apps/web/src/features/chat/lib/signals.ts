/** One transport connection per tab, shared by everything that listens. */
import { chatTransport } from "../api/transport";
import type { ChatSignal } from "../types";

type Listener = (signal: ChatSignal) => void;

const listeners = new Set<Listener>();
let disconnect: (() => void) | null = null;

export function emitChat(signal: ChatSignal): void {
  listeners.forEach((listener) => listener(signal));
}

/** Listens for changes; connects on the first listener and disconnects after the last. */
export function subscribeChat(listener: Listener): () => void {
  listeners.add(listener);
  disconnect ??= chatTransport.connect(emitChat);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      disconnect?.();
      disconnect = null;
    }
  };
}
