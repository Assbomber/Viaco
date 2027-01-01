"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { subscribeChat } from "../lib/signals";
import type { ChatSignal } from "../types";

/** Calls `onSignal` for changes while `enabled` (signed-in users only). */
export function useChatSignals(enabled: boolean, onSignal: (signal: ChatSignal) => void) {
  const handler = useRef(onSignal);
  useEffect(() => {
    handler.current = onSignal;
  });
  useEffect(() => {
    if (!enabled) return;
    return subscribeChat((signal) => handler.current(signal));
  }, [enabled]);
}

/**
 * Data that is loaded for `key` and reloaded on relevant changes. A null key
 * loads nothing. `data` is never that of another key.
 */
export function useLiveResource<T>(
  key: string | null,
  load: (signal: AbortSignal) => Promise<T>,
  isRelevant: (signal: ChatSignal) => boolean = () => true
) {
  const [result, setResult] = useState<{ key: string; data: T | null; failed: boolean } | null>(null);
  const [revision, setRevision] = useState(0);
  const loader = useRef(load);
  useEffect(() => {
    loader.current = load;
  });

  useEffect(() => {
    if (key === null) return;
    const controller = new AbortController();
    loader
      .current(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setResult({ key, data, failed: false });
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        // Keep what is already shown if only a refresh failed.
        setResult((prev) => ({ key, data: prev?.key === key ? prev.data : null, failed: true }));
      });
    return () => controller.abort();
  }, [key, revision]);

  const reload = useCallback(() => setRevision((n) => n + 1), []);
  useChatSignals(key !== null, (signal) => {
    if (isRelevant(signal)) reload();
  });

  const current = result && result.key === key ? result : null;
  return { data: current?.data ?? null, failed: current?.failed ?? false, reload };
}
