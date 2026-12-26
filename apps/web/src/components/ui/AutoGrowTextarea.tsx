"use client";

import { useLayoutEffect, useRef, type ComponentProps } from "react";

/** Browsers that size a field to its content in CSS (Chrome, Edge, Safari 26+). */
const cssAutoSize = typeof CSS !== "undefined" && CSS.supports("field-sizing", "content");

/**
 * A textarea that grows with its text between the min-h-* and max-h-* given in
 * className, then scrolls. Uses CSS `field-sizing: content` where supported and
 * measures the text elsewhere (Firefox), so both behave the same.
 */
export function AutoGrowTextarea({ className = "", value, ...props }: ComponentProps<"textarea">) {
  const ref = useRef<HTMLTextAreaElement | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (cssAutoSize || !el) return;
    // Measure without a scrollbar (it would narrow the text and add a line).
    el.style.overflowY = "hidden";
    el.style.height = "auto";
    // scrollHeight excludes borders; min-height and max-height still clamp this.
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
    el.style.overflowY = "";
  }, [value]);

  return (
    <textarea
      ref={ref}
      value={value}
      className={`resize-none overflow-y-auto [field-sizing:content] ${className}`}
      {...props}
    />
  );
}
