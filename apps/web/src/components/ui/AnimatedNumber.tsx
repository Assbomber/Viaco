"use client";

import { useEffect, useRef, useState } from "react";
import { useInView } from "@/hooks/useInView";
import { useReducedMotion } from "@/hooks/useReducedMotion";

const formatter = new Intl.NumberFormat("en-US");

const easeOutExpo = (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

interface AnimatedNumberProps {
  value: number;
  /** Duration of the first count-up (later updates tween faster). */
  durationMs?: number;
  className?: string;
  /**
   * Count up from 0 on first view (default). Set false for above-the-fold
   * numbers so they render the real value immediately and only tween on updates.
   */
  countFromZero?: boolean;
}

/**
 * Counts up from 0 the first time it scrolls into view, then smoothly tweens
 * between subsequent values (e.g. live API updates). Screen readers get the
 * final value only, never the intermediate frames.
 */
export function AnimatedNumber({
  value,
  durationMs = 1600,
  className,
  countFromZero = true,
}: AnimatedNumberProps) {
  const reducedMotion = useReducedMotion();
  const [ref, inView] = useInView<HTMLSpanElement>({ once: true, threshold: 0.3 });
  const [display, setDisplay] = useState(countFromZero ? 0 : value);
  const displayRef = useRef(countFromZero ? 0 : value);
  const hasAnimatedRef = useRef(!countFromZero);

  useEffect(() => {
    if (!inView || reducedMotion) return;

    const from = displayRef.current;
    const duration = hasAnimatedRef.current ? 900 : durationMs;
    hasAnimatedRef.current = true;
    const start = performance.now();
    let frame = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const next = Math.round(from + (value - from) * easeOutExpo(progress));
      displayRef.current = next;
      setDisplay(next);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [inView, reducedMotion, value, durationMs]);

  const shown = reducedMotion ? value : display;

  return (
    <span ref={ref} className={className}>
      <span aria-hidden="true" className="font-mono-num">
        {formatter.format(shown)}
      </span>
      <span className="sr-only">{formatter.format(value)}</span>
    </span>
  );
}
